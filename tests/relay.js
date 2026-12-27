// The relay (relay/worker.js, run on this computer by Cloudflare's own tool) and the connection check page.
//
//   npm test -- relay        (or: node tests/relay.js; screenshots go to tests/output/)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const { webcrypto: wc } = require('crypto');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', PEER = process.env.LQ_RELAY_PORT || '9000', WSS = process.env.LQ_WSS_PORT || '9100';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`, RELAY = `ws://127.0.0.1:${WSS}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'livequiz-relay-'));
const log = (...a) => console.log(...a), sleep = ms => new Promise(r => setTimeout(r, ms));
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }
const children = [];
function start(cmd, args, env) { const c = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore', env: { ...process.env, ...env } }); children.push(c); return c; }
function get(url, headers) { return new Promise(r => http.get(url, { headers }, res => { let b = ''; res.on('data', d => { b += d; }); res.on('end', () => r({ code: res.statusCode, body: b })); }).on('error', () => r(null))); }
async function waitUp(url) { for (let i = 0; i < 150; i++) { if (await get(url)) return; await sleep(200); } throw new Error('server did not start: ' + url); }
async function stopAll() {
  await Promise.all(children.map(c => c.exitCode !== null ? 0 : new Promise(r => { c.on('exit', r); c.kill(); setTimeout(r, 5000); })));
  fs.rmSync(TMP, { recursive: true, force: true });
}

const b64u = b => Buffer.from(b).toString('base64url');
function b32(bytes) { const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let n = 0n, s = ''; for (const b of bytes) n = n << 8n | BigInt(b); for (let i = 0; i < 8; i++) { s = A[Number(n & 31n)] + s; n >>= 5n; } return s; }
async function laptopKey() {
  const k = await wc.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), raw = await wc.subtle.exportKey('raw', k.publicKey);
  return { pub: b64u(raw), check: b32(new Uint8Array(await wc.subtle.digest('SHA-256', raw)).slice(0, 5)), sign: async t => b64u(await wc.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, Buffer.from(t))) };
}
/* a plain connection that remembers what it got */
function connect(room, role, origin = BASE) {
  const ws = new WebSocket(`${RELAY}/room/${room}/${role}`, { origin }), c = { ws, got: [], code: 0, http: 0 };
  ws.on('message', d => { const m = /^\{"bye":(\d+)\}$/.exec(d); if (m) c.code = +m[1]; else c.got.push(String(d)); }); ws.on('close', n => { c.code = c.code || n; }); ws.on('error', () => {}); ws.on('unexpected-response', (q, r) => { c.http = r.statusCode; ws.terminate(); });
  c.until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (fn(c)) return c; await sleep(25); } throw new Error(`waited for ${what}; got ${JSON.stringify(c.got).slice(0, 300)}, closed: ${c.code}`); };
  c.closed = () => c.until(() => c.code || c.http, 'the end of the connection').then(() => c.http || c.code);
  c.send = t => ws.send(t);
  return c;
}
async function host(room, key, change = {}) {
  const c = connect(room, 'host'); await c.until(() => c.got.length, 'the challenge');
  const n = JSON.parse(c.got.shift()).challenge;
  c.send(JSON.stringify({ pub: change.pub || key.pub, sig: await key.sign(`livequiz-relay|${change.room || room}|${change.n || n}`) }));
  return c;
}
const readyHost = async (room, key) => { const c = await host(room, key); await c.until(() => c.got[0] === '{"ready":true}', 'ready'); c.got.length = 0; return c; };
const readyPhone = async room => { const c = connect(room, 'phone'); await c.until(() => c.got[0] === '{"ready":true}', 'ready'); c.got.length = 0; return c; };

