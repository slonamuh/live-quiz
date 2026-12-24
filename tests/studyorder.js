// Self-study: the order of the cases, as in the set or shuffled, in both modes.
//
//   npm test        (or: node tests/studyorder.js; screenshots go to tests/output/)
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
  const S = await (await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })).newPage();
  S.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });
  // Eight cases "Order case 1" … "Order case 8"; the answer is A for odd ones and B for even ones.
  const N = 8, set = { format: 'live-quiz', version: 1, id: 'order', title: 'Order set', questions: Array.from({ length: N }, (_, i) => ({ stem: `Order case ${i + 1}.`, lead: 'Which one?', options: ['One', 'Two', 'Three'], answer: i % 2 ? 'B' : 'A', explain: `Because ${i + 1}.`, concept: `Concept ${i + 1}` })) };
  const num = async () => +/Order case (\d+)\./.exec(await S.textContent('.stem'))[1];
  const run = async (mode, from, to, wrong) => {          // answers positions from…to; returns the case numbers seen
    const seen = [];
    for (let i = from; i <= to; i++) {
      await waitHead(S, `${mode} · Case ${i} of ${N}`); const c = await num(); seen.push(c);
      await S.click(`#opts [data-pick="${c === wrong ? 'C' : c % 2 ? 'A' : 'B'}"]`); await S.click('#submitBtn');
      if (mode === 'Practice') { await S.waitForSelector('#verdict'); if (i < to || to === N) await S.click('#nextBtn'); }
    }
    return seen;
  };
  const inSet = Array.from({ length: N }, (_, i) => i + 1).join(), sorted = a => a.slice().sort((x, y) => x - y).join();
  const concepts = async () => (await S.$$eval('.resrow .rt b', bs => bs.map(b => +b.textContent.replace('Concept ', ''))));

  await S.goto(`${BASE}/study/`);
  await S.setInputFiles('#file', { name: 'order.quiz.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(set)) });
  await S.waitForSelector('#orderShuffle');
  assert(await S.$eval('input[name="order"][value="set"]', i => i.checked), 'As in the set is the default');

  log('Practice, as in the set');
  await S.click('#goBtn');
  assert((await run('Practice', 1, N)).join() === inSet, 'the cases come in the order of the set');
  await S.waitForSelector('#score'); await S.click('#againBtn');

  log('Exam, shuffled');
  await S.check('#modeExam'); await S.check('#orderShuffle');
  await S.screenshot({ path: `${OUT}/57-study-order.png`, fullPage: true });
  await S.click('#goBtn');
  let seen = await run('Exam', 1, 3, 5);
  await waitHead(S, 'Exam · Case 4'); const fourth = await num();
  await S.reload(); await S.click('#mine .setrow'); await S.waitForSelector('#orderShuffle');
  assert(await S.$eval('#orderShuffle', i => i.checked), 'the choice is remembered');
  await S.click('#goBtn'); await waitHead(S, 'Exam · Case 4');
  assert((await num()) === fourth, 'after closing the page the run goes on in the same shuffled order');
  seen = seen.concat(await run('Exam', 4, N, 5));
  await S.waitForSelector('.cells'); await S.click('#finBtn'); await S.waitForSelector('#finWarn'); await S.click('#finBtn');
  await S.waitForSelector('#score');
  assert(seen.join() !== inSet && sorted(seen) === inSet, 'every case comes once, in another order (' + seen.join(' ') + ')');
  assert((await S.textContent('#score')) === `${N - 1} / ${N}`, 'the score is right');
  assert((await concepts()).join() === seen.join() && (await S.$$('.mk.no')).length === 1 && (await S.$eval('.resrow:has(.mk.no)', r => r.textContent)).includes('Concept 5'), 'the results list the cases in the order they were answered');
  await S.click('.resrow >> nth=2'); await waitHead(S, `Review · Case 3 of ${N}`);
  assert((await num()) === seen[2] && (await S.textContent('.explain')).includes(`Because ${seen[2]}.`), 'tapping a case opens that case');
  await S.click('#nextRevBtn'); await waitHead(S, 'Review · Case 4'); assert((await num()) === seen[3], '… and Next follows the same order');
  await S.click('[data-do="prev"]'); await waitHead(S, 'Review · Case 3'); await S.click('[data-do="results"]');
  await S.click('#retryBtn'); await waitHead(S, 'My mistakes · 1 of 1');
  assert((await num()) === 5, 'Practise my mistakes finds the missed case');

  log('Practice, shuffled');
  await S.click('#homeBtn'); await S.click('#mine .setrow'); await S.waitForSelector('#orderShuffle'); await S.check('input[name="mode"][value="practice"]'); await S.click('#goBtn');
  const again = await run('Practice', 1, N);
  assert(again.join() !== inSet && sorted(again) === inSet, 'Practice can be shuffled too');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
