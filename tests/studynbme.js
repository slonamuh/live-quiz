// Self-study: an Exam in NBME style (clock, crossing out, saving on tap, case numbers at the side).
//
//   npm test        (or: node tests/studynbme.js; screenshots go to tests/output/)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`;
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }

const children = [];
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }
const waitHead = (p, s) => p.waitForFunction(t => document.getElementById('ht').textContent.startsWith(t), s, { timeout: 8000 });

(async () => {
  children.push(spawn('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT], { cwd: ROOT, stdio: 'ignore' }));
  await waitUp(BASE + '/study/');
  const browser = await chromium.launch();
  const open = async view => {
    const S = await (await browser.newContext({ ...view, serviceWorkers: 'block' })).newPage();
    S.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });
    await S.goto(`${BASE}/study/`);
    await S.setInputFiles('#file', path.join(FIX, 'pictures.quiz.json'));                // answers C, F, B
    await S.waitForSelector('#goBtn'); return S;
  };
  const S = await open({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  const clock = async p => { const [m, s] = (await p.textContent('#clock')).split(':').map(Number); return m * 60 + s; };
  const saved = p => p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('livequiz-study-progress-v1')))[0]);

  log('The option');
  assert(!(await S.isVisible('#nbmeRow')), 'Practice has no NBME style');
  await S.check('#modeExam');
  assert(await S.isVisible('#nbmeRow') && !(await S.isChecked('#nbme')) && (await S.textContent('#nbmeRow')).includes('4:30 for this set'), 'Exam offers it, off at first, with the time for this set');
  await S.check('#nbme'); await S.screenshot({ path: `${OUT}/60-nbme-option.png`, fullPage: true });
  await S.click('#goBtn'); await waitHead(S, 'Case 1 of 3');

  log('On a phone');
  assert(await S.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('ht').scrollWidth <= document.getElementById('ht').clientWidth && [...document.querySelectorAll('.navrow button')].every(b => b.scrollWidth <= b.clientWidth + 1)), 'title, clock, Labs and the buttons fit a small phone');
  assert(!(await S.$('#submitBtn')) && !(await S.isVisible('#rail')), 'nothing to submit; no case numbers at the side on a phone');
  await S.click('[data-cross="A"]'); await S.click('[data-cross="B"]'); await S.click('[data-cross="B"]');
  assert((await S.$$eval('.optrow.out .opt', os => os.map(o => o.dataset.l).join())) === 'A' && !(await S.$('.opt.sel')), '✕ crosses an option out, and back; it does not choose it');
  await S.click('#opts [data-pick="D"]'); await S.click('#flagBtn'); await S.screenshot({ path: `${OUT}/61-nbme-phone.png` });
  await S.click('#skipBtn'); await waitHead(S, 'Case 2 of 3');
  assert((await saved(S)).answers[0] === 'D', 'an answer is saved when it is tapped, without a warning on Next');
  await S.click('#prevBtn'); await waitHead(S, 'Case 1 of 3');
  assert(!!(await S.$('.opt.sel[data-l="D"]')) && !!(await S.$('.optrow.out [data-l="A"]')) && !(await S.$('#verdict')), 'Back shows the answer and the crossed-out option, not whether it is right');
  await S.click('[data-cross="D"]');
  assert(!(await S.$('.opt.sel')) && !(await saved(S)).answers[0], 'crossing out the answer takes it away');
  await S.click('#opts [data-pick="A"]'); assert(!(await S.$('.optrow.out [data-l="A"]')) && (await saved(S)).answers[0] === 'A', 'choosing a crossed-out option brings it back');
  await S.click('#opts [data-pick="C"]');

  log('The clock');
  const t1 = await clock(S); await S.waitForFunction(t => { const [m, s] = document.getElementById('clock').textContent.split(':').map(Number); return m * 60 + s <= t - 2; }, t1, { timeout: 6000 });
  assert(t1 <= 270 && t1 > 200, 'the clock counts down from 4:30');
  await S.click('#homeBtn'); await S.waitForSelector('#mine .setrow'); const u1 = (await saved(S)).used; await S.waitForTimeout(2300);
  assert((await saved(S)).used === u1 && !(await S.isVisible('#clock')), 'it stops while the exam is not on the screen');
  assert((await S.textContent('#mine')).includes('Exam · NBME style'), 'the list of sets names the style');
  await S.reload(); await S.click('#mine .setrow'); await S.waitForSelector('#inprog');
  assert(/4:\d\d left/.test(await S.textContent('#inprog')) && await S.isChecked('#nbme'), 'after closing the page: the time left, and the choice is remembered');
  await S.click('#goBtn'); await waitHead(S, 'Case 1 of 3'); await S.click('#allBtn'); await S.waitForSelector('.cells');
  const u2 = (await saved(S)).used; await S.waitForFunction(u => Object.values(JSON.parse(localStorage.getItem('livequiz-study-progress-v1')))[0].used > u, u2, { timeout: 4000 });
  assert(await S.isVisible('#clock'), 'it also runs on All cases');
  await S.click('.cell >> nth=1'); await waitHead(S, 'Case 2 of 3'); await S.click('#labBtn');
  // almost no time left: the exam must end by itself, also with the lab values open
  await S.evaluate(() => { const k = 'livequiz-study-progress-v1', a = JSON.parse(localStorage.getItem(k)), p = Object.values(a)[0]; p.used = p.limit - 3500; localStorage.setItem(k, JSON.stringify(a)); });
  await S.waitForSelector('#clock.low', { timeout: 4000 }); assert(true, 'near the end the clock turns red');
  await S.waitForSelector('#score', { timeout: 9000 });
  assert((await S.textContent('#score')) === '1 / 3' && (await S.textContent('#timeUsed')).includes('The time ran out (4:30)') && !(await S.isVisible('#lab')) && !(await S.isVisible('#clock')), 'when the time is up the exam ends by itself and what was answered counts');
  assert((await S.$$('.mk.none')).length === 2 && (await S.textContent('#missCard')).includes('2 cases'), 'cases without an answer count as ones to practise');
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes'); assert(!(await S.isVisible('#clock')) && !(await S.$('.cross')) && !!(await S.$('#submitBtn')), 'practising mistakes has no clock');

  log('On a laptop');
  const D = await open({ viewport: { width: 1280, height: 720 } });
  await D.check('#modeExam'); await D.check('#nbme'); await D.click('#goBtn'); await waitHead(D, 'Case 1 of 3');
  const rail = () => D.$$eval('#rail button', bs => bs.map(b => (b.classList.contains('an') ? 'a' : '-') + (b.classList.contains('now') ? 'n' : '') + (b.querySelector('i') ? 'f' : '')).join(' '));
  assert(await D.isVisible('#rail') && (await rail()) === '-n - -', 'the case numbers are at the side');
  await D.keyboard.press('c'); await D.click('#flagBtn'); assert((await rail()) === 'anf - -', '… and show what is answered and flagged');
  await D.screenshot({ path: `${OUT}/62-nbme-laptop.png` });
  await D.keyboard.press('ArrowRight'); await waitHead(D, 'Case 2 of 3'); await D.keyboard.press('f'); await D.click('#rail button >> nth=2'); await waitHead(D, 'Case 3 of 3');
  await D.keyboard.press('b'); await D.mouse.click(5, 300); await D.keyboard.press('Enter'); await D.waitForSelector('.cells');
  assert((await D.$$('.cell.an')).length === 3, 'letters, arrows and Enter work; after the last case: All cases');
  await D.click('#finBtn'); await D.waitForSelector('#finWarn'); await D.click('#finBtn'); await D.waitForSelector('#score');
  assert((await D.textContent('#score')) === '3 / 3' && /Time used: 0:\d\d of 4:30/.test(await D.textContent('#timeUsed')), 'the results show the score and the time used');
  await D.click('#againBtn'); await D.uncheck('#nbme'); await D.click('#goBtn'); await waitHead(D, 'Exam · Case 1');
  assert(!(await D.isVisible('#clock')) && !(await D.$('.cross')) && !!(await D.$('#submitBtn')), 'without the option an Exam is as before');

  log('A long set');
  const big = { format: 'live-quiz', version: 1, id: 'big', title: 'Long set', questions: Array.from({ length: 40 }, (_, i) => ({ stem: `Long case ${i + 1}.`, lead: 'Which one?', options: ['One', 'Two', 'Three'], answer: 'A', explain: 'Because.' })) };
  await D.click('#homeBtn'); await D.setInputFiles('#file', { name: 'big.quiz.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(big)) });
  await D.waitForSelector('text=40 cases · from a file'); await D.check('#nbme'); await D.click('#goBtn'); await waitHead(D, 'Case 1 of 40');
  assert(/^(1:00:00|59:5\d)$/.test(await D.textContent('#clock')), '40 cases have one hour');
  await D.click('#allBtn'); await D.click('.cell >> nth=34'); await waitHead(D, 'Case 35 of 40');
  const seen = () => D.evaluate(() => { const r = document.getElementById('rail').getBoundingClientRect(), n = document.querySelector('#rail .now').getBoundingClientRect(); return n.top >= r.top && n.bottom <= r.bottom && r.bottom <= document.getElementById('dock').getBoundingClientRect().top; });
  assert(await seen(), 'the list of numbers scrolls to the open case and ends above the buttons');
  await D.click('#opts [data-pick="B"]'); assert(await seen(), '… and stays there when an answer is chosen');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
