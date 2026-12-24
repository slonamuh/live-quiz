// Self-study in Practice: the time for each case and for the whole set.
//
//   npm test        (or: node tests/studytime.js; screenshots go to tests/output/)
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
  const KEY = 'livequiz-study-progress-v1';
  const run = p => p.evaluate(k => Object.values(JSON.parse(localStorage.getItem(k)))[0], KEY);
  const sec = (p, id) => p.$eval(id, e => { const [m, s] = e.textContent.split(':').map(Number); return m * 60 + s; });
  const reach = (p, id, n) => p.waitForFunction(([id, n]) => { const e = document.querySelector(id); if (!e) return false; const [m, s] = e.textContent.split(':').map(Number); return m * 60 + s >= n; }, [id, n], { timeout: 9000 });
  const at = (p, n) => waitHead(p, `Practice · Case ${n} of 3`);
  const S = await open({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });

  log('The normal screen');
  assert(!(await S.isVisible('#times')), 'no time before the start');
  await S.click('#goBtn'); await at(S, 1);
  assert((await sec(S, '#caseTime')) <= 1 && (await sec(S, '#setTime')) <= 1 && await S.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('header').offsetHeight < 100), 'both start at 0:00 and fit a small phone');
  await reach(S, '#caseTime', 2); assert((await sec(S, '#setTime')) >= 2, 'both count up');
  await S.click('#skipBtn'); await at(S, 2); assert((await sec(S, '#caseTime')) <= 1 && (await sec(S, '#setTime')) >= 2, 'the next case starts at 0:00; the whole set goes on');
  await reach(S, '#caseTime', 1); await S.click('#prevBtn'); await at(S, 1);
  assert((await sec(S, '#caseTime')) >= 2, 'coming back to a case, its time goes on from where it stopped');
  await S.click('#opts [data-pick="C"]'); await S.click('#submitBtn'); await S.waitForSelector('#verdict.good');
  const t0 = (await run(S)).t[0], all = await sec(S, '#setTime'); await reach(S, '#setTime', all + 2);
  assert((await run(S)).t[0] === t0 && (await sec(S, '#caseTime')) === Math.floor(t0 / 1000), 'after the answer the time of the case stands still; the whole set counts the reading too');
  await S.screenshot({ path: `${OUT}/66-time-phone.png` });
  assert(await S.evaluate(() => document.getElementById('verdict').getBoundingClientRect().top >= document.querySelector('header').getBoundingClientRect().bottom), 'the answer is not hidden under the times');
  await S.click('#allBtn'); await S.waitForSelector('.cells'); assert(!(await S.$('#caseTime')) && await S.isVisible('#setTime'), 'All cases shows the whole set only');
  await S.click('#homeBtn'); await S.waitForSelector('#mine .setrow'); const u = (await run(S)).total; await S.waitForTimeout(2200);
  assert((await run(S)).total === u && !(await S.isVisible('#times')), 'nothing counts while the set is not on the screen');
  await S.reload(); await S.click('#mine .setrow'); await S.click('#goBtn'); await S.waitForSelector('.cells'); assert((await sec(S, '#setTime')) >= Math.floor(u / 1000), 'after closing the page the time goes on from there');
  await S.click('.cell >> nth=1'); await at(S, 2); await S.click('#opts [data-pick="F"]'); await S.click('#submitBtn'); await S.click('#nextBtn'); await at(S, 3); await S.click('#opts [data-pick="A"]'); await S.click('#submitBtn');
  // known times, to check the sums
  await S.evaluate(k => { const a = JSON.parse(localStorage.getItem(k)), p = Object.values(a)[0]; p.t = { 0: 58000, 1: 130000, 2: 52000 }; p.total = 3725000; localStorage.setItem(k, JSON.stringify(a)); }, KEY);
  await S.click('#nextBtn'); await S.waitForSelector('#score');
  assert(/^Total time 1:02:0\d · average 1:20 a case$/.test(await S.textContent('#timeTotal')) && (await S.$$eval('.resrow .tm', ts => ts.map(t => t.textContent).join())) === '0:58,2:10,0:52', 'the results show the total, the average and the time of every case');
  await S.screenshot({ path: `${OUT}/67-time-results.png` });
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes'); assert(!(await S.isVisible('#times')), 'practising mistakes is not timed');

  log('Exam, and a run from before the timers');
  await S.click('#homeBtn'); await S.click('#mine .setrow'); await S.check('#modeExam'); await S.click('#goBtn'); await waitHead(S, 'Exam · Case 1'); assert(!(await S.isVisible('#times')), 'the normal Exam is as before');
  await S.evaluate(k => { const a = JSON.parse(localStorage.getItem(k)), id = Object.keys(a)[0]; a[id] = { ver: a[id].ver, startedAt: 1, mode: 'practice', i: 1, answers: { 0: 'C' }, done: false, miss: null }; localStorage.setItem(k, JSON.stringify(a)); }, KEY);
  await S.goto(`${BASE}/study/`); await S.click('#mine .setrow'); await S.click('#goBtn'); await at(S, 2); await reach(S, '#caseTime', 1);
  assert((await sec(S, '#setTime')) >= 1, 'an older run goes on and counts from now');

  log('NBME style, on a laptop');
  const D = await open({ viewport: { width: 1280, height: 720 } });
  await D.check('#nbme'); await D.click('#goBtn'); await D.waitForSelector('#nbTime #caseTime'); await reach(D, '#caseTime', 1);
  await D.keyboard.press('c'); await D.keyboard.press('Enter'); await D.waitForSelector('#verdict.good'); const c = (await run(D)).t[0], n = await sec(D, '#setTime'); await reach(D, '#setTime', n + 2);
  assert((await run(D)).t[0] === c, 'the item time stops at the answer, the block time goes on');
  await D.screenshot({ path: `${OUT}/68-time-nbme.png` });
  await D.click('#nbPause'); const w = (await run(D)).total; await D.waitForTimeout(2200); assert((await run(D)).total === w, 'Pause stops both');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
