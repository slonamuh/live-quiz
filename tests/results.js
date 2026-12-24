// Past results: every session is kept in the player's browser, finished or not.
//
//   npm test        (or: node tests/results.js; screenshots go to tests/output/)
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

async function phone(browser, url) {
  const s = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  s.on('pageerror', e => { errors++; log('[phone pageerror]', e.message); });
  await s.goto(url); await s.waitForSelector('text=You’re in', { timeout: 25000 }); return s;
}
async function answer(s, n, l) {
  await s.waitForFunction(n => document.getElementById('ht').textContent.startsWith('Case ' + n + ' '), n, { timeout: 15000 });
  await s.click(`.opt[data-l="${l}"]`); await s.click('button[data-sure="1"]');
}

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', RELAY_PORT, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${RELAY_PORT}/`); await waitUp(BASE + '/join/');
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const P = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true })).newPage();
  P.on('pageerror', e => { errors++; log('[player pageerror]', e.message); });
  const load = async () => {
    await P.waitForSelector('#file', { state: 'attached' });
    await P.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/pictures.quiz.json'));
    await P.waitForSelector('.net.ok', { timeout: 20000 });
    return P.getAttribute('#copyBtn', 'data-url');
  };
  const rows = () => P.$$eval('#past .rrow', rs => rs.map(r => r.textContent));
  const csvOf = async sel => { const [dl] = await Promise.all([P.waitForEvent('download'), P.click(sel)]); return fs.readFileSync(await dl.path(), 'utf8'); };
  await P.goto(`${BASE}/?${PQ}`);
  await P.waitForSelector('#recent .hint');
  assert(await P.$eval('#pastbox', b => b.hidden), 'no Past results box before the first quiz');

  log('A quiz that is never finished');
  let s = await phone(browser, await load());
  await P.click('#startBtn'); await answer(s, 1, 'C');
  await P.waitForSelector('text=Voting closed', { timeout: 15000 });
  await P.waitForTimeout(800);
  await P.reload(); await P.click('#freshBtn'); await P.waitForSelector('#past .rrow');
  let r = await rows();
  assert(r.length === 1 && r[0].includes('100%') && r[0].includes('1 student') && r[0].includes('not finished'), 'its results are kept, marked “not finished”');
  await s.context().close();

  log('A finished quiz');
  s = await phone(browser, await load());
  const sid = await s.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('livequiz-sid-')).map(k => localStorage.getItem(k))[0]);
  await P.click('#startBtn');
  for (let i = 1; i <= 3; i++) {
    await answer(s, i, i === 1 ? 'C' : 'A');
    await P.waitForSelector('text=Voting closed', { timeout: 15000 });
    await P.keyboard.press('Enter'); await P.waitForSelector('.ans'); await P.keyboard.press('Enter');
  }
  await P.waitForSelector('.avg');
  await P.waitForFunction(() => /Past results/.test(document.getElementById('keptnote').textContent));
  const avg = await P.textContent('.avg'), csv = await csvOf('[data-act="csv"]');
  assert(true, 'the results screen says the results are kept');
  await P.click('[data-act="change"]');
  assert(/load another set/.test(await P.textContent('[data-act="change"]')) && !/clear/.test(await P.textContent('[data-act="change"]')), 'leaving no longer warns that the results are cleared');
  await P.click('[data-act="change"]');
  await P.waitForFunction(() => document.querySelectorAll('#past .rrow').length === 2);
  r = await rows();
  assert(r[0].includes(avg) && !r[0].includes('not finished') && r[0].includes('3 cases'), 'the newest is first, with its class average (' + avg + ')');
  assert(await P.evaluate(() => { const b = document.getElementById('past').getBoundingClientRect(), c = document.querySelector('.libside').getBoundingClientRect(); return b.height > 60 && b.bottom <= c.bottom && c.bottom <= innerHeight && document.getElementById('recent').getBoundingClientRect().height > 60; }), 'both lists fit a 1280×720 laptop');
  await P.screenshot({ path: `${OUT}/80-past-results.png` });

  log('Looking back');
  await P.click('#past .rrow:first-child [data-past]'); await P.waitForSelector('#pastover');
  assert((await P.textContent('.pastavg')) === avg && (await P.$$('#pastover .hard .lbl')).length === 3 && (await P.textContent('#pastover')).includes('Placeholder concept one'), 'View shows the average and every case with its concept');
  await P.screenshot({ path: `${OUT}/81-past-result.png` });
  assert((await csvOf('[data-pastcsv]')) === csv, 'the CSV is the same as on the day');
  await P.keyboard.press('Escape'); await P.waitForSelector('#pastover', { state: 'detached' });
  const stored = await P.evaluate(() => new Promise(res => { const q = indexedDB.open('livequiz-results'); q.onsuccess = () => { const g = q.result.transaction('results').objectStore('results').getAll(); g.onsuccess = () => res(JSON.stringify(g.result)); }; }));
  assert(sid && !stored.includes(sid), 'only class totals are stored, no phone ids');

  log('Removing');
  await P.click('#past .rrow:last-child [data-pastdel]');
  assert((await rows()).length === 2 && /Remove for good\?/.test((await rows())[1]), 'Remove asks once more');
  await P.click('#past .rrow:last-child [data-pastdel]');
  await P.waitForFunction(() => document.querySelectorAll('#past .rrow').length === 1);
  await P.reload(); await P.waitForSelector('#past .rrow');
  assert((await rows()).length === 1 && (await rows())[0].includes(avg), 'then only that one is gone, also after a reload');

  assert(errors === 0, 'no script errors on the screen or the phones');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
