// Self-study on a touch screen: swiping between cases, and the button at the end of the explanation.
//
//   npm test        (or: node tests/studyswipe.js; screenshots go to tests/output/)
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
  const PHONE = { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true };
  const S = await open(PHONE);
  const cdp = new Map();
  // a real touch, sent to the browser: from (x, y) by dx, dy, in ms
  const swipe = async (p, dx, dy = 0, { x = 180 - dx / 2, y = 320, ms = 120 } = {}) => {
    if (!cdp.has(p)) cdp.set(p, await p.context().newCDPSession(p)); const c = cdp.get(p), N = 6;
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= N; i++) { await p.waitForTimeout(ms / N); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / N, y: y + dy * i / N }] }); }
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(80);
  };
  const LEFT = -160, RIGHT = 160;
  const at = (p, m, n) => waitHead(p, `${m} · Case ${n} of 3`);
  const item = (p, n) => p.waitForFunction(n => (document.getElementById('nbInfo') || {}).innerText?.replace(/\s+/g, ' ').startsWith(`Item: ${n} of 3`), n, { timeout: 5000 });
  const title = p => p.textContent('#ht');

  log('The normal screen');
  await S.click('#goBtn'); await at(S, 'Practice', 1);
  assert(await S.isVisible('#swipeHint'), 'a line says that swiping works');
  await swipe(S, RIGHT); assert((await title(S)).includes('Case 1'), 'nothing before the first case');
  await swipe(S, LEFT); await at(S, 'Practice', 2); await swipe(S, RIGHT); await at(S, 'Practice', 1);
  assert(!(await S.$('#swipeHint')), 'left opens the next case, right the one before; the line is gone after the first swipe');
  await swipe(S, 30, -260); await swipe(S, -110, -100); await swipe(S, -40); await swipe(S, LEFT, 0, { ms: 1100 }); await swipe(S, 160, 0, { x: 8 });
  assert((await title(S)).includes('Case 1'), 'scrolling, a slanted, short or slow move, and the edge of the screen change nothing');
  await S.evaluate(() => scrollTo(0, 9999)); await S.click('#opts [data-pick="A"]'); await swipe(S, LEFT); await S.waitForSelector('#unsaved');
  assert((await title(S)).includes('Case 1'), 'an answer that is not saved still warns first'); await swipe(S, LEFT); await at(S, 'Practice', 2);
  await S.click('#labBtn'); await S.waitForSelector('#labQ'); await swipe(S, LEFT); assert((await title(S)).includes('Case 2'), 'no change under the lab values'); await S.click('#labBtn'); await S.waitForSelector('#labQ', { state: 'hidden' });
  await swipe(S, LEFT); await at(S, 'Practice', 3); await swipe(S, LEFT); await S.waitForSelector('.cells'); assert(true, 'after the last case: All cases');
  await S.click('#finBtn'); await S.click('#finBtn'); await S.waitForSelector('#score'); await swipe(S, LEFT); assert(await S.isVisible('#score'), 'the results do not move');
  await S.click('.resrow >> nth=0'); await waitHead(S, 'Review · Case 1'); await swipe(S, LEFT); await waitHead(S, 'Review · Case 2'); await swipe(S, RIGHT); await waitHead(S, 'Review · Case 1');
  assert(true, 'it works in the review too');

  log('NBME style');
  const N = await open(PHONE); await N.check('#nbme'); await N.click('#goBtn'); await item(N, 1);
  assert(await N.isVisible('#swipeHint') && !(await N.$('#nbGo2')), 'the line is there; one button before the answer');
  await N.click('#opts [data-pick="A"]'); await N.click('#nbGo'); await N.waitForSelector('#nbGo2');
  await N.$eval('#nbMain', m => m.scrollTo(0, m.scrollHeight)); await N.waitForTimeout(300);
  assert(await N.evaluate(() => { const b = document.getElementById('nbGo2').getBoundingClientRect(), e = document.querySelector('.explain').getBoundingClientRect(), m = document.getElementById('nbMain').getBoundingClientRect(); return b.top >= e.bottom && b.bottom <= m.bottom; }), 'at the end of the explanation there is a second Proceed button, in view');
  await N.screenshot({ path: `${OUT}/69-swipe-nbme.png` });
  await swipe(N, LEFT); await item(N, 2); assert(await N.$eval('#nbMain', m => m.scrollTop === 0), 'a swipe after reading opens the next item, from its top');
  await swipe(N, RIGHT); await item(N, 1); await N.click('#nbGo2'); await item(N, 2); assert(true, 'the second button does the same');
  await N.click('#opts [data-pick="B"]'); await swipe(N, LEFT); await item(N, 3); await swipe(N, RIGHT); await item(N, 2); assert(!!(await N.$('.opt.sel[data-l="B"]')), 'a choice not submitted yet is kept');
  await N.click('#nbNotes'); await swipe(N, LEFT, 0, { y: 520 }); await item(N, 2); await N.click('#nbPanel [data-do="nbclose"]'); assert(true, 'a swipe on an open panel does nothing');
  await swipe(N, LEFT); await item(N, 3); await swipe(N, LEFT); await item(N, 3); assert(!(await N.$('#endBox')), 'the last item stays; End Block never opens by a swipe');

  log('On a laptop');
  const D = await open({ viewport: { width: 1280, height: 720 } }); await D.check('#nbme'); await D.click('#goBtn'); await item(D, 1);
  assert(!(await D.$('#swipeHint')), 'no line about swiping');
  await D.mouse.move(800, 400); await D.mouse.wheel(600, 0); await D.waitForTimeout(300); await item(D, 1); await D.keyboard.press('ArrowRight'); await item(D, 2);
  assert(true, 'a sideways move on the trackpad changes nothing; the arrow keys do');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
