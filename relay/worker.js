// The Live Quiz relay: passes messages between the teacher's laptop (the host) and the students' phones.
// It runs on Cloudflare Workers. Every device opens an ordinary secure web connection to it, so it also works on
// networks that block the direct connections PeerJS needs. How to put it online: relay/README.md
//
//   wss://…/room/<CODE>-<CHECK>/host     the laptop
//   wss://…/room/<CODE>-<CHECK>/phone    a phone
//
// CHECK is made from the laptop's public key, and the laptop must sign a random challenge with that key: nobody else can
// take a room. The relay keeps nothing: no message is stored or logged. It does not check what is in a message;
// phones trust only what the laptop has signed (docs/developer.md).
//
// Frames, all text. Phone ↔ relay: the message itself. Host ↔ relay: one letter, the phone's number, a line break, the message:
//   relay → host   "+7"  phone 7 is here     "-7"  it has left      "=7\n…"  it says …
//   host → relay   "=7\n…"  say … to phone 7 ("=7,8,9\n…" to several)   "-7"  close it
// Before that the host answers the relay's {"challenge": n} with {"pub", "sig"} and gets {"ready": true}.
// Before the relay closes a connection it says {"bye": code}: the closing itself can take 10 seconds to be noticed.
import { DurableObject } from 'cloudflare:workers';

export const LIMITS = { phones: 300, waiting: 4, fromPhone: 8 * 1024, fromHost: 512 * 1024, burst: 30, perSecond: 5 };
const ROOM = /^\/room\/([A-Z0-9]{4,8}-[0-9A-HJKMNP-TV-Z]{8})\/(host|phone)$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('Live Quiz relay: running\n', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
    const m = ROOM.exec(url.pathname);
    if (!m) return new Response('Not found\n', { status: 404 });
    if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('WebSocket only\n', { status: 426 });
    if (!String(env.SITES || '').split(/\s+/).filter(Boolean).includes(req.headers.get('Origin'))) return new Response('This site may not use the relay\n', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

const b64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
function b32(bytes) { const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let bits = 0, v = 0, out = ''; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += A[(v >>> (bits - 5)) & 31]; bits -= 5; } } return out; }
const send = (ws, t) => { try { ws.send(t); } catch (e) {} };
const close = (ws, code, why) => { try { ws.close(code, why); } catch (e) {} };
const bye = (ws, code, why) => { send(ws, JSON.stringify({ bye: code })); close(ws, code, why); };

// One room. The hibernation API lets Cloudflare put the room to sleep between messages; so everything it must remember
// about a connection is attached to that connection (serializeAttachment), nothing is kept in fields that matter.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rate = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));      // answered without waking the room
  }
  phone(id) { return this.ctx.getWebSockets('p' + id).find(w => w.readyState === 1); }

  async fetch(req) {
    const [, room, role] = ROOM.exec(new URL(req.url).pathname), [client, ws] = Object.values(new WebSocketPair());
    if (role === 'host') {
      const waiting = this.ctx.getWebSockets('waiting').filter(w => !w.deserializeAttachment().ok);
      if (waiting.length >= LIMITS.waiting) bye(waiting[0], 4408, 'too slow');
      const n = crypto.randomUUID();
      this.ctx.acceptWebSocket(ws, ['waiting']); ws.serializeAttachment({ role: 'host', room, n, ok: false });
      send(ws, JSON.stringify({ challenge: n }));
    } else {
      const host = this.liveHost(), phones = this.ctx.getWebSockets('phone');
      const refuse = !host ? [4404, 'no host'] : phones.length >= LIMITS.phones ? [4429, 'full'] : null;
      if (refuse) { ws.accept(); bye(ws, ...refuse); return new Response(null, { status: 101, webSocket: client }); }
      const id = 1 + phones.reduce((m, w) => Math.max(m, w.deserializeAttachment().id), host.deserializeAttachment().last || 0);
      host.serializeAttachment({ ...host.deserializeAttachment(), last: id });             // a number is never used twice for one host
      this.ctx.acceptWebSocket(ws, ['phone', 'p' + id]); ws.serializeAttachment({ role: 'phone', id });
      send(host, '+' + id); send(ws, JSON.stringify({ ready: true }));
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  liveHost() { return this.ctx.getWebSockets('waiting').find(w => w.readyState === 1 && w.deserializeAttachment().ok); }

  async webSocketMessage(ws, msg) {
    const a = ws.deserializeAttachment();
    if (typeof msg !== 'string') return bye(ws, 1003, 'text only');
    if (a.gone) return;
    if (a.role === 'phone') {
      if (msg.length > LIMITS.fromPhone) return bye(ws, 1009, 'too big');
      if (!this.allowed(ws)) return bye(ws, 4429, 'too many messages');
      const host = this.liveHost(); if (host) send(host, '=' + a.id + '\n' + msg); else bye(ws, 4404, 'no host');
      return;
    }
    if (msg.length > LIMITS.fromHost) return bye(ws, 1009, 'too big');
    if (!a.ok) return this.proveHost(ws, a, msg);
    const cut = msg.indexOf('\n'), head = cut < 0 ? msg : msg.slice(0, cut), ids = head.slice(1).split(',').slice(0, LIMITS.phones);
    if (msg[0] === '=' && cut > 0) { const text = msg.slice(cut + 1); for (const id of ids) { const p = this.phone(id); if (p) send(p, text); } }
    else if (msg[0] === '-') for (const id of ids) { const p = this.phone(id); if (p) bye(p, 4000, 'closed by the host'); }
  }
  async proveHost(ws, a, msg) {
    let ok = false;
    try {
      const m = JSON.parse(msg), pub = b64(m.pub), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', pub));
      if (pub.length === 65 && b32(hash.slice(0, 5)) === a.room.split('-')[1]) {
        const key = await crypto.subtle.importKey('raw', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64(m.sig), new TextEncoder().encode('livequiz-relay|' + a.room + '|' + a.n));
      }
    } catch (e) {}
    if (!ok) return bye(ws, 4403, 'not the owner of this room');
    const old = this.liveHost(); if (old && old !== ws) this.dropHost(old, 4409, 'opened somewhere else');       // the same laptop after a reload
    ws.serializeAttachment({ role: 'host', room: a.room, ok: true, last: 0 }); send(ws, JSON.stringify({ ready: true }));
  }
  allowed(ws) {                                        // up to `burst` messages at once, then `perSecond`
    const now = Date.now(), r = this.rate.get(ws) || { left: LIMITS.burst, at: now };
    r.left = Math.min(LIMITS.burst, r.left + (now - r.at) / 1000 * LIMITS.perSecond) - 1; r.at = now; this.rate.set(ws, r);
    return r.left >= 0;
  }
  dropHost(ws, code, why) {
    ws.serializeAttachment({ role: 'host', ok: false, gone: true }); bye(ws, code, why);
    for (const p of this.ctx.getWebSockets('phone')) {                                       // they come back to the new one,
      p.serializeAttachment({ ...p.deserializeAttachment(), gone: true }); bye(p, 4404, 'no host');     // which must not hear about them: its numbers start again
    }
  }
  webSocketClose(ws, code) { this.left(ws); close(ws, code === 1005 || code === 1006 ? 1000 : code, 'bye'); }
  webSocketError(ws) { this.left(ws); }
  left(ws) {
    this.rate.delete(ws); const a = ws.deserializeAttachment();
    if (a.gone) return;
    if (a.role === 'phone') { const h = this.liveHost(); if (h) send(h, '-' + a.id); }
    else if (a.ok) this.dropHost(ws, 1000, 'bye');
  }
}
