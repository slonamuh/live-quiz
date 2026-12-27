// The teacher's phone as a remote control: allowing it, running a quiz with it, and who cannot.
//
//   npm test -- remote        (or: node tests/remote.js; screenshots go to tests/output/)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', PEER = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`, PQ = `ph=127.0.0.1&pp=${PEER}&ps=0`;
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }
const children = [];
function start(cmd, args) { children.push(spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' })); }
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }

let browser;
const PHONE = { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true };
async function page(view, name) { const p = await (await browser.newContext(view)).newPage(); p.on('pageerror', e => { errors++; log(`[${name} pageerror]`, e.message); }); return p; }
async function player(file) {
  const P = await page({ viewport: { width: 1280, height: 720 } }, 'player');
  await P.goto(`${BASE}/?${PQ}`); await P.setInputFiles('#file', file); await P.waitForSelector('.net.ok', { timeout: 20000 });
  return P;
}
async function pair(P) {
  await P.click('#remoteBtn'); await P.waitForSelector('#remQr'); const url = await P.getAttribute('#remQr', 'data-url');
  const R = await page(PHONE, 'remote'); await R.goto(url); await R.waitForSelector('#no', { timeout: 20000 }); await P.waitForSelector('#remNo');
  const same = (await R.textContent('#no')) === (await P.textContent('#remNo'));
  await P.click('#remYes'); await R.waitForSelector('#net.ok'); await P.waitForSelector('#remState'); await P.keyboard.press('Escape');
  return { R, url, same };
}
async function student(P) { const s = await page(PHONE, 'student'); await s.goto(await P.getAttribute('#copyBtn', 'data-url')); await s.waitForSelector('text=You’re in', { timeout: 20000 }); return s; }
const answer = async (s, l) => { await s.click(`.opt[data-l="${l}"]`); await s.click('button[data-sure="1"]'); };
const ready = (R, label) => R.waitForFunction(t => { const b = document.getElementById('goBtn'); return b && b.textContent === t && !b.disabled; }, label, { timeout: 10000 });
const go = async (R, label) => { await ready(R, label); await R.click('#goBtn'); };
const phase = P => P.evaluate(() => JSON.parse(localStorage.getItem('livequiz-session-v2')).phase);
const has = (p, t) => p.waitForFunction(t => document.body.innerText.includes(t), t, { timeout: 12000 });

/* a set with a very long explanation: encrypted, more than one message can carry (students’ phones take up to 16,000 bytes) */
function longSet() {
  const p = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/pictures.quiz.json'), 'utf8'));
  p.title = 'Long texts'; p.questions[0].explain = 'Placeholder explanation π <b>not bold</b>. '.repeat(310) + 'THE END';
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'livequiz-remote-')), 'long.quiz.json'); fs.writeFileSync(f, JSON.stringify(p)); return f;
}