async function theRelay() {
  const key = await laptopKey(), other = await laptopKey(), room = 'ABCDE-' + key.check;
  log('Who may use the relay');
  assert((await get(`http://127.0.0.1:${WSS}/`)).body.includes('running'), 'its address says that it is running');
  assert((await get(`http://127.0.0.1:${WSS}/room/${room}/phone`)).code === 426, 'an ordinary page request is refused');
  assert(await connect(room, 'phone', 'https://example.com').closed() === 403, 'another website may not use it');
  assert(await connect(room, 'phone').closed() === 4404, 'a phone is told when the laptop is not there');
  assert(await (await host(room, other)).closed() === 4403, 'a laptop with another key cannot take the room');
  assert(await (await host(room, other, { pub: key.pub })).closed() === 4403, '… also not with the right public key and a wrong signature');
  assert(await (await host(room, key, { n: 'an old challenge' })).closed() === 4403, '… and not with an old signature');
  assert(await (await host(room, key, { room: 'OTHER-' + key.check })).closed() === 4403, '… or one made for another room');
  const early = connect(room, 'host'); await early.until(() => early.got.length, 'the challenge');
  assert(await connect(room, 'phone').closed() === 4404, 'a laptop that has not proved itself gets no phones');
  early.ws.close();

  log('Messages');
  const H = await readyHost(room, key), A = await readyPhone(room), B = await readyPhone(room);
  await H.until(() => H.got.length === 2, 'two phones'); const [a, b] = H.got.splice(0).map(x => x.slice(1));
  assert(a !== b, 'the laptop hears about each phone, each has its own number');
  A.send('{"t":"hello\\nπ"}'); await H.until(() => H.got.length, 'a message');
  assert(H.got.shift() === `=${a}\n{"t":"hello\\nπ"}`, 'a phone’s message reaches the laptop unchanged, with the phone’s number');
  H.send(`=${b}\nonly B`); await B.until(() => B.got.length, 'a message'); await sleep(100);
  assert(B.got.shift() === 'only B' && !A.got.length, 'an answer goes to that phone only');
  H.send(`=${a},${b}\nline 1\nline 2`); await A.until(() => A.got.length, 'it'); await B.until(() => B.got.length, 'it');
  assert(A.got.shift() === 'line 1\nline 2' && B.got.shift() === 'line 1\nline 2', 'one message can go to several phones');
  A.send(`=${b}\nfrom A`); await H.until(() => H.got.length, 'it'); await sleep(100);
  assert(H.got.shift() === `=${a}\n=${b}\nfrom A` && !B.got.length, 'a phone cannot write to another phone');
  A.send('ping'); await A.until(() => A.got.shift() === 'pong', 'pong'); await sleep(100);
  assert(!H.got.length, 'the sign of life is answered by the relay itself');
  const big = 'x'.repeat(400 * 1024); H.send(`=${b}\n${big}`); await B.until(() => B.got.length, 'a picture');
  assert(B.got.shift() === big, 'a large message (a picture) arrives whole');
  const key2 = await laptopKey(), H2 = await readyHost('ABCDE-' + key2.check, key2), C = await readyPhone('ABCDE-' + key2.check);
  C.send('room 2'); await H2.until(() => H2.got.length === 2, 'it');
  assert(!H.got.length, 'two rooms with the same code and different keys are separate');

  log('Limits and leaving');
  A.ws.close(); await H.until(() => H.got.length, 'the end of A');
  assert(H.got.shift() === `-${a}`, 'the laptop hears when a phone leaves');
  const D = await readyPhone(room); await H.until(() => H.got.length, 'D'); const d = H.got.shift().slice(1);
  assert(d !== a && d !== b, 'a phone’s number is not used again');
  D.send('y'.repeat(9000)); assert(await D.closed() === 1009, 'a phone that sends too much at once is cut off');
  const E = await readyPhone(room); for (let i = 0; i < 60; i++) E.send('spam'); assert(await E.closed() === 4429, 'so is a phone that sends too often');
  const t1 = Date.now(); H.send(`-${b}`); assert(await B.closed() === 4000, 'the laptop can close a phone’s connection');
  assert(Date.now() - t1 < 2000, '… and the phone knows it at once');
  await sleep(200); H.got.length = 0;

  const t0 = Date.now(), many = await Promise.all(Array.from({ length: 300 }, () => readyPhone(room)));
  assert(await connect(room, 'phone').closed() === 4429, 'a room takes 300 devices, not more');
  await H.until(() => H.got.length === 300, '300 phones'); const ids = H.got.splice(0).map(x => x.slice(1));
  many.forEach((p, i) => p.send('answer ' + i)); await H.until(() => H.got.length === 300, '300 answers');
  H.send(`=${ids.join(',')}\nthe next case`); await Promise.all(many.map(p => p.until(() => p.got[0] === 'the next case', 'the next case')));
  assert(new Set(ids).size === 300 && new Set(H.got.map(x => x.split('\n')[1])).size === 300, `300 devices join, answer and get the next case (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

  const N = await readyHost(room, key);
  assert(await H.closed() === 4409 && await many[0].closed() === 4404 && await many[299].closed() === 4404, 'after a reload the laptop takes its room back, and the phones are told to join again');
  const F = await readyPhone(room); await N.until(() => N.got.length, 'F'); F.send('back'); await N.until(() => N.got.length >= 2, 'it'); await sleep(300);
  assert(N.got.length === 2, 'the reloaded laptop hears nothing about the old connections');
  assert(N.got[1] === N.got[0].replace('+', '=') + '\nback', '… which works');
  N.ws.close(); assert(await F.closed() === 4404, 'when the laptop leaves, the phones are told');
  H2.ws.close(); await C.closed();
}

async function thePage(browser, workerStop) {
  let errors = 0;
  const PQ = `ph=127.0.0.1&pp=${PEER}&ps=0`, page = async (o, init) => { const c = await browser.newContext(o); if (init) await c.addInitScript(init); const p = await c.newPage(); p.on('pageerror', e => { errors++; log('[pageerror]', e.message); }); return p; };
  const PHONE = { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true };
  const noDirect = () => { window.RTCPeerConnection.prototype.setRemoteDescription = () => new Promise(() => {}); };      // like a network that blocks direct connections
  const noWs = `{ const W = WebSocket; window.WebSocket = function (u, p) { return new W(u.includes('/room/') ? 'ws://127.0.0.1:1/' : u, p); }; }`;
  const deviceRow = (p, i) => p.locator('.dev').nth(i).innerText();
  const verdict = async (p, t) => p.waitForFunction(t => document.getElementById('verdict').innerText.includes(t), t, { timeout: 30000 });

  log('The connection check');
  const L = await page({ viewport: { width: 1280, height: 720 } });
  await L.goto(`${BASE}/check/?${PQ}&rl=${WSS}`); await L.click('#startBtn'); await L.waitForFunction(() => document.querySelectorAll('#mine .r.ok').length === 2, null, { timeout: 15000 });
  assert(true, 'the laptop reaches the PeerJS server and the relay');
  const url = await L.textContent('#url');
  const A = await page(PHONE); await A.goto(url); await verdict(A, 'can join a quiz');
  assert(await A.locator('.r.ok').count() === 3, 'a normal phone: both ways work');
  await L.waitForFunction(() => document.querySelectorAll('.dev .r.ok').length === 2);
  assert(/straight to the laptop/.test(await deviceRow(L, 0)), 'the laptop lists it, and says that the connection is direct');
  const B = await page(PHONE, noDirect); await B.goto(url); await verdict(B, 'the relay would solve it');
  await L.waitForFunction(() => document.querySelectorAll('.dev').length === 2 && document.querySelectorAll('.dev')[1].querySelector('.r.no'));
  assert(/Direct ✗ no/.test(await deviceRow(L, 1)) && /Relay ✓/.test(await deviceRow(L, 1)), 'a phone whose direct connection is blocked still reports, through the relay');
  const C = await page(PHONE, `(${noDirect})();${noWs}`); await C.goto(url); await verdict(C, 'cannot connect on this network');
  assert((await C.innerText('#app')).includes('show this screen to your teacher'), 'a phone that is blocked both ways says so on its own screen');
  await A.click('#againBtn'); await verdict(A, 'Testing'); await verdict(A, 'can join a quiz');
  assert(await L.locator('.dev').count() === 2, 'testing again does not add the same device twice');
  await L.context().grantPermissions(['clipboard-read', 'clipboard-write']); await L.click('#copyBtn'); const copied = await L.evaluate(() => navigator.clipboard.readText());
  assert(copied.split('\n').length === 4 && /2\. Windows|2\. Mac|2\. Other|2\. Android/.test(copied) && /direct: NO/.test(copied), 'the results can be copied as text');
  await L.screenshot({ path: path.join(OUT, 'check-laptop.png') }); await B.screenshot({ path: path.join(OUT, 'check-phone.png') });

  log('Safety');
  const X = await page(PHONE); await X.goto(`${BASE}/check/?${PQ}&rl=example.com#k=x`);
  assert(await X.evaluate(() => RELAY) === fs.readFileSync(path.join(ROOT, 'relay/address.txt'), 'utf8').trim(), 'a link cannot send devices to another relay');
  const evil = '<img src=x onerror=window.hacked=1>', hostile = await page(PHONE);
  await hostile.goto(url); await verdict(hostile, 'can join a quiz');
  await hostile.evaluate(([code, k, evil]) => { const c = relayPhone(code, k); c.on('open', () => c.send({ t: 'report', id: 'ABCDEFABCDEF', name: evil, direct: { ok: false, why: evil } })); }, [new URL(url).searchParams.get('s'), checkOf(url), evil]);
  await L.waitForFunction(() => document.querySelector('[data-dev="ABCDEFABCDEF"]'));
  assert(!(await L.evaluate(() => window.hacked || document.querySelector('.dev img'))), 'text from a device is shown as text, never run');

  log('Without the relay');
  await workerStop(); await A.click('#againBtn'); await verdict(A, 'can join a quiz');
  assert(await A.locator('.r.no').count() === 1, 'when the relay is off, the direct way is still tested');
  assert(errors === 0, 'no script errors');
}
function checkOf(url) { return b32(Buffer.from(new URL(url).hash.slice(3), 'base64url').slice(0, 5)); }

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', PEER, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  const worker = start(process.execPath, [path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--config', 'relay/wrangler.jsonc', '--ip', '127.0.0.1', '--port', WSS, '--inspector-port', '0', '--persist-to', TMP, '--var', `SITES:${BASE}`, '--show-interactive-dev-session=false'],
    { WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: path.join(TMP, 'logs'), CI: '1' });
  await Promise.all([waitUp(`http://127.0.0.1:${PEER}/`), waitUp(BASE + '/check/'), waitUp(`http://127.0.0.1:${WSS}/`)]);
  await theRelay();
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  await thePage(browser, () => new Promise(r => { worker.on('exit', r); worker.kill(); }));
  log('ALL PASSED');
  await browser.close(); await stopAll(); process.exit(0);
})().catch(async e => { console.error('FAILED', e); await stopAll(); process.exit(1); });
