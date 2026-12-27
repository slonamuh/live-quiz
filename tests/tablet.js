// The player on a tablet: a quiz run by touch in Safari's engine, the screen kept on, and coming back from another app.
//
//   npm test -- tablet        (or: node tests/tablet.js)
const { chromium, webkit } = require('playwright');
const { spawn } = require('child_process');
const send = require('./lib/answer');
const path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const WEB = process.env.LQ_WEB_PORT || '8080', PEER = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`, PQ = `ph=127.0.0.1&pp=${PEER}&ps=0`;
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }
const children = [];
function start(cmd, args) { const c = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' }); children.push(c); return c; }
const peerServer = () => start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', PEER, '--host', '127.0.0.1', '--path', '/']);
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }

(async () => {
  const server = peerServer(); start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${PEER}/`); await waitUp(BASE + '/join/');
  const w = await webkit.launch(), b = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const T = await (await w.newContext({ viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true })).newPage(); T.on('pageerror', e => { errors++; log('[tablet pageerror]', e.message); });
  await T.addInitScript(() => { window.__locks = []; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { const l = new EventTarget(); window.__locks.push(l); return l; } } }); });

  log('A quiz on an iPad');
  await T.goto(`${BASE}/?${PQ}`); await T.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/pictures.quiz.json')); await T.waitForSelector('.net.ok', { timeout: 20000 });
  assert(!(await T.$('#audBtn')) && /same picture as this tablet/.test(await T.textContent('#tabletTip')), 'no projector window; instead a tip to use the phone for the answers');
  const small = await T.$$eval('.top button, .hero button, .lobbyfoot button, #setup select', bs => bs.filter(x => x.getBoundingClientRect().height < 43.5).map(x => `${x.id || x.textContent} ${x.getBoundingClientRect().height}`));
  assert(!(await T.isVisible('#startBtn kbd')) && !small.length, 'no keyboard hints, and everything is big enough for a finger' + (small.length ? ': ' + small.join(', ') : ''));
  const S = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); await S.goto(await T.getAttribute('#copyBtn', 'data-url')); await S.waitForSelector('text=You’re in', { timeout: 20000 });
  await T.tap('#startBtn'); await S.waitForSelector('.opt'); assert(!(await T.$('#audChip')), 'a student’s phone joins, and the quiz starts by touch');
  assert(await T.evaluate(() => __locks.length) === 1, 'the screen is kept on');
  await T.tap('img[data-zoom]'); await T.waitForSelector('.zoomover.open', { timeout: 5000 }); await T.tap('.zoomover'); await T.waitForSelector('.zoomover.open', { state: 'hidden', timeout: 5000 });
  assert(true, 'a tap on the picture makes it bigger, another tap closes it');
  await T.tap('.chip[data-act="qr"]'); await T.waitForSelector('.qrover.open'); await T.touchscreen.tap(20, 20); await T.waitForSelector('.qrover.open', { state: 'hidden', timeout: 5000 });
  assert(true, 'a tap beside the large QR code closes it');
  await S.waitForSelector('img[data-zoom]'); assert(await S.$eval('img[data-zoom]', i => !!i.onclick), 'the picture on a student’s phone can be tapped too');       // Safari's engine needs a click handler on the picture itself
  await S.click('.opt[data-l="C"]'); await send(S); await T.waitForSelector('text=Voting closed'); await T.tap('[data-act="reveal"]'); await S.waitForSelector('.banner.good');
  assert(/100%/.test(await T.textContent('#status')), 'the answer arrives, and the student gets the result');

  log('Another app, and back');
  await T.evaluate(() => { __locks[0].dispatchEvent(new Event('release')); });                     // the system lets go of the lock when the page is hidden
  server.kill('SIGKILL'); await T.waitForSelector('.net:not(.ok)', { timeout: 20000 }); peerServer(); await waitUp(`http://127.0.0.1:${PEER}/`);
  await T.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await T.waitForSelector('.net.ok', { timeout: 15000 });
  assert(await T.evaluate(() => __locks.length) === 2, 'the tablet connects again and keeps the screen on again');
  await T.tap('[data-act="next"]'); await S.waitForSelector('text=Case 2 of 3', { timeout: 30000 }); assert(true, 'the quiz goes on with the same student');

  log('Self-study on an iPhone');
  const U = await (await w.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })).newPage(); U.on('pageerror', e => { errors++; log('[self-study pageerror]', e.message); });
  await U.goto(`${BASE}/study/?gh=none/none`); await U.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/pictures.quiz.json')); await U.tap('#goBtn'); await U.tap('img[data-zoom]'); await U.waitForSelector('.zoom img', { timeout: 5000 }); await U.tap('.zoom .x');
  assert(!(await U.$('.zoom')), 'a tap on the picture makes it bigger, and ✕ closes it');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await w.close(); await b.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