async function practice() {
  const T = t => log('Practice: ' + t);
  const P = await player(longSet()), { R, url, same } = await pair(P);
  T('allowing the phone');
  assert(same, 'the phone and the laptop show the same number');
  assert(!/#r=/.test(R.url()), 'the one-time key is gone from the phone’s address');
  assert(await P.evaluate(() => document.getElementById('remoteBtn').textContent.includes('✓')), 'the laptop shows that a remote is connected');
  const S = [await student(P), await student(P)];
  await has(R, '2 students joined'); assert(true, 'the remote counts the students, and not itself');

  T('a case');
  await go(R, 'Start quiz'); await S[0].waitForSelector('.opt'); await R.waitForSelector('#showBtn');
  assert(!/Correct answer:|THE END|Gamma is/.test((await R.innerText('main')).replace(/Show to me[^]*?phone/, '')) && !(await R.$('#secret')) && !(await R.$('.r.ok')), 'the answer is hidden at first, also in the live results');
  await ready(R, 'Close voting'); await R.evaluate(() => { document.getElementById('goBtn').__same = 1; });
  await answer(S[0], 'A'); await R.waitForFunction(() => document.querySelector('.r[data-l="A"] em').textContent === '1' && /^1 of 2/.test(document.getElementById('cnt').textContent));
  assert(/hidden/.test(await P.textContent('#status')), 'live results are on the remote; the big screen keeps them hidden');
  assert(await R.evaluate(() => document.getElementById('goBtn').__same === 1), 'the buttons are not redrawn while answers arrive, so no tap gets lost');
  await R.click('#showBtn'); assert(/^C\. /.test(await R.innerText('#secret h2')) && await R.$('.r.ok[data-l="C"]'), 'Show to me: the correct answer, marked in the results too');
  await R.click('#longBtn'); assert(/THE END/.test(await R.innerText('#secret')) && !(await R.$('#secret p b >> text=not bold')), 'a very long explanation arrives whole, as plain text');
  await R.click('#wholeBtn'); assert(/Test case one/.test(await R.innerText('main')), 'the whole case can be read');
  await R.click('#hideBtn'); assert(!(await R.$('#secret')), 'Hide hides it again');
  await R.screenshot({ path: path.join(OUT, 'remote-voting.png') });
  const t = () => P.textContent('#timer').then(x => x.split(':').reduce((m, s) => m * 60 + +s, 0)), t0 = await t(); await R.click('#extraBtn'); await P.waitForTimeout(400);
  assert(await t() >= t0 + 27, '+30 seconds works');
  await go(R, 'Close voting'); await ready(R, 'Reveal answer to the class'); assert(await phase(P) === 'closed', 'Close voting works');
  await R.click('#extraBtn'); await has(R, 'revote'); assert(await S[0].waitForSelector('.opt'), 'Discuss and revote works');

  T('taps at the wrong moment');
  await ready(R, 'Close voting'); await S[0].click('.opt[data-l="C"]'); await S[0].click('button[data-sure="1"]'); await answer(S[1], 'C');       // now voting closes by itself
  await R.waitForFunction(() => document.getElementById('goBtn').textContent.startsWith('Reveal')); await R.evaluate(() => document.getElementById('goBtn').click()); await R.waitForTimeout(300);
  assert(await phase(P) === 'closed', 'a tap just after the button has changed does not reveal the answer');
  await go(R, 'Reveal answer to the class'); await S[0].waitForSelector('.banner.good'); assert(await phase(P) === 'reveal', 'Reveal answer works');
  await R.click('#extraBtn'); await has(R, 'back to the explanation'); assert(!(await P.$('.explain')) , 'the big screen can show the case again');
  await R.click('#showBtn'); await go(R, 'Next case'); await has(R, 'Case 2 of 3'); assert(!(await R.$('#secret')), 'at the next case the answer is hidden again');

  T('coming back');
  await R.reload(); await R.waitForSelector('#net.ok', { timeout: 20000 }); await has(R, 'Case 2 of 3'); assert(true, 'after a reload the phone is the remote again, without asking');
  await P.reload(); await P.click('text=Continue session'); await R.waitForSelector('#net:not(.ok)', { timeout: 25000 }).catch(() => {}); await R.waitForSelector('#net.ok', { timeout: 40000 });
  await ready(R, 'Close voting'); await R.click('#goBtn'); await ready(R, 'Reveal answer to the class'); assert(await phase(P) === 'closed', 'after a reload of the laptop the remote works again');

  T('ending');
  await R.click('#moreBtn'); await R.click('[data-menu="qr"]'); await P.waitForSelector('.qrover.open'); await R.click('#moreBtn'); await R.click('[data-menu="qr"]'); await P.waitForSelector('.qrover.open', { state: 'detached' }); assert(true, 'the QR code can be shown and hidden');
  await R.click('#moreBtn'); await R.click('[data-menu="end"]'); await R.waitForTimeout(300); assert(await phase(P) === 'closed', 'End quiz asks again first');
  await R.click('[data-menu="end"]'); await has(R, 'Quiz finished'); assert(await phase(P) === 'end' && /%/.test(await R.textContent('#avg')) && !(await R.$('#goBtn')), 'then it ends the quiz and shows the class average');
  return { P, R, url };
}

async function whoCannot() {
  const P = await player(path.join(ROOT, 'tests/fixtures/pictures.quiz.json')), code = new URL(await P.getAttribute('#copyBtn', 'data-url')).searchParams.get('s');
  log('Safety');
  const N = await page(PHONE, 'nobody'); await N.goto(`${BASE}/remote/?s=${code}&${PQ}#r=${'A'.repeat(43)}`); await has(N, 'doesn’t know this phone'); assert(true, 'without the dialog open, no phone is accepted');
  await P.click('#remoteBtn'); await P.waitForSelector('#remQr'); const first = await P.getAttribute('#remQr', 'data-url');
  await N.reload(); await has(N, 'doesn’t know this phone'); assert(!(await P.$('#remNo')), 'a wrong key is refused and the laptop does not even ask');
  const thief = await page(PHONE, 'thief'); await thief.goto(first); await P.waitForSelector('#remNo');
  const late = await page(PHONE, 'late'); await late.goto(first); await has(late, 'doesn’t know this phone'); assert(true, 'while one phone is being asked about, a second one with the same code is refused');
  await P.click('[data-rem="no"]'); await has(thief, 'said no'); const second = await P.getAttribute('#remQr', 'data-url');
  assert(second !== first && !(await thief.evaluate(() => localStorage.getItem('livequiz-remote-v1'))), 'No: the phone gets nothing, and the code changes');
  await P.keyboard.press('Escape'); await P.waitForSelector('#remoteover', { state: 'detached' });
  const { R, url } = await pair(P); await thief.goto('about:blank'); await thief.goto(url); await has(thief, 'doesn’t know this phone'); assert(true, 'a photographed code is worthless after your phone was allowed');

  // a connection of a student that tries to give orders, and one that listens to what the laptop says
  const raw = await page(PHONE, 'raw'); await raw.goto(`${BASE}/remote/`);
  await raw.evaluate(([code, port]) => new Promise(ok => {
    window.got = []; const p = new peerjs.Peer({ host: '127.0.0.1', port, secure: false });
    p.on('open', () => { const c = window.c = p.connect('livequiz-room-' + code.toLowerCase(), { reliable: true, serialization: 'json' }); c.on('data', m => got.push(m)); c.on('open', ok); });
  }), [code, +PEER]);
  await raw.evaluate(() => { c.send({ t: 'hello', sid: 'student12345', nonce: 'n'.repeat(20) }); c.send({ t: 'rhello', n: 'n'.repeat(20), p: 0 }); c.send({ t: 'do', c: 'start', at: 'lobby:-1:1' }); c.send({ t: 'r', i: 1, j: 0, n: 1, d: JSON.stringify({ a: 'do', c: 'start', at: 'lobby:-1:1' }) }); });
  await raw.waitForTimeout(700); assert(await phase(P) === 'lobby' && !(await raw.evaluate(() => got.some(m => /^r/.test(m.t)))), 'a student’s connection cannot become a remote or give orders');
  await go(R, 'Start quiz'); await has(R, 'Case 1 of 3'); await raw.waitForTimeout(500);
  assert(!(await raw.evaluate(() => JSON.stringify(got))).includes('Gamma is correct'), 'students still get no answer before the reveal');

  // the remote's own line: an order that is unknown or belongs to an earlier step
  await R.addInitScript(() => { window.__sent = []; window.__raw = []; const s = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) { window.__chan = this; window.__raw.push(ArrayBuffer.isView(d) ? d.slice() : d); window.__sent.push(d instanceof ArrayBuffer || ArrayBuffer.isView(d) ? new TextDecoder().decode(d) : String(d)); return s.call(this, d); }; });
  await R.reload(); await ready(R, 'Close voting'); await R.click('#extraBtn'); await R.waitForTimeout(300); const sent = await R.evaluate(() => window.__sent);
  assert(sent.length && !sent.some(d => /more|"do"/.test(d)), 'what the phone sends is encrypted');
  const t = () => P.evaluate(() => JSON.parse(localStorage.getItem('livequiz-session-v2')).deadline), d0 = await t();
  await R.evaluate(() => { const old = window.__raw.slice(); old.forEach(d => window.__chan.send(d)); }); await R.waitForTimeout(400); assert(await t() === d0, 'a message sent a second time does nothing');

  log('One phone at a time');
  await P.click('#remoteBtn'); await P.click('[data-rem="other"]'); await P.waitForSelector('#remQr'); assert(await R.$('#net.ok'), 'the first phone stays the remote until another one is allowed');
  const R2 = await page(PHONE, 'remote 2'); await R2.goto(await P.getAttribute('#remQr', 'data-url')); await P.click('#remYes'); await R2.waitForSelector('#net.ok'); await has(R, 'no longer the remote'); assert(true, 'a new phone takes over, and the first one is told');
  await R.reload(); await has(R, 'Use this phone as the remote'); assert(true, '… and cannot come back');
  await P.click('#remOff'); await has(R2, 'no longer the remote'); await P.waitForSelector('#remQr'); assert(!(await P.evaluate(() => JSON.parse(localStorage.getItem('livequiz-session-v2')).remoteKey)), 'Remove the phone works');
}

