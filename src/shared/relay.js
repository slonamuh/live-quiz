/* The relay (relay/worker.js) seen from a page. Both functions give connections that work like PeerJS ones:
   conn.on('open' | 'data' | 'close', fn), conn.send(object), conn.close(), conn.open. */
var RELAY = '/*__RELAY__*/';                       // relay/address.txt; empty = not set up yet
(function(){                                       // another relay only for local testing, never from a link to somewhere else
  var r = new URLSearchParams(location.search).get('rl') || ''; if (/^\d{2,5}$/.test(r) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) RELAY = 'ws://127.0.0.1:' + r;
})();
function relayUrl(code, check, role){ return RELAY.replace(/\/+$/, '') + '/room/' + String(code).toUpperCase() + '-' + check + '/' + role; }
function Emitter(){ var f = {}; return { on: function(e, fn){ (f[e] = f[e] || []).push(fn); }, emit: function(e, x){ (f[e] || []).forEach(function(fn){ fn(x); }); } }; }
function relayPing(ws){ var t = setInterval(function(){ if (ws.readyState === 1) ws.send('ping'); else if (ws.readyState > 1) clearInterval(t); }, 25000); }   // keeps the line open through routers
function relayPhone(code, check){
  var em = Emitter(), ws = new WebSocket(relayUrl(code, check, 'phone')), c = { open: false, why: 0, on: em.on, via: 'relay',
    send: function(m){ if (c.open) ws.send(JSON.stringify(m)); }, close: function(){ ws.close(); } };
  function end(code){ if (c.why) return; c.open = false; c.why = code; ws.close(); em.emit('close', code); }      // 4404: the laptop is not there
  ws.onmessage = function(e){
    if (e.data === 'pong' || c.why) return;
    var m; try { m = JSON.parse(e.data); } catch(x){ return; }
    if (m && m.bye) return end(+m.bye || 1000);
    if (!c.open) { if (m && m.ready === true) { c.open = true; relayPing(ws); em.emit('open'); } return; }
    em.emit('data', m);
  };
  ws.onclose = function(e){ end(e.code); };
  return c;
}
/* sign(text) → promise of the signature (base64url); pub: the public key (raw, base64url) */
function relayHost(code, check, pub, sign){
  var em = Emitter(), ws = new WebSocket(relayUrl(code, check, 'host')), phones = {}, h = { open: false, on: em.on, close: function(){ ws.close(); },
    sendMany: function(conns, m){ var ids = conns.filter(function(c){ return c.open; }).map(function(c){ return c.id; }); if (ids.length && h.open) ws.send('=' + ids.join(',') + '\n' + JSON.stringify(m)); } };
  function phone(id){
    var e2 = Emitter(), c = { id: id, open: true, on: e2.on, emit: e2.emit, via: 'relay',
      send: function(m){ if (c.open && h.open) ws.send('=' + id + '\n' + JSON.stringify(m)); }, close: function(){ if (c.open && h.open) ws.send('-' + id); gone(id); } };
    return c;
  }
  function gone(id){ var c = phones[id]; if (!c) return; delete phones[id]; c.open = false; c.emit('close'); }
  var ended = false;
  function end(code){ if (ended) return; ended = true; h.open = false; ws.close(); Object.keys(phones).forEach(gone); em.emit('close', code); }
  ws.onmessage = function(e){
    var t = e.data; if (t === 'pong' || ended) return;
    if (t.indexOf('{"bye":') === 0) return end(parseInt(t.slice(7), 10) || 1000);
    if (!h.open) {
      var m; try { m = JSON.parse(t); } catch(x){ return; }
      if (m.challenge) sign('livequiz-relay|' + String(code).toUpperCase() + '-' + check + '|' + m.challenge).then(function(sig){ ws.send(JSON.stringify({ pub: pub, sig: sig })); }, function(){ ws.close(); });
      else if (m.ready === true) { h.open = true; relayPing(ws); em.emit('open'); }
      return;
    }
    var cut = t.indexOf('\n'), id = cut < 0 ? t.slice(1) : t.slice(1, cut);
    if (t.charAt(0) === '+') { var c = phones[id] = phone(id); em.emit('connection', c); c.emit('open'); }
    else if (t.charAt(0) === '-') gone(id);
    else if (phones[id]) { try { phones[id].emit('data', JSON.parse(t.slice(cut + 1))); } catch(x){} }
  };
  ws.onclose = function(e){ end(e.code); };
  return h;
}
