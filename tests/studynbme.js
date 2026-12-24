// Self-study: NBME style, in Exam and in Practice (the exam screen: clock, item list, mark, strikeout, highlight, notes, calculator, End Block).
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
  const secs = p => p.$eval('#clock', c => { const [m, s] = c.textContent.split(':').map(Number); return m * 60 + s; });
  const KEY = 'livequiz-study-progress-v1';
  const saved = p => p.evaluate(k => Object.values(JSON.parse(localStorage.getItem(k))).sort((a, b) => b.startedAt - a.startedAt)[0], KEY);
  const item = (p, n, of = 3) => p.waitForFunction(t => (document.getElementById('nbInfo') || {}).innerText?.replace(/\s+/g, ' ').startsWith(t), `Item: ${n} of ${of}`, { timeout: 8000 });
  const list = p => p.$$eval('#rail button', bs => bs.map(b => (b.classList.contains('an') ? 'a' : '-') + (b.classList.contains('now') ? 'n' : '') + (b.querySelector('.fl') ? 'f' : '') + (b.title ? 'p' : '')).join(' '));
  // every button of the two bars is inside the window and none lies on another one
  const tidy = p => p.evaluate(() => { const r = [...document.querySelectorAll('.nbbar button, .nbtime')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect());
    return document.documentElement.scrollWidth <= innerWidth && document.getElementById('nbMain').scrollWidth <= document.getElementById('nbMain').clientWidth && r.every((a, i) => a.left >= 0 && a.right <= innerWidth && r.every((b, j) => i === j || a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)); });
  const begin = async p => { await p.check('#modeExam'); await p.check('#nbme'); await p.click('#goBtn'); };

  const marks2 = p => p.$$eval('#rail button', bs => bs.map(b => b.innerText.replace(/\s+/g, '') + (b.querySelector('.res.ok') ? 'ok' : b.querySelector('.res.no') ? 'no' : '')).join(' '));      // “✗1no 2 3”

  log('The option');
  const D = await open({ viewport: { width: 1280, height: 720 } });
  assert(await D.isVisible('#nbmeRow') && !(await D.isChecked('#nbme')) && (await D.textContent('#nbmeRow')).includes('no time limit'), 'Practice offers NBME style, off at first, without a clock');
  await D.check('#modeExam');
  assert(await D.isVisible('#nbmeRow') && !(await D.isChecked('#nbme')) && (await D.textContent('#nbmeRow')).includes('4:30 for this set'), 'Exam offers it with the time for this set');
  await begin(D); await item(D, 1);

  log('The exam screen on a laptop');
  assert(!(await D.isVisible('header')) && !(await D.isVisible('#dock')) && await tidy(D), 'the exam has its own screen; nothing overlaps');
  assert((await list(D)) === '-n - -' && await D.$eval('#prevBtn', b => b.disabled), 'the list shows every item; a dot means not answered');
  await D.click('[data-cross="A"]'); await D.click('[data-cross="B"]'); await D.click('[data-cross="B"]'); await D.click('#opts [data-pick="D"]', { button: 'right' });
  assert((await D.$$eval('.optrow.out .opt', os => os.map(o => o.dataset.l).join())) === 'A,D' && !(await D.$('.opt.sel')), '“ab” or a right click strikes an option out; it does not choose it');
  await D.click('#opts [data-pick="D"]');
  assert(!(await D.$('.optrow.out [data-l="D"]')) && await D.isDisabled('[data-cross="D"]') && (await saved(D)).answers[0] === 'D', 'choosing an option saves it at once, and takes its strikeout away');
  await D.click('.nbmark'); assert((await list(D)) === 'anf - -', 'Mark Question puts a flag in the list; the dot is gone after an answer');
  const drag = async (a, b) => { const r = await D.evaluate(([a, b]) => { const t = document.createTreeWalker(document.getElementById('nbText'), NodeFilter.SHOW_TEXT).nextNode(), g = document.createRange(); g.setStart(t, a); g.setEnd(t, b); const q = g.getBoundingClientRect(); return [q.left, q.right, q.top + q.height / 2]; }, [a, b]); await D.mouse.move(r[0], r[2]); await D.mouse.down(); await D.mouse.move(r[1], r[2], { steps: 6 }); await D.mouse.up(); };
  await drag(5, 13); const marks = () => D.$$eval('#nbText mark', ms => ms.map(m => m.textContent).join('|'));
  assert((await marks()) === 'case one', 'dragging over the text highlights it');
  const text = await D.textContent('#nbText');
  await D.click('#nbNotes'); await D.fill('#nbNote', 'Think <b>again</b>'); await D.click('#nbPanel .row [data-do="nbclose"]');
  assert((await list(D)) === 'anfp - -' && (await D.getAttribute('#rail button', 'title')) === 'Think <b>again</b>', 'a note is kept as plain text, and shown in the list');
  await D.click('#nbCalc'); const calc = async ks => { for (const k of ks.split(' ')) await D.click(`[data-key="${k}"]`); return D.textContent('#calcOut'); };
  assert((await calc('C 1 2 × 1 . 5 + 2 =')) === '20' && (await calc('C 0 . 1 + 0 . 2 =')) === '0.3' && (await calc('C 9 √ M+ C 5 − MR =')) === '2' && (await calc('C 4 ÷ 0 =')) === 'Error' && (await calc('C 7')) === '7', 'the calculator counts correctly');
  await D.click('#nbLab'); await D.waitForSelector('#lab'); assert(await D.isVisible('#labQ') && await D.isVisible('#nbText') && await D.isVisible('#nbTime') && (await calc('C 6 × 7 =')) === '42', 'the lab values open beside the case, and the calculator beside them');
  await D.screenshot({ path: `${OUT}/62-nbme-laptop.png` }); await D.click('#nbLab');
  await D.waitForFunction(() => document.getElementById('lab').hidden && !(history.state && history.state.lab)); await D.click('#nbCalc');
  await D.click('#skipBtn'); await item(D, 2); await D.click('#rail button >> nth=0'); await item(D, 1);
  assert((await marks()) === 'case one' && await D.isChecked('#nbMark') && !!(await D.$('.optrow.out [data-l="A"]')) && !!(await D.$('.opt.sel[data-l="D"]')) && !(await D.$('#verdict')) && (await D.textContent('#nbText')) === text, 'coming back to an item shows everything as it was, not whether it is right');
  await D.click('#nbText mark'); assert((await marks()) === '', 'a click on a highlight removes it');
  await D.click('#nbSet'); await D.click('[data-size="1.45"]'); await D.click('#nbStrike');
  assert(!(await D.isVisible('.cross')) && await D.$eval('#nbMain', m => parseFloat(getComputedStyle(m).fontSize) > 22) && await tidy(D), 'Settings: larger text, and the strikeout buttons can be hidden');
  await D.click('[data-size="1"]'); await D.click('#nbStrike'); await D.keyboard.press('Escape');

  log('Full screen');
  const full = on => D.waitForFunction(on => !!document.fullscreenElement === on && document.getElementById('nbFull')?.getAttribute('aria-pressed') === String(on), on, { timeout: 5000 });
  assert(!(await D.evaluate(() => !!document.fullscreenElement)), 'off at first');
  await D.click('#nbFull'); await full(true); await D.click('#skipBtn'); await item(D, 2); await full(true); await D.click('#prevBtn'); await item(D, 1);
  assert(await tidy(D), 'Full Screen opens it, and it stays from item to item');
  await D.click('#nbPause'); await D.waitForFunction(() => !document.fullscreenElement); await D.click('#goBtn'); await item(D, 1); await full(true);
  assert(true, 'Pause leaves it; Continue opens it again');
  await D.evaluate(() => document.exitFullscreen()); await full(false);                          // what Esc does in a browser
  await D.click('#nbPause'); await D.click('#goBtn'); await item(D, 1); await D.waitForTimeout(400);
  assert(!(await D.evaluate(() => !!document.fullscreenElement)), 'after Esc it stays off');

  log('The clock');
  const t1 = await secs(D); await D.waitForFunction(t => { const [m, s] = document.getElementById('clock').textContent.split(':').map(Number); return m * 60 + s <= t - 2; }, t1, { timeout: 6000 });
  assert(t1 <= 270 && t1 > 200, 'the block time counts down from 4:30');
  await D.click('#nbPause'); await D.waitForSelector('#inprog'); const u1 = (await saved(D)).used; await D.waitForTimeout(2300);
  assert((await saved(D)).used === u1 && await D.isVisible('header') && /Exam · NBME style · 4:\d\d left/.test(await D.textContent('#inprog')), 'Pause leaves the exam and stops the clock');
  await D.reload(); await D.click('#mine .setrow'); await D.waitForSelector('#inprog'); assert(await D.isChecked('#nbme'), 'the choice is remembered'); await D.click('#goBtn'); await item(D, 1);

  log('End Block');
  await D.click('#nbFull'); await full(true);
  await D.keyboard.press('c'); await D.keyboard.press('ArrowRight'); await item(D, 2); await D.keyboard.press('f'); await D.click('#nbGo'); await item(D, 3);
  assert((await D.textContent('#nbGo')) === 'End Block' && await D.isDisabled('#skipBtn'), 'after the last item comes End Block');
  assert(!(await D.$('.nblist .res')), 'an Exam does not show right or wrong in the list');
  await D.click('#nbGo'); assert(/1 item not answered\. 1 item marked\./.test(await D.textContent('#endBox')), 'End Block says what is not answered and what is marked');
  await D.screenshot({ path: `${OUT}/63-nbme-end.png` });
  await D.click('#endBox .row [data-do="nbclose"]'); await item(D, 3); await D.keyboard.press('b'); await D.click('#nbEnd'); await D.click('#finBtn'); await D.waitForSelector('#score');
  assert((await D.textContent('#score')) === '3 / 3' && /Time used: 0:\d\d of 4:30/.test(await D.textContent('#timeUsed')) && await D.isVisible('header') && (await D.$$('.resrow .fl')).length === 1, 'then the usual results, with the time used and the marked item');
  await D.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 }); assert(true, 'the end also leaves full screen');

  log('Where a browser has no full screen (iPhone)');
  const I = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })).newPage();
  await I.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
  I.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });
  await I.goto(`${BASE}/study/`); await I.setInputFiles('#file', path.join(FIX, 'pictures.quiz.json')); await I.waitForSelector('#goBtn'); await begin(I); await item(I, 1);
  assert(!(await I.$('#nbFull')) && await tidy(I), 'the button is not there');

  log('On a phone');
  const S = await open({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await S.check('#modeExam'); await S.check('#nbme'); await S.screenshot({ path: `${OUT}/60-nbme-option.png`, fullPage: true }); await S.click('#goBtn'); await item(S, 1);
  assert(await tidy(S) && !(await S.isVisible('#rail')), 'all buttons fit a small phone and nothing overlaps');
  assert(await S.evaluate(() => getComputedStyle(document.getElementById('app')).backgroundColor === 'rgb(255, 255, 255)' && getComputedStyle(document.querySelector('.opt')).color === 'rgb(0, 0, 0)'), 'the exam is light also on a phone in dark mode');
  await S.click('#opts [data-pick="C"]'); await S.click('[data-cross="A"]'); await S.screenshot({ path: `${OUT}/61-nbme-phone.png` });
  await S.click('#nbInfo'); await S.waitForSelector('#rail.open'); await S.click('#rail button >> nth=1'); await item(S, 2);
  assert(!(await S.isVisible('#rail')), 'a tap on “Item 1 of 3” opens the list; a tap in it opens that item');
  await S.click('#nbLab'); assert(await S.isVisible('#labQ'), 'the lab values open');
  // almost no time left: the exam must end by itself, also with the lab values open
  await S.evaluate(k => { const a = JSON.parse(localStorage.getItem(k)), p = Object.values(a)[0]; p.used = p.limit - 3500; localStorage.setItem(k, JSON.stringify(a)); }, KEY);
  await S.waitForSelector('#nbTime.low', { timeout: 4000 }); assert(true, 'near the end the clock turns red');
  await S.waitForSelector('#score', { timeout: 9000 });
  assert((await S.textContent('#score')) === '1 / 3' && (await S.textContent('#timeUsed')).includes('The time ran out (4:30)') && !(await S.isVisible('#lab')) && await S.evaluate(() => !document.body.classList.contains('nb') && document.body.style.overflow === ''), 'when the time is up the exam ends by itself and what was answered counts');
  assert((await S.$$('.mk.none')).length === 2 && (await S.textContent('#missCard')).includes('2 cases'), 'items without an answer count as ones to practise');
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes'); assert(!(await S.$('#clock')) && !!(await S.$('#submitBtn')), 'practising mistakes looks as always');

  log('Practice, on a laptop');
  const P = await open({ viewport: { width: 1280, height: 720 } });
  await P.check('#nbme'); await P.click('#goBtn'); await item(P, 1);
  assert(await tidy(P) && /^Item Time: 0:0\dBlock Time: 0:0\d$/.test(await P.textContent('#nbTime')) && await P.isDisabled('#nbGo') && (await P.textContent('#nbGo')) === 'Submit Answer', 'the same screen, with Submit Answer; the time counts up, without a limit');
  await P.click('#opts [data-pick="A"]'); await P.click('[data-cross="B"]');
  assert(!(await saved(P)).answers[0] && (await list(P)) === '-n - -' && (await marks2(P)) === '1 2 3' && !(await P.$('#verdict')), 'choosing alone does not answer yet');
  await P.click('#skipBtn'); await item(P, 2); await P.click('#prevBtn'); await item(P, 1);
  assert(!!(await P.$('.opt.sel[data-l="A"]')) && await P.isEnabled('#nbGo'), 'the choice is still there after moving away');
  await P.click('#nbGo'); await P.waitForSelector('#verdict.bad');
  assert(!!(await P.$('.opt.wrong[data-l="A"]')) && !!(await P.$('.opt.correct[data-l="C"]')) && await P.isVisible('.explain') && (await list(P)) === 'an - -', 'Submit Answer shows right and wrong, and the explanation');
  await P.keyboard.press('c'); assert((await saved(P)).answers[0] === 'A' && await P.isDisabled('#opts [data-pick="C"]') && await P.isDisabled('[data-cross="B"]'), 'a shown answer is final');
  await P.keyboard.press('Enter'); await item(P, 2); await P.keyboard.press('f'); await P.keyboard.press('Enter'); await P.waitForSelector('#verdict.good'); await P.keyboard.press('Enter'); await item(P, 3);
  assert(true, 'letters and Enter are enough: choose, submit, go on');
  assert((await marks2(P)) === '✗1no ✓2ok 3' && /^Item 1, incorrect$/.test(await P.getAttribute('#rail button >> nth=0', 'aria-label')) && /^Item 2, correct$/.test(await P.getAttribute('#rail button >> nth=1', 'aria-label')), 'the list marks submitted items as correct or incorrect');
  await P.screenshot({ path: `${OUT}/64-nbme-practice.png` });
  await P.click('#nbPause'); await P.waitForSelector('#inprog'); assert(/Practice · NBME style$/.test((await P.textContent('#inprog')).trim()), 'Pause leaves it; it can be continued');
  await P.click('#goBtn'); await item(P, 3); await P.click('#nbEnd'); assert(/1 item not answered/.test(await P.textContent('#endBox')) && (await P.textContent('#endBox')).includes('you see your results'), 'End Block says what is not answered');
  await P.keyboard.press('Escape'); await P.keyboard.press('b'); await P.click('#nbGo'); await P.waitForSelector('#verdict.good'); assert((await P.textContent('#nbGo')) === 'See results', 'after the last answer: See results');
  await P.click('#nbGo'); await P.waitForSelector('#score');
  assert((await P.textContent('#score')) === '2 / 3' && !(await P.$('#timeUsed')) && (await P.textContent('#missCard')).includes('1 case'), 'the results, without a time limit');

  log('Practice, on a phone in dark mode');
  const M = await open({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await M.check('#nbme'); await M.click('#goBtn'); await item(M, 1); await M.click('#opts [data-pick="C"]'); await M.click('#nbGo'); await M.waitForSelector('#verdict.good'); await M.waitForTimeout(600);
  assert(await tidy(M) && await M.evaluate(() => { const v = document.getElementById('verdict').getBoundingClientRect(), m = document.getElementById('nbMain').getBoundingClientRect(); return v.top >= m.top - 1 && v.bottom <= m.bottom + 1 && getComputedStyle(document.querySelector('.explain')).backgroundColor === 'rgb(255, 255, 255)'; }), 'the answer comes into view; everything fits and is light');
  await M.screenshot({ path: `${OUT}/65-nbme-practice-phone.png` });

  log('A run started with the first NBME style (24 December), left on All cases');
  await S.evaluate(k => { const a = JSON.parse(localStorage.getItem(k)), id = Object.keys(a)[0]; a[id] = { ver: a[id].ver, startedAt: Date.now(), mode: 'exam', i: 3, answers: { 0: 'C', 1: 'A' }, out: { 1: { B: 1 } }, done: false, miss: null, limit: 270000, used: 9000 }; localStorage.setItem(k, JSON.stringify(a)); }, KEY);
  await S.goto(BASE + '/study/'); await S.click('#mine .setrow'); await S.click('#goBtn'); await item(S, 3); assert((await list(S)) === 'a a -n', 'it goes on in the new screen');

  log('A long set, and an Exam without the option');
  const big = { format: 'live-quiz', version: 1, id: 'big', title: 'Long set', questions: Array.from({ length: 40 }, (_, i) => ({ stem: `Long case ${i + 1}. ` + 'The patient has had a cough for two weeks. '.repeat(i === 34 ? 60 : 1), lead: 'Which one?', options: ['One', 'Two', 'Three'], answer: 'A', explain: 'Because.' })) };
  await D.click('#homeBtn'); await D.setInputFiles('#file', { name: 'big.quiz.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(big)) });
  await D.waitForSelector('text=40 cases · from a file'); await begin(D); await item(D, 1, 40);
  assert(/^(1:00:00|59:5\d)$/.test(await D.textContent('#clock')), '40 cases have one hour');
  await D.click('#rail button >> nth=34'); await item(D, 35, 40);
  const seen = () => D.evaluate(() => { const n = document.querySelector('#rail .now').getBoundingClientRect(); return n.top >= 0 && n.bottom <= innerHeight; });
  await D.click('#opts [data-pick="B"]'); assert(await seen(), 'the list scrolls to the open item and stays there when an answer is chosen');
  assert(await D.$eval('#nbMain', m => m.scrollHeight > m.clientHeight && m.scrollTop > 0), 'a long case scrolls between the two bars');
  await D.click('#nbPause'); await D.click('#homeBtn'); await D.click('#mine .setrow >> nth=1'); await D.check('#modeExam'); await D.uncheck('#nbme'); await D.click('#goBtn'); await waitHead(D, 'Exam · Case 1');
  assert(!(await D.$('#clock')) && !(await D.$('.cross')) && !!(await D.$('#submitBtn')), 'without the option an Exam is as before');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
