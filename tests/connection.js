// Phones that cannot connect: what they are told, and that they recover.
//
//   npm test        (or: node tests/connection.js; screenshots go to tests/output/)
//
// Uses its own PeerJS relay (127.0.0.1:9000) and static server (127.0.0.1:8080), like tests/e2e.js.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', RELAY_PORT = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`;
const PQ = `ph=127.0.0.1&pp=${RELAY_PORT}&ps=0`;
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }

const children = [];
function start(cmd, args) { children.push(spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' })); }
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }

async function phone(browser, url, blocked) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  const s = await ctx.newPage();
  s.on('pageerror', e => { errors++; log('[phone pageerror]', e.message); });
  // Like a VPN or a strict network: the relay answers, but no direct connection is possible while window.__blocked is set.
  if (blocked) await s.addInitScript(() => {
    window.__blocked = true;
    const Real = window.RTCPeerConnection;
    window.RTCPeerConnection = function (cfg, ...rest) { return new Real(window.__blocked ? { iceServers: [], iceTransportPolicy: 'relay' } : cfg, ...rest); };
    window.RTCPeerConnection.prototype = Real.prototype;
  });
  await s.goto(url); return s;
}

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', RELAY_PORT, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${RELAY_PORT}/`); await waitUp(BASE + '/join/');
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const P = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  P.on('pageerror', e => { errors++; log('[player pageerror]', e.message); });
  await P.goto(`${BASE}/?${PQ}`);
  await P.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/sample-25.quiz.json'));
  await P.waitForSelector('.net.ok', { timeout: 20000 });
  const url = await P.getAttribute('#copyBtn', 'data-url');

  log('A phone that cannot connect');
  const [B, W, G] = await Promise.all([phone(browser, url, true), phone(browser, `${BASE}/join/?s=ZZZZZ&${PQ}#k=${'A'.repeat(22)}`), phone(browser, url)]);
  await G.waitForSelector('text=You’re in', { timeout: 20000 });
  await B.waitForTimeout(4000);
  assert(!(await B.$('#help')) && !(await W.$('#help')), 'no advice in the first seconds, while a phone is still connecting');
  await Promise.all([B, W].map(s => s.waitForSelector('#help', { timeout: 20000 })));
  const b = await B.textContent('#help'), w = await W.textContent('#help');
  assert(/VPN on this phone/.test(b) && /mobile data/.test(b) && /tell your teacher/.test(b), 'a blocked phone says to turn off the VPN or switch networks, and when to tell the teacher');
  assert(/ZZZZZ/.test(w) && /scan the new QR code/.test(w) && !/VPN/.test(w), 'a phone with an old code says to check the code, not the network');
  assert(await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('help').getBoundingClientRect().bottom <= innerHeight), 'the advice fits a small phone');
  await B.screenshot({ path: `${OUT}/70-phone-cannot-connect.png` }); await W.screenshot({ path: `${OUT}/71-phone-old-code.png` });
  assert(!(await G.$('#help')), 'a connected phone shows no advice');

  log('Recovering');
  await B.evaluate(() => { window.__blocked = false; });
  await B.waitForSelector('text=You’re in', { timeout: 30000 });
  assert(!(await B.$('#help')), 'once the network allows it, the phone joins by itself and the advice goes');

  log('Lost during the quiz');
  await P.click('#startBtn'); await G.waitForSelector('.opt');
  await G.click('.opt[data-l="B"]');
  await P.close();
  await G.waitForSelector('.banner:has-text("Waiting for the teacher")', { timeout: 40000 });
  assert(!(await G.$('#help')), 'the teacher’s screen goes away: first only a short note');
  await G.waitForSelector('#help', { timeout: 25000 });
  assert(!!(await G.$('.opt.sel[data-l="B"]')), 'then the advice, with the case and the chosen option still there');

  assert(errors === 0, 'no script errors on the screen or the phones');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
