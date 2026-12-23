// Self-study: Practise my mistakes.
//
//   npm test        (or: node tests/mistakes.js; screenshots go to tests/output/)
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
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const S = await ctx.newPage();
  S.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });
  const pick = async l => { await S.click(`#opts [data-pick="${l}"]`); await S.click('#submitBtn'); };
  const saved = () => S.evaluate(() => Object.values(JSON.parse(localStorage.getItem('livequiz-study-progress-v1')))[0]);
  await S.goto(`${BASE}/study/`);
  await S.setInputFiles('#file', path.join(FIX, 'pictures.quiz.json'));                  // answers C, F, B
  await S.waitForSelector('#goBtn');
  assert(!(await S.$('#missCard')), 'a set not done yet has no mistakes to practise');

  log('Finish an exam with two mistakes');
  await S.check('#modeExam'); await S.click('#goBtn');
  for (const [i, l] of ['A', 'F', 'A'].entries()) { await waitHead(S, `Exam · Case ${i + 1} of 3`); await pick(l); }
  await S.waitForSelector('.cells'); await S.click('#finBtn'); await S.waitForSelector('#finWarn'); await S.click('#finBtn');
  await S.waitForSelector('#score');
  assert((await S.textContent('#missCard')).includes('2 cases to practise again'), 'the results offer to practise the missed cases');
  await S.screenshot({ path: `${OUT}/55-study-mistakes.png` });

  log('Practise my mistakes');
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes · 1 of 2');
  assert((await S.textContent('.stem')).includes('Test case one'), 'only missed cases come, the first one first');
  await pick('C'); await S.waitForSelector('#verdict.good');
  assert(!!(await S.$('.explain')), 'the answer and explanation follow each case, also after an exam');
  await S.click('#nextBtn'); await waitHead(S, 'My mistakes · 2 of 2');
  assert((await S.textContent('.stem')).includes('Test case three'), 'the case answered correctly before is left out');
  await S.reload(); await S.waitForSelector('#mine .setrow');
  assert((await S.textContent('#mine')).includes('Last score 1 / 3 (33%) · Exam · 1 to practise again'), 'the list shows the last score and how many are left');
  await S.click('#mine .setrow'); await S.waitForSelector('#missCard');
  assert((await S.textContent('#retryBtn')) === 'Continue my mistakes', 'after closing the page the round can be continued');
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes · 2 of 2');
  await pick('D'); await S.waitForSelector('#verdict.bad'); await S.click('#nextBtn');
  await S.waitForSelector('#missLeft');
  assert((await S.textContent('#score')) === '1 / 2' && (await S.textContent('#missLeft')).includes('1 case still to practise'), 'the round ends with how many were right and how many are left');
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes · 1 of 1');
  await pick('B'); await S.click('#nextBtn'); await S.waitForSelector('#missLeft');
  assert((await S.textContent('#missLeft')).includes('No mistakes left') && !(await S.$('#retryBtn')), 'a case leaves the list once it is right');
  await S.click('#setBtn'); await S.waitForSelector('#missNone');
  assert((await S.textContent('#last')).includes('1 / 3') && !(await S.$('#missCard')), 'the set keeps its last score');

  log('A set finished before this version');
  await S.evaluate(() => { const k = 'livequiz-study-progress-v1', a = JSON.parse(localStorage.getItem(k)); for (const p of Object.values(a)) { delete p.miss; delete p.re; } localStorage.setItem(k, JSON.stringify(a)); });
  await S.reload(); await S.click('#mine .setrow'); await S.waitForSelector('#missCard');
  assert((await S.textContent('#missCard')).includes('2 cases'), 'its mistakes are found from the saved answers');

  log('Starting the set again');
  await S.check('input[name="mode"][value="practice"]'); await S.click('#goBtn'); await waitHead(S, 'Practice · Case 1 of 3');
  assert((await saved()).miss.length === 2, 'the list is kept until the new run is finished');
  for (const [i, l] of ['C', 'F', 'B'].entries()) { await waitHead(S, `Practice · Case ${i + 1} of 3`); await pick(l); await S.click('#nextBtn'); }
  await S.waitForSelector('#score');
  assert((await S.textContent('#score')) === '3 / 3' && !(await S.$('#missCard, #missNone')), 'all correct: nothing to practise');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
