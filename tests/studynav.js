// Self-study: Back, Flag, All cases, Next and Finish, in Practice and in Exam.
//
//   npm test        (or: node tests/studynav.js; screenshots go to tests/output/)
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
const head = p => p.textContent('#ht');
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
  const answer = async l => { await S.click(`#opts [data-pick="${l}"]`); await S.click('#submitBtn'); };
  const at = (m, n) => waitHead(S, `${m} · Case ${n} of 3`);
  const cells = () => S.$$eval('.cell', cs => cs.map(c => (c.classList.contains('an') ? 'a' : '-') + (c.querySelector('i') ? 'f' : '')).join(' '));

  log('Practice');
  await S.click('#goBtn'); await at('Practice', 1);
  assert(await S.$eval('#prevBtn', b => b.disabled) && await S.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.navrow button')].every(b => b.scrollWidth <= b.clientWidth + 1)), 'Back, Flag, All cases and Next fit a small phone; no Back on the first case');
  await S.click('#opts [data-pick="A"]'); await S.click('#flagBtn');
  assert(!!(await S.$('#flagBtn.on')) && !!(await S.$('.opt.sel[data-l="A"]')), 'a case can be flagged; the choice stays');
  await S.click('#skipBtn'); await S.waitForSelector('#unsaved');
  assert((await head(S)).includes('Case 1'), 'leaving with a choice not submitted warns first');
  await S.click('#skipBtn'); await at('Practice', 2);
  await answer('F'); await S.waitForSelector('#verdict.good');
  await S.screenshot({ path: `${OUT}/58-studynav-practice.png` });
  await S.click('#nextBtn'); await at('Practice', 3);
  await S.click('#prevBtn'); await at('Practice', 2);
  assert(!!(await S.$('#verdict.good')) && !!(await S.$('.explain')) && !(await S.$('#submitBtn')), 'Back shows an answered case with its explanation; the answer is final');
  await S.click('#allBtn'); await S.waitForSelector('.cells');
  assert((await cells()) === '-f a -' && (await S.textContent('#ovN')) === '1 of 3', 'All cases shows what is answered and flagged');
  await S.reload(); await S.waitForSelector('#mine .setrow');
  assert((await S.textContent('#mine')).includes('In progress: 1 of 3 answered'), 'the list of sets says how many are answered');
  await S.click('#mine .setrow'); await S.click('#goBtn'); await S.waitForSelector('.cells');
  assert((await cells()) === '-f a -', '“Continue” comes back to the same place, flags kept');
  await S.click('.cell >> nth=2'); await at('Practice', 3); await answer('A'); await S.waitForSelector('#verdict');
  assert((await S.textContent('#nextBtn')) === 'All cases', 'after the last case, with one left out, All cases follows');
  await S.click('#nextBtn'); await S.waitForSelector('.cells'); await S.click('#finBtn');
  assert(/1 case has no answer/.test(await S.textContent('#finWarn')), 'Finish says how many cases have no answer');
  await S.click('[data-do="nofin"]'); await S.waitForSelector('#finWarn', { state: 'detached' });
  await S.click('#finBtn'); await S.click('#finBtn'); await S.waitForSelector('#score');
  assert((await S.textContent('#score')) === '1 / 3' && (await S.$$('.mk.none')).length === 1 && (await S.$$('.resrow .fl')).length === 1, 'the results mark the case without an answer and the flagged one');
  assert((await S.textContent('#missCard')).includes('2 cases'), 'a case without an answer counts as one to practise');

  log('Exam');
  await S.click('#againBtn'); await S.check('#modeExam'); await S.click('#goBtn'); await at('Exam', 1);
  assert(!(await S.$('#flagBtn.on')), 'a new run starts without flags');
  await answer('A'); await at('Exam', 2);
  await S.click('#prevBtn'); await at('Exam', 1);
  assert((await S.textContent('#saved')).includes('Saved: A') && !!(await S.$('.opt.sel[data-l="A"]')) && !(await S.$('#verdict, .explain')), 'Back shows the saved answer, not whether it is right');
  await S.click('#skipBtn'); await at('Exam', 2); await S.click('#prevBtn'); await at('Exam', 1);
  assert(true, 'moving on from a saved answer needs no warning');
  await answer('C'); await at('Exam', 2); await answer('F'); await at('Exam', 3); await answer('B');
  await S.waitForSelector('.cells');
  assert((await cells()) === 'a a a', 'after the last case: All cases');
  await S.screenshot({ path: `${OUT}/59-studynav-all.png` });
  await S.click('#finBtn'); await S.waitForSelector('#finWarn'); await S.click('#finBtn'); await S.waitForSelector('#score');
  assert((await S.textContent('#score')) === '3 / 3', 'the score uses the changed answer');

  log('On a laptop');
  const D = await open({ viewport: { width: 1280, height: 720 } });
  await D.click('#goBtn'); await waitHead(D, 'Practice · Case 1');
  await D.keyboard.press('ArrowRight'); await waitHead(D, 'Practice · Case 2'); await D.keyboard.press('ArrowLeft'); await waitHead(D, 'Practice · Case 1');
  await D.keyboard.press('c'); await D.keyboard.press('Enter'); await D.waitForSelector('#verdict.good');
  await D.keyboard.press('Enter'); await waitHead(D, 'Practice · Case 2');
  await D.click('#allBtn'); await D.waitForSelector('.cells'); await D.mouse.click(5, 400);
  await D.keyboard.press('Enter'); await D.keyboard.press('Enter'); await D.waitForTimeout(200);
  assert(!!(await D.$('.cells')) && !(await D.$('#finWarn, #score')), 'arrows move, letters choose, Enter submits, and Enter never finishes a run by accident');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