async function exams() {
  log('Exam');
  const P = await player(path.join(ROOT, 'tests/fixtures/pictures.quiz.json')); await P.check('#modeExam', { force: true }).catch(async () => { await P.click('input[name="mode"][value="exam"]', { force: true }); });
  const { R } = await pair(P), S = await student(P);
  await go(R, 'Start quiz'); await has(R, 'Exam'); await answer(S, 'C'); await ready(R, 'Next case'); assert(!(await R.$('#extraBtn')), 'after a case there is only Next case: no answer for the class');
  await R.click('#moreBtn'); await R.click('[data-menu="end"]'); await R.click('[data-menu="end"]'); await ready(R, 'Show the results'); assert(await phase(P) === 'reveal', 'End exam goes to the review of the answers'); await R.click('#goBtn'); await has(R, 'Quiz finished'); assert(true, '… and then to the results');

  log('Self-paced exam');
  const P2 = await player(path.join(ROOT, 'tests/fixtures/pictures.quiz.json')); await P2.click('label:has(input[name="mode"][value="exam"])'); await P2.click('label:has(input[name="pace"][value="self"])');
  const r = (await pair(P2)).R; await student(P2); await go(r, 'Start quiz'); await has(r, 'Self-paced exam'); await has(r, '0 of 1 finished');
  const d = () => P2.evaluate(() => JSON.parse(localStorage.getItem('livequiz-session-v2')).deadline), d0 = await d(); await r.click('#extraBtn'); await r.waitForTimeout(400);
  assert(await d() === d0 + 300000 && !(await r.$('#goBtn')), 'progress, +5 minutes, and no next step: students move on alone');
  await r.click('#moreBtn'); await r.click('[data-menu="end"]'); await r.click('[data-menu="end"]'); await has(r, 'Quiz finished'); assert(await phase(P2) === 'end', 'the exam can be ended from the phone');
}

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', PEER, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${PEER}/`); await waitUp(BASE + '/remote/');
  browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  await Promise.all([practice(), whoCannot(), exams()]);
  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
