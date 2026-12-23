// Self-paced exam: skipping, flagging, going back, changing an answer, All cases and Finish exam.
//
//   npm test        (or: node tests/examnav.js; screenshots go to tests/output/)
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

async function phone(browser, url, old) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  if (old) {                                        // a phone page from before v24 does not send `nav` in its hello
    const t = fs.readFileSync(path.join(ROOT, 'join/index.html'), 'utf8'); if (!t.includes(', nav: 1 }')) throw new Error('the hello message changed: update this test');
    fs.writeFileSync(path.join(OUT, 'old-join.html'), t.replace(', nav: 1 }', ' }')); url = url.replace('/join/', '/tests/output/old-join.html');
  }
  const s = await ctx.newPage();
  s.on('pageerror', e => { errors++; log('[phone pageerror]', e.message); });
  await s.goto(url); await s.waitForSelector('text=You’re in', { timeout: 25000 }); return s;
}
const at = (s, t) => s.waitForFunction(x => document.getElementById('ht').textContent === x && !document.querySelector('.dock .navrow button#allBtn:disabled'), t, { timeout: 10000 });
const on = n => 'Exam · Case ' + n + ' of 3';
async function answer(s, l, sure = 1) { await s.click(`.opt[data-l="${l}"]`); await s.click(`button[data-sure="${sure}"]`); }
const cells = s => s.$$eval('.cell', cs => cs.map(c => (c.classList.contains('an') ? 'a' : '-') + (c.querySelector('i') ? 'f' : '')).join(' '));

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', RELAY_PORT, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${RELAY_PORT}/`); await waitUp(BASE + '/join/');
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const P = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  P.on('pageerror', e => { errors++; log('[player pageerror]', e.message); });
  await P.goto(`${BASE}/?${PQ}`);
  await P.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/pictures.quiz.json'));   // answers C, F, B
  await P.waitForSelector('.net.ok', { timeout: 20000 });
  await P.check('#modeExam'); await P.check('#paceSelf');
  const url = await P.getAttribute('#copyBtn', 'data-url');
  const [s, old] = await Promise.all([phone(browser, url), phone(browser, url, true)]);
  await P.click('#startBtn'); await at(s, on(1));
  const rdone = n => P.waitForFunction(n => document.getElementById('rdone').textContent === n, String(n), { timeout: 8000 });

  log('Skip, flag, go back');
  assert(await s.$eval('#prevBtn', b => b.disabled) && await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.navrow button')].every(b => b.scrollWidth <= b.clientWidth + 1)), 'Back, Flag, All cases and Next fit a small phone; no Back on the first case');
  await s.click('#flagBtn'); await s.waitForSelector('#flagBtn.on:not(:disabled)');
  await s.screenshot({ path: `${OUT}/90-examnav-case.png` });
  await s.click('#skipBtn'); await at(s, on(2));
  assert(!(await s.$('#flagBtn.on')), 'a case can be flagged and skipped');
  await answer(s, 'A', 0); await at(s, on(3));
  await s.click('#prevBtn'); await at(s, on(2));
  assert((await s.textContent('#saved')).includes('A (guessing)') && !!(await s.$('.opt.sel[data-l="A"]')) && !(await s.$('.banner, .explain')), 'going back shows the saved answer, not whether it is right');

  log('Change an answer');
  await s.click('.opt[data-l="F"]'); await s.click('#skipBtn');
  await s.waitForSelector('#unsaved');
  assert(/F is not saved yet/.test(await s.textContent('#unsaved')) && (await s.textContent('#ht')) === on(2), 'leaving with a new choice not saved warns first');
  await s.click('#skipBtn'); await at(s, on(3));
  await s.click('#prevBtn'); await at(s, on(2));
  assert((await s.textContent('#saved')).includes('A (guessing)'), '… and leaving anyway keeps the old answer');
  await answer(s, 'F'); await at(s, on(3));
  await s.click('#prevBtn'); await at(s, on(2));
  assert((await s.textContent('#saved')).includes('F (sure)'), 'a changed answer replaces the old one');

  log('All cases');
  await s.click('#allBtn'); await s.waitForSelector('.cells');
  assert((await cells(s)) === '-f a -' && (await s.textContent('#ovN')) === '1 of 3', 'All cases shows what is answered and flagged');
  await s.screenshot({ path: `${OUT}/91-examnav-all.png` });
  await s.reload(); await s.waitForSelector('.cells', { timeout: 25000 });
  assert((await cells(s)) === '-f a -', 'a reload keeps the place, the answers and the flags');
  await s.click('.cell >> nth=0'); await at(s, on(1));
  await answer(s, 'C'); await at(s, on(2));
  await s.click('#allBtn'); await s.waitForSelector('.cells');

  log('Finish exam');
  await s.click('#finBtn');
  assert(/1 case has no answer/.test(await s.textContent('#finWarn')), 'Finish exam says how many cases have no answer');
  await s.screenshot({ path: `${OUT}/92-examnav-finish.png` });
  await s.click('[data-nofin]'); await s.waitForSelector('#finWarn', { state: 'detached' });
  await rdone(0);
  await s.click('.cell >> nth=2'); await at(s, on(3)); await answer(s, 'A'); await s.waitForSelector('.cells');
  await s.click('#finBtn'); await s.click('#finBtn'); await s.waitForSelector('text=Finished ✓'); await rdone(1);
  assert((await s.textContent('#app')).includes('You answered 3 of 3'), 'after a second tap the student has finished');
  await P.reload(); await P.click('#resumeBtn'); await P.waitForSelector('.rungrid');
  await s.waitForFunction(() => /Finished ✓/.test(document.body.textContent) && !document.querySelector('.banner'), null, { timeout: 25000 });
  assert((await P.textContent('#rdone')) === '1', '… also after the player is reloaded');

  log('A phone page from before v24');
  await old.waitForFunction(() => !document.querySelector('.banner') && document.querySelector('.opt:not(:disabled)'), null, { timeout: 25000 });
  assert(!(await old.$('.navrow')), 'it has no navigation');
  for (const [i, l] of ['C', 'F', 'B'].entries()) { await old.waitForFunction(t => document.getElementById('ht').textContent === t, on(i + 1)); await answer(old, l); }
  await old.waitForSelector('text=Finished ✓'); await rdone(2);
  assert(true, '… moves forward only and finishes after its last case, as before');

  log('The end');
  await P.click('[data-act="end"]'); await P.click('[data-act="end"]'); await P.waitForSelector('.avg');
  await s.waitForSelector('.score'); await old.waitForSelector('.score');
  assert((await s.textContent('.score')).trim() === '2 / 3' && (await old.textContent('.score')).trim() === '3 / 3', 'the score uses the last saved answers');
  assert(errors === 0, 'no script errors on the screen or the phones');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
