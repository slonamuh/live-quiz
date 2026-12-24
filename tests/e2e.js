// End-to-end test: one presenter and several simulated phones, all in headless Chromium.
//
//   npm install && npx playwright install chromium
//   npm test                      (screenshots go to tests/output/)
//
// It starts its own PeerJS relay (127.0.0.1:9000) and a static web server (127.0.0.1:8080)
// serving this repository, so it never touches the public PeerJS server.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', RELAY_PORT = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`;
const PQ = `ph=127.0.0.1&pp=${RELAY_PORT}&ps=0`;          // use the local relay instead of the public one
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }

const children = [];
function start(cmd, args) { const p = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' }); children.push(p); return p; }
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }

async function answer(s, l, sure) {
  await s.click(`.opt[data-l="${l}"]`);
  await s.click(`button[data-sure="${sure ? 1 : 0}"]`);
  await s.waitForSelector('.dock .msg >> text=Answer sent', { timeout: 10000 });
}
async function phone(browser, url, tag, dark) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light' });
  const s = await ctx.newPage();
  s.on('pageerror', e => { errors++; log(`[${tag} pageerror]`, e.message); });
  await s.goto(url); return s;
}
async function lobbyUrl(P) { await P.waitForSelector('#code'); await P.waitForSelector('.net.ok', { timeout: 20000 }); await P.waitForSelector('#copyBtn'); return (await P.getAttribute('#copyBtn', 'data-url')).trim(); }

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', RELAY_PORT, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${RELAY_PORT}/`); await waitUp(BASE + '/join/');

  // Local WebRTC between browser contexts needs real host candidates, not mDNS names.
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const P = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })).newPage();
  P.on('pageerror', e => { errors++; log('[presenter pageerror]', e.message); });
  log('Addresses');
  await P.goto(`${BASE}/presenter.html?${PQ}#x`);
  await P.waitForSelector('#file', { state: 'attached' });
  assert(P.url() === `${BASE}/?${PQ}#x`, 'the old presenter.html address forwards to the player, keeping its parameters');
  assert(!(await P.$('.studentnote')) && !(await P.textContent('header')).includes('Student?'), 'the player’s main page has no note for students');
  const old = await phone(browser, `${BASE}/?s=ABCDE&${PQ}#k=${'A'.repeat(22)}`, 'old-link');
  await old.waitForURL(/\/join\/\?s=ABCDE/);
  assert(new URL(old.url()).hash === '#k=' + 'A'.repeat(22) && (await old.$$('#file')).length === 0, 'an old student link to the site’s main address goes on to the phone page, key kept');
  await old.context().close();
  await P.evaluate(b => localStorage.setItem('livequiz-settings-v1', JSON.stringify({ studentUrl: b + '/', t1: 90 })), BASE);
  await P.goto(`${BASE}/?${PQ}`);

  log('Library');
  await P.waitForSelector('#file', { state: 'attached' });
  assert((await P.getAttribute('.pagenav [aria-current]', 'aria-current')) === 'page' && (await P.textContent('.pagenav [aria-current]')) === 'Player' &&
    (await P.getAttribute('#navEditor', 'href')).startsWith('editor.html') && (await P.getAttribute('#navStudy', 'href')) === 'study/', 'the top bar links the teacher pages: Player · Editor · Self-study');
  { let id = ''; for (let i = 0; i < 8 && id !== 'file'; i++) { await P.keyboard.press('Tab'); id = await P.evaluate(() => document.activeElement && document.activeElement.id); }
    assert(id === 'file', '“Choose quiz file…” can be reached with the Tab key'); }
  await P.setInputFiles('#file', path.join(FIX, 'not-json.quiz.json'));
  await P.waitForSelector('#loaderr .warn');
  assert((await P.textContent('#loaderr')).includes('not a quiz file'), 'non-JSON file is rejected with a message');
  await P.setInputFiles('#file', path.join(FIX, 'broken.quiz.json'));
  await P.waitForFunction(() => document.querySelector('#loaderr').textContent.includes('Case 1: needs 2 to 8'));
  assert(true, 'broken pack is rejected, naming the question and the problem');
  // As a file saved before the format was renamed (v23 and earlier): it must still open.
  const oldFile = fs.readFileSync(path.join(FIX, 'sample-25.quiz.json'), 'utf8').replace('"format": "live-quiz"', '"format": "acsom-live-quiz"');
  assert(oldFile.includes('acsom-live-quiz'), 'the first set is a quiz file with the old format name');
  await P.setInputFiles('#file', { name: 'old.quiz.json', mimeType: 'application/json', buffer: Buffer.from(oldFile) });
  let url = await lobbyUrl(P);
  assert((await P.textContent('#packinfo')) === '25 cases' && (await P.textContent('#packtitle')).length > 0, 'the top bar shows the loaded set');
  assert(url.startsWith(BASE + '/join/?') && url.includes('ph=127.0.0.1'), 'the QR code opens the phone page (join/); an old remembered address is moved there');
  { const b = await P.$eval('#startBtn', e => e.getBoundingClientRect().bottom), sc = await P.$eval('#setup', e => e.scrollHeight <= e.clientHeight + 1);
    assert(b <= 768 && sc, '“Start quiz” and the whole “How to run it” panel fit a 1366×768 laptop'); }
  assert(!(await P.$('#join .url')) && !!(await P.$('#copyBtn')), 'the join screen offers “Copy link”, not the long link');
  assert(await P.$eval('#modePractice', i => i.checked) && !(await P.$('#paceSelf')) && !!(await P.$('#t2')) && !!(await P.$('#sa')) && !(await P.$('#su')), 'Practice: no Pace choice (it runs together); Revote and Start at case are in view; the phone page address is not');
  await P.check('#modeExam');
  assert(!!(await P.$('#paceSelf')) && !(await P.$('#t2')) && !(await P.$('#orderShuffle')), 'Exam: the Pace choice appears and Revote goes');
  await P.check('#paceSelf');
  assert(!!(await P.$('#orderShuffle')) && !!(await P.$('#tp')) && !(await P.$('#t1')), 'Exam · Self-paced: the order of the cases and a total time');
  await P.check('#modePractice');
  assert(!(await P.$('#paceSelf')) && !!(await P.$('#t1')), 'back to Practice: together again');
  await P.click('#settingsBtn'); await P.waitForSelector('#setover #su');
  assert((await P.inputValue('#su')) === BASE + '/join/' && (await P.textContent('#setover')).includes('Keys and clicker'), 'Settings (top bar): the phone page address and the keys');
  await P.keyboard.press('Escape'); await P.waitForSelector('#setover', { state: 'detached' });
  const rootScale = pg => pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--scale').trim());
  const fs0 = await P.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  await P.click('[data-act="bigger"]'); await P.click('[data-act="bigger"]');
  const fs1 = await P.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  assert((await P.textContent('#tsizeval')) === '125%' && (await rootScale(P)) === '1.25' && Math.abs(fs1 / fs0 - 1.25) < 0.02, 'A+ makes the text bigger on a single screen (125%)');
  await P.click('[data-act="smaller"]'); await P.click('[data-act="smaller"]');
  assert((await P.textContent('#tsizeval')) === '100%', 'A− brings it back');
  await P.screenshot({ path: `${OUT}/01-lobby.png` });

  log('Session with three phones');
  const S = [];
  for (let i = 0; i < 3; i++) S.push(await phone(browser, url, 'S' + i, i === 2));
  for (const s of S) await s.waitForSelector('text=You’re in', { timeout: 25000 });
  await P.waitForFunction(() => document.querySelector('#joined b').textContent === '3', null, { timeout: 15000 });
  const lobbyCode = await P.textContent('#code');
  await P.reload();
  await P.waitForSelector('#resumeBtn', { timeout: 10000 });
  assert(/was in the lobby, with 3 students/.test(await P.textContent('.card')), 'a reload in the lobby offers to continue once students have joined');
  await P.click('#resumeBtn');
  assert((await lobbyUrl(P)) === url && (await P.textContent('#code')) === lobbyCode, '… with the same code and link');
  await P.waitForFunction(() => document.querySelector('#joined b').textContent === '3', null, { timeout: 25000 });
  for (const s of S) await s.waitForFunction(() => /You’re in/.test(document.body.textContent) && !document.querySelector('.banner'), null, { timeout: 25000 });
  assert(true, '… and the phones come back by themselves');
  assert(await S[0].$eval('#labBtn', b => b.hidden), 'no Labs button before the quiz starts');
  await P.click('#startBtn');
  for (const s of S) await s.waitForSelector('.opt');

  log('Lab values on the phone');
  const L = S[0], phoneUrl = L.url();
  await L.click('#labBtn');
  await L.waitForSelector('#lab:not([hidden]) .labr');
  const row = async name => L.$$eval('#labList .labr', (rs, n) => { const r = rs.find(x => x.firstChild.textContent.startsWith(n)); return r ? r.querySelector('.v').textContent : null; }, name);
  assert((await row('Sodium')) === '136–146 mEq/L' && (await row('Potassium')) === '3.5–5.0 mEq/L', 'Labs opens the NBME reference values on the Serum tab');
  assert(await L.$eval('#tm', t => t.getBoundingClientRect().bottom <= document.getElementById('lab').getBoundingClientRect().top + 1 && t.textContent.length > 0), 'the timer stays visible above the lab values');
  await L.fill('#labQ', 'bun');
  assert((await row('Urea nitrogen')) === '7–18 mg/dL', 'search finds a test by its abbreviation (BUN)');
  await L.fill('#labQ', 'glucose');
  assert((await L.$$('#labList .labr')).length === 3, 'search looks across all tabs (serum and CSF glucose)');
  await L.fill('#labQ', '');
  await L.click('#labTabs button[data-tab="Blood"]');
  assert((await row('Hemoglobin, female')) === '12.0–16.0 g/dL' && (await row('Platelet count')) === '150,000–400,000/mm³', 'the Blood tab lists the hematologic values');
  await L.screenshot({ path: `${OUT}/03-phone-labs.png` });
  await L.goBack();
  await L.waitForSelector('#lab', { state: 'hidden' });
  assert(L.url() === phoneUrl && !!(await L.$('.opt')), 'the phone’s Back button closes the lab values and stays on the question');
  await L.click('#labBtn'); await L.click('#labBtn');
  await L.waitForSelector('#lab', { state: 'hidden' });
  await answer(S[0], 'B', true); await answer(S[1], 'A', false);
  assert((await P.$$('.opt .bar')).length === 0, 'results stay hidden while voting is open');
  await answer(S[2], 'B', true);
  await P.waitForSelector('text=Voting closed', { timeout: 10000 });
  assert(true, 'voting closes automatically when everyone has answered');
  await P.click('[data-act="revote"]');
  for (const s of S) await s.waitForSelector('.banner.r2');
  assert((await S[1].textContent('.banner.r2')).includes('Your first answer: A'), 'round 2 shows each phone its first answer');
  await answer(S[0], 'B', true); await answer(S[1], 'A', false); await answer(S[2], 'B', true);
  await P.waitForSelector('text=Voting closed');
  assert((await P.$$('.opt .ghost')).length === 5, 'round 2 results show round 1 for comparison');
  await P.click('[data-act="reveal"]'); await P.waitForSelector('.explain');
  assert(/67%\s*correct \(2 of 3\)/.test(await P.textContent('#status')), 'reveal shows 67% correct (2 of 3)');
  await S[1].waitForSelector('.banner.bad'); await S[0].waitForSelector('.banner.good');
  assert((await S[1].$$('.why li')).length === 4, 'phone shows the four “why not” lines');
  await P.screenshot({ path: `${OUT}/02-reveal.png` });
  await P.click('[data-act="next"]');
  await S[0].waitForSelector('text=Case 2 of 25');
  await answer(S[0], 'D', true);
  await S[0].reload(); await S[0].waitForSelector('.dock .msg >> text=Answer sent: D', { timeout: 25000 });
  assert(true, 'a phone that reloads keeps its answer');

  log('Presenter reload and resume');
  await P.reload();
  await P.waitForSelector('#resumeBtn');
  assert((await P.textContent('.card')).includes('Sample quiz'), 'resume prompt names the quiz');
  await P.click('#resumeBtn');
  await P.waitForSelector('.net.ok', { timeout: 30000 });
  await S[1].waitForSelector('#dot.ok', { timeout: 40000 });
  await P.waitForFunction(() => /1\s*of\s*3 answered/.test(document.querySelector('#status').textContent), null, { timeout: 20000 });
  assert(true, 'session resumes mid-question; phones reconnect; answers kept');
  await P.keyboard.press('Enter'); await P.waitForSelector('text=Voting closed');
  await P.click('[data-act="end"]'); await P.click('[data-act="end"]');
  await P.waitForSelector('.avg');
  await S[0].waitForSelector('.score');
  assert((await S[0].textContent('.score')).trim() === '2 / 2', 'each phone gets its private score');
  const [dl] = await Promise.all([P.waitForEvent('download'), P.click('[data-act="csv"]')]);
  const csvPath = path.join(OUT, 'results.csv'); await dl.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8').split('\n');
  assert(csv[0].includes('Sample quiz') && csv[1].startsWith('Case,Correct') && csv.length === 4, 'CSV export: title, header, one row per question');

  log('Pictures, 6 options, missing explanation');
  await P.click('[data-act="change"]'); await P.click('[data-act="change"]');
  await P.waitForSelector('#recent .rrow');
  assert((await P.textContent('#recent')).includes('Sample quiz'), 'recent list remembers the loaded quiz');
  await P.setInputFiles('#file', path.join(FIX, 'pictures.quiz.json'));
  url = await lobbyUrl(P);
  assert((await P.textContent('#packwarn')).includes('Case 3 has no explanation'), 'lobby warns about a missing explanation');
  await P.click('#contentsBtn');
  await P.waitForSelector('#casesover .clist li');
  assert((await P.$$('#casesover .clist li')).length === 3 && (await P.textContent('#casesover')).includes('Placeholder concept one') &&
    !!(await P.$('#casesWarn')) && !(await P.$('[data-usecase]')), 'the lobby’s Contents button shows the quiz’s cases, warns that one screen may be the projector, and has no “Use this set”');
  await P.keyboard.press('Enter');
  await P.waitForSelector('#casesover', { state: 'detached' });
  await P.waitForTimeout(300);
  assert(!!(await P.$('#startBtn')) && !(await P.$('#status')), 'Enter in the list closes it and does not start the quiz behind it');
  await P.click('#contentsBtn'); await P.waitForSelector('#casesover');
  await P.keyboard.press('Escape');
  await P.waitForSelector('#casesover', { state: 'detached' });
  const T = [];
  for (let i = 0; i < 2; i++) T.push(await phone(browser, url, 'T' + i));
  for (const s of T) await s.waitForSelector('text=You’re in', { timeout: 25000 });
  await P.waitForFunction(() => document.querySelector('#joined b').textContent === '2', null, { timeout: 15000 });
  await P.click('#startBtn');
  await P.waitForSelector('#left figure.qimg img');
  for (const s of T) await s.waitForFunction(() => { const i = document.querySelector('.stem + figure.qimg img'); return i && i.complete && i.naturalWidth > 1000; }, null, { timeout: 20000 });
  assert(true, 'a ~300 KB picture reaches the phones intact');
  const late = await phone(browser, url, 'late');
  await late.waitForFunction(() => { const i = document.querySelector('figure.qimg img'); return i && i.naturalWidth > 1000; }, null, { timeout: 25000 });
  assert(true, 'a late joiner also receives the picture');
  await P.screenshot({ path: `${OUT}/03-picture.png` });
  await T[0].screenshot({ path: `${OUT}/04-phone-picture.png`, fullPage: true });
  await P.click('#left figure.qimg img'); await P.waitForSelector('.zoomover.open');
  await P.keyboard.press('Escape');
  assert(!(await P.$('.zoomover.open')), 'presenter picture enlarges and closes with Escape');
  await T[0].click('figure.qimg img'); await T[0].waitForSelector('.zoom img');
  await T[0].click('.zoom .x'); assert(!(await T[0].$('.zoom')), 'phone picture opens full screen and closes');
  for (const s of T.concat([late])) await answer(s, 'C', true);
  await P.waitForSelector('text=Voting closed'); await P.keyboard.press('Enter');
  await P.waitForSelector('.explain'); await P.keyboard.press('Enter');
  for (const s of T) await s.waitForSelector('text=Case 2 of 3');
  assert((await T[0].$$('.opt')).length === 6 && (await P.$$('.opt')).length === 6, 'six options on phone and screen');
  for (const s of T.concat([late])) await answer(s, 'F', true);
  await P.waitForSelector('text=Voting closed'); await P.keyboard.press('Enter');
  await P.waitForSelector('.explain figure.qimg img');
  await T[1].waitForFunction(() => { const i = document.querySelector('.explain figure.qimg img'); return i && i.naturalWidth > 500; }, null, { timeout: 15000 });
  assert(/100%\s*correct/.test(await P.textContent('#status')), 'option F scores as correct');
  assert(true, 'explanation picture shown on screen and phones');
  await P.keyboard.press('Enter');
  for (const s of T) await s.waitForSelector('text=Case 3 of 3');
  assert((await T[0].$$('.opt')).length === 4, 'four options');
  for (const s of T.concat([late])) await answer(s, 'B', false);
  await P.waitForSelector('text=Voting closed'); await P.keyboard.press('Enter');
  await T[0].waitForSelector('.banner.good');
  assert(!(await T[0].$('.why')) && !(await P.$('.explain h3')), 'no explanation → no empty “why not” section');
  const CONCEPTS = ['Placeholder concept one', 'Placeholder concept two', 'Placeholder entry one', 'Placeholder subtopic'];
  const leaks = async page => { const t = await page.innerText('body'); return CONCEPTS.filter(c => t.includes(c)); };
  assert(!(await leaks(P)).length && !(await leaks(T[0])).length, 'topics and concepts appear neither on the screen nor on phones during the quiz');
  await P.keyboard.press('Enter');
  await T[0].waitForSelector('.score');
  assert((await T[0].textContent('.score')).trim() === '3 / 3', 'phone score 3 / 3');
  assert(!(await leaks(T[0])).length, '… nor on the phone’s final score screen');
  await P.waitForSelector('.hard .hmeta');
  const metas = await P.$$eval('.hard .hmeta', ms => ms.map(m => m.innerText.replace(/\s+/g, ' ').trim()));
  assert(metas.length === 2 && metas.some(m => m.includes('Hematology and Oncology › Placeholder subtopic › Placeholder entry one') && m.includes('Placeholder concept one')) &&
    metas.some(m => m.includes('Immunology › Placeholder subtopic') && m.includes('Placeholder concept two')), 'results: each question shows its First Aid topic and concept (none for a case without them)');
  await P.screenshot({ path: `${OUT}/08b-results-topics.png` });
  const [dl2] = await Promise.all([P.waitForEvent('download'), P.click('[data-act="csv"]')]);
  const csv2 = fs.readFileSync(await dl2.path(), 'utf8').split('\n');
  assert(csv2[1].endsWith(',Chapter,Subtopic,Entry,Concept') && csv2.some(l => l.endsWith('"Hematology and Oncology","Placeholder subtopic","Placeholder entry one","Placeholder concept one"')),
    'CSV export adds the topic and concept columns at the end');

  log('Recent sets');
  await P.click('[data-act="change"]'); await P.click('[data-act="change"]');
  await P.waitForSelector('#recent .rrow');
  assert((await P.$$('#recent .rrow')).length === 2, 'recent list has both quizzes');
  { const m = await P.evaluate(() => {           // a long list: add 20 copies of a row, measure, remove them
      const r = document.getElementById('recent'), extra = [];
      for (let i = 0; i < 20; i++) { const c = r.querySelector('.rrow').cloneNode(true); c.classList.add('fake'); r.appendChild(c); extra.push(c); }
      const d = document.querySelector('#drop h1').getBoundingClientRect(), main = document.querySelector('.libgrid').getBoundingClientRect();
      const out = { mid: Math.abs((d.top + d.bottom) / 2 - (main.top + main.bottom) / 2), listScrolls: r.scrollHeight > r.clientHeight, pageScrolls: document.scrollingElement.scrollHeight > innerHeight + 1, gridScrolls: document.querySelector('.libgrid').scrollHeight > document.querySelector('.libgrid').clientHeight + 1 };
      extra.forEach(c => c.remove()); return out; });
    assert(m.listScrolls && !m.pageScrolls && !m.gridScrolls && m.mid < 140, '“Load a set” stays centred when the recent list is long; the list scrolls in its own card'); }
  assert((await P.textContent('#recent .rrow:has-text("pictures") .rd')).includes('Placeholder quiz for testing'), 'the recent list shows a quiz’s description');
  await P.click('#recent .rrow:has-text("pictures") [data-cases]');
  await P.waitForSelector('#casesover .clist li');
  const items = await P.$$eval('#casesover .clist li', ls => ls.map(l => l.innerText.replace(/\s+/g, ' ').trim()));
  assert(items.length === 3 && items[0].includes('Hematology and Oncology › Placeholder subtopic › Placeholder entry one') && items[0].includes('Placeholder concept one'),
    '“Contents” lists each case with its First Aid topic path and concept');
  assert(items[1].includes('Immunology › Placeholder subtopic') && items[1].includes('Placeholder concept two'), '… a topic written as “A › B” works too');
  assert(items[2].includes('Test case three'), '… and a case without them shows its first words');
  await P.screenshot({ path: `${OUT}/09-cases.png` });
  await P.keyboard.press('Escape');
  await P.waitForSelector('#casesover', { state: 'detached' });
  await P.click('#recent .rrow:has-text("Sample quiz") [data-cases]');
  await P.waitForSelector('#casesover');
  assert((await P.textContent('#casesover')).includes('no topics or concepts yet') && (await P.$$('#casesover .clist li')).length === 25, 'a quiz without them says so and lists all its cases');
  await P.click('#casesover .cfoot [data-close]');
  await P.waitForSelector('#casesover', { state: 'detached' });
  await P.click('#recent .rrow:has-text("Sample quiz") [data-use]');
  await P.waitForSelector('#packinfo');
  assert((await P.textContent('#packinfo')).includes('25 cases'), '“Use” reopens a quiz without the file');

  log('Timer');
  await P.selectOption('#t1', '30');
  await P.click('#startBtn');
  await P.waitForSelector('#timer');
  await P.waitForSelector('text=Voting closed', { timeout: 40000 });
  assert(true, 'the timer closes voting at 0:00');

  assert(errors === 0, 'no script errors on the presenter or any phone');
  await browser.close();
  stopAll();
  log('ALL PASSED');
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
