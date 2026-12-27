// How the screens look: every main screen of the four pages, on a phone, a laptop and a projector, light and dark,
// in the engines of Chrome and Safari. Each screen is checked by the same rules (see RULES), not against stored pictures:
// fonts differ between computers, so pictures would fail without a real fault.
//
//   npm test -- ui        (or: node tests/ui.js; a picture of every screen goes to tests/output/ui/)
const { chromium, webkit } = require('playwright');
const { spawn } = require('child_process');
const send = require('./lib/answer');
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(__dirname, 'fixtures', 'pictures.quiz.json');      // answers C, F, B
const OUT = path.join(__dirname, 'output', 'ui'); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', RELAY_PORT = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`, PQ = `ph=127.0.0.1&pp=${RELAY_PORT}&ps=0`;
const log = (...a) => console.log(...a);
const children = [];
function start(cmd, args) { children.push(spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' })); }
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }

const PHONE = { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true }, IPHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const LAPTOP = { viewport: { width: 1280, height: 720 } }, PROJECTOR = { viewport: { width: 1920, height: 1080 } };

/* Runs in the page; returns the faults it can see. */
function RULES(touch) {
  const bad = [], seen = new Set();
  const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '')) + ' “' + (e.getAttribute('aria-label') || e.innerText || e.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '”';
  const add = (rule, e, more) => { const t = `${rule}: ${name(e)}${more ? ' ' + more : ''}`; if (!seen.has(t)) { seen.add(t); bad.push(t); } };
  const shown = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.vh'); };
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const f = c.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const fixed = e => { for (; e && e !== document.body; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return e; return null; };

  // 1. nothing is wider than the screen
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push(`the page is ${document.documentElement.scrollWidth - innerWidth} px wider than the screen`);
  // 2. what can be pressed: inside the screen, readable to its end, named, big enough for a finger, not on top of another one
  const press = [...document.querySelectorAll('button, a[href], input, select, textarea, label:has(input.vh)')].filter(shown);
  const clip = e => {                                 // the part that is not scrolled out of view in a scrolling box
    const r = e.getBoundingClientRect(), c = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowY !== 'visible') { const q = a.getBoundingClientRect(); c.top = Math.max(c.top, q.top); c.bottom = Math.min(c.bottom, q.bottom); }
    return c;
  };
  const box = press.map(clip), layer = press.map(fixed);
  press.forEach((e, i) => {
    const b = box[i], s = getComputedStyle(e);
    if (b.left < -1 || b.right > innerWidth + 1) add('outside the screen', e);
    if (e.matches('button, a') && s.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 2 && s.display !== 'inline' && ![...e.children].some(c => getComputedStyle(c).position === 'absolute')) add('text does not fit', e);
    if (!(e.innerText || e.getAttribute('aria-label') || e.title || e.placeholder || (e.labels && e.labels.length) || e.getAttribute('aria-labelledby') || '').toString().trim()) add('no name for screen readers', e);
    if (touch && !e.matches('input[type=radio], input[type=checkbox]') && s.display !== 'inline' && (b.height < 24 || b.width < 24)) add('too small for a finger', e, `(${Math.round(b.width)}×${Math.round(b.height)})`);
    for (let j = i + 1; j < press.length; j++) {
      const c = box[j]; if (layer[i] !== layer[j] || e.contains(press[j]) || press[j].contains(e)) continue;
      if (Math.min(b.right, c.right) - Math.max(b.left, c.left) > 2 && Math.min(b.bottom, c.bottom) - Math.max(b.top, c.top) > 2) add('on top of another one', e, 'and ' + name(press[j]));
    }
  });
  // 3. text can be read against its background (WCAG AA: 4.5, large text 3); switched-off buttons are exempt
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const done = new Set();
  while (w.nextNode()) {
    const e = w.currentNode.parentElement; if (!w.currentNode.data.trim() || done.has(e)) continue; done.add(e);
    if (/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) || !shown(e) || e.closest(':disabled, svg, [aria-disabled=true]')) continue;
    const chain = []; let op = 1, pic = false;
    for (let a = e; a; a = a.parentElement) { const s = getComputedStyle(a); if (s.backgroundImage !== 'none') pic = true; op *= +s.opacity; chain.push(rgba(s.backgroundColor)); if (chain[chain.length - 1][3] === 1) break; }
    if (pic) continue;
    let bg = [255, 255, 255, 1]; chain.reverse().forEach(c => { bg = over(c, bg); });
    const s = getComputedStyle(e), fg = rgba(s.color), px = parseFloat(s.fontSize), big = px >= 24 || (px >= 18.66 && +s.fontWeight >= 700); fg[3] *= op;
    const l = [lum(over(fg, bg)), lum(bg)].sort((a, b) => b - a), k = (l[0] + .05) / (l[1] + .05);
    if (k < (big ? 3 : 4.5) - .05) add('hard to read', e, `(contrast ${k.toFixed(1)})`);
  }
  // 4. pictures are loaded and described; no leftovers of the program on the screen
  document.querySelectorAll('img').forEach(i => { if (shown(i) && (!i.complete || !i.naturalWidth)) add('picture not loaded', i); if (shown(i) && !i.hasAttribute('alt')) add('picture without a description', i); });
  const left = /\b(undefined|NaN|null)\b|\[object |\/\*__/.exec(document.body.innerText); if (left) bad.push(`“${left[0]}” is on the screen`);
  return bad;
}

let screens = 0; const faults = [];
async function look(p, title) {
  screens++;
  await p.waitForFunction(() => [...document.images].every(i => i.complete)); await p.waitForTimeout(150);
  const touch = await p.evaluate(() => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  const bad = await p.evaluate(RULES, touch);
  await p.screenshot({ path: path.join(OUT, title.replace(/[^\w]+/g, '-') + '.png') });
  log(bad.length ? `  ✗ ${title}` : `  ✓ ${title}`); bad.forEach(b => { faults.push(`${title}: ${b}`); log('      ' + b); });
}
function watch(p, title) { p.on('pageerror', e => { faults.push(`${title}: script error: ${e.message}`); }); return p; }

/* ---------- self-study: both engines ---------- */
async function study(engine, name) {
  const b = await engine.launch();
  for (const [size, view] of [['phone', PHONE], ['iPhone dark', { ...IPHONE, colorScheme: 'dark' }], ['laptop', LAPTOP], ['projector', PROJECTOR]]) {
    const c = await b.newContext({ ...view, serviceWorkers: 'block' }), t = s => `self-study, ${s} · ${size}, ${name}`;
    await c.route('**/sets/index.json', r => r.fulfill({ contentType: 'application/json', body: '{"sets":[]}' }));
    const S = watch(await c.newPage(), t('page'));
    const go = async (mode, nbme) => { await S.waitForSelector('#goBtn'); await S.check(`input[name="mode"][value="${mode}"]`); await S.setChecked('#nbme', nbme); await S.click('#goBtn'); await S.waitForSelector('#opts'); };
    await S.goto(`${BASE}/study/?gh=none/none`); await S.waitForSelector('#mine p'); await look(S, t('start'));
    await S.setInputFiles('#file', FILE); await S.waitForSelector('#goBtn'); await look(S, t('a set'));
    await go('practice', false); await look(S, t('case'));
    await S.click('#opts [data-pick="A"]'); await S.click('#flagBtn'); await S.click('#skipBtn'); await S.waitForSelector('#unsaved'); await look(S, t('answer not saved'));
    await S.click('#submitBtn'); await S.waitForSelector('#verdict'); await S.waitForTimeout(500); await look(S, t('explanation'));
    await S.click('#labBtn'); await S.waitForSelector('#labQ'); await look(S, t('lab values')); await S.click('#labBtn'); await S.waitForSelector('#labQ', { state: 'hidden' });
    await S.click('#allBtn'); await S.waitForSelector('.cells'); await S.click('#finBtn'); await S.waitForSelector('#finWarn'); await look(S, t('all cases'));
    await S.click('#finBtn'); await S.waitForSelector('#score'); await look(S, t('results'));
    await S.click('#againBtn'); await go('exam', false); await look(S, t('exam'));
    await S.click('#homeBtn'); await S.waitForSelector('#mine .setrow'); await look(S, t('list of sets')); await S.click('#mine .setrow'); await S.waitForSelector('#restartBtn');
    // NBME style: practice, then exam
    await S.check('input[name="mode"][value="practice"]'); await S.check('#nbme'); await S.click('#restartBtn'); await S.click('#restartBtn'); await S.waitForSelector('#nbTime');
    await S.click('[data-cross="B"]'); await S.click('#opts [data-pick="A"]'); await look(S, t('NBME case'));
    await S.click('#nbGo'); await S.waitForSelector('#verdict'); await S.waitForTimeout(500); await look(S, t('NBME explanation'));
    for (const [id, s] of [['nbNotes', 'NBME notes'], ['nbCalc', 'NBME calculator'], ['nbSet', 'NBME settings']]) { await S.click('#' + id); await S.waitForSelector('#nbPanel .nbpanel'); await look(S, t(s)); await S.click('#nbPanel [data-do="nbclose"]'); }
    await S.click('#nbLab'); await S.waitForSelector('#labQ'); await look(S, t('NBME lab values')); await S.click('#nbLab'); await S.waitForSelector('#labQ', { state: 'hidden' });
    if (view.isMobile) { await S.click('#nbInfo'); await S.waitForSelector('#rail.open'); await look(S, t('NBME list')); await S.click('#rail button >> nth=0'); }
    await S.click('#nbEnd'); await S.waitForSelector('#endBox'); await look(S, t('NBME end block'));
    await S.click('#finBtn'); await S.waitForSelector('#score');
    await c.close();
  }
  await b.close();
}

/* ---------- the editor: both engines ---------- */
async function editor(engine, name) {
  const b = await engine.launch(), c = await b.newContext(LAPTOP); await c.addInitScript(() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; });
  const E = watch(await c.newPage(), `editor, ${name}`), t = s => `editor, ${s} · laptop, ${name}`;
  await E.goto(`${BASE}/editor.html`); await E.waitForSelector('#newBtn'); await look(E, t('start'));
  await E.click('#newBtn'); await E.waitForSelector('#stemIn'); await look(E, t('empty case'));
  await E.goto(`${BASE}/editor.html`); await E.setInputFiles('input[type=file]', FILE); await E.waitForSelector('#stemIn'); await look(E, t('a set'));
  await b.close();
}

/* ---------- the player on a tablet: both engines ---------- */
async function tablet(engine, name, size, view) {
  const b = await engine.launch(), t = s => `player, ${s} · ${size}, ${name}`, P = watch(await (await b.newContext({ ...view, isMobile: true, hasTouch: true })).newPage(), t('page'));
  await P.goto(`${BASE}/?${PQ}`); await P.waitForSelector('#file', { state: 'attached' }); await look(P, t('start'));
  await P.setInputFiles('#file', FILE); await P.waitForSelector('.net.ok', { timeout: 20000 }); await look(P, t('lobby'));
  await P.tap('#remoteBtn'); await P.waitForSelector('#remQr'); await look(P, t('remote')); await P.tap('[data-close]'); await P.tap('#settingsBtn'); await P.waitForSelector('#setover'); await look(P, t('settings')); await P.tap('#setover [data-close]');
  await P.tap('#startBtn'); await P.waitForSelector('.opt'); await look(P, t('voting')); await P.tap('img[data-zoom]'); await P.waitForSelector('.zoomover.open'); await P.tap('.zoomover');
  await P.tap('.chip[data-act="qr"]'); await P.waitForSelector('.qrover.open'); await look(P, t('QR code')); await P.tap('.qrover'); await P.tap('[data-act="close"]'); await P.waitForSelector('[data-act="reveal"]'); await look(P, t('voting closed'));
  await P.tap('[data-act="reveal"]'); await P.waitForSelector('.explain'); await look(P, t('explanation')); await P.tap('[data-act="end"]'); await P.tap('[data-act="end"]'); await P.waitForSelector('.avg'); await look(P, t('results')); await b.close();
}

/* ---------- the teacher's phone as a remote (Chrome's engine) ---------- */
async function remote(browser) {
  const t = s => `remote, ${s}`, P = watch(await (await browser.newContext(LAPTOP)).newPage(), t('laptop'));
  await P.goto(`${BASE}/?${PQ}`); await P.setInputFiles('#file', FILE); await P.waitForSelector('.net.ok', { timeout: 20000 });
  const N = watch(await (await browser.newContext(PHONE)).newPage(), t('page')); await N.goto(`${BASE}/remote/`); await N.waitForSelector('h1'); await look(N, t('without a code'));
  for (const [size, view] of [['phone', PHONE], ['iPhone dark', { ...IPHONE, colorScheme: 'dark' }]]) {
    const first = size === 'phone'; await P.click('#remoteBtn'); if (!first) await P.click('[data-rem="other"]'); await P.waitForSelector('#remQr'); if (first) await look(P, t('private code · laptop'));
    const R = watch(await (await browser.newContext(view)).newPage(), t('page')); await R.goto(await P.getAttribute('#remQr', 'data-url')); await R.waitForSelector('#no', { timeout: 20000 }); await look(R, t('number · ' + size));
    await P.waitForSelector('#remYes'); if (first) await look(P, t('allow · laptop')); await P.click('#remYes'); await P.waitForSelector('#remOff'); if (first) await look(P, t('allowed · laptop')); await P.keyboard.press('Escape');
    const step = async (label, title) => { await R.waitForFunction(l => { const b = document.getElementById('goBtn'); return b && !b.disabled && b.textContent.startsWith(l); }, label); await look(R, t(title + ' · ' + size)); };
    if (first) { await step('Start quiz', 'lobby'); await R.click('#goBtn'); }
    await step(first ? 'Close voting' : 'Next case', first ? 'voting' : 'answer on screen'); await R.click('#showBtn'); await R.click('#longBtn'); await R.click('#wholeBtn'); await look(R, t('answer shown · ' + size));
    await R.click('#moreBtn'); await R.click('[data-menu="end"]'); await look(R, t('more buttons · ' + size)); await R.click('.sheet [data-do="close"]');
    if (first) { await R.click('#goBtn'); await step('Reveal', 'voting closed'); await R.click('#goBtn'); await step('Next case', 'after the reveal'); }
    else { await R.click('#moreBtn'); await R.click('[data-menu="end"]'); await R.click('[data-menu="end"]'); await R.waitForSelector('text=Quiz finished'); await look(R, t('finished · ' + size)); }
  }
}

/* ---------- the start page with many sets and past results, in windows of all sizes: both engines ---------- */
async function startPage(engine, name) {
  const b = await engine.launch(), P = watch(await (await b.newContext()).newPage(), `player, many sets · ${name}`);
  await P.goto(`${BASE}/?${PQ}`); await P.waitForSelector('#recent .hint');
  await P.evaluate(async () => {
    const put = (db, store, list) => new Promise((ok, no) => { const r = indexedDB.open(db); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction(store, 'readwrite'); list.forEach(x => t.objectStore(store).put(x)); t.oncomplete = () => { r.result.close(); ok(); }; t.onerror = no; }; });
    const n = [0, 1, 2, 3, 4, 5, 6, 7], title = i => `Test set ${i + 1} with quite a long name, in two or three lines`;
    await put('livequiz', 'packs', n.map(i => ({ key: 'k' + i, title: title(i), n: 15, loadedAt: 1e12 + i, pack: { description: i % 2 ? '' : 'A placeholder description of this set that is too long for one line of the list.', questions: [] } })));
    await put('livequiz-results', 'results', n.map(i => ({ key: 'r' + i, title: title(i), at: 1e12 + i, avg: 70, mode: 'exam', students: 12, cases: 15, ended: true, rows: [], csv: '' })));
  });
  await P.reload(); await P.waitForSelector('#recent .rrow'); await P.waitForSelector('#past .rrow');
  for (const [width, height] of [[1280, 720], [960, 640], [800, 600], [735, 780], [640, 720], [420, 700], [735, 420], [1280, 420]]) {
    await P.setViewportSize({ width, height }); const t = `player, many sets · window ${width}×${height}, ${name}`; await look(P, t);
    const bad = await P.evaluate(() => {                                      // the parts of the page stand one under the other, inside their card
      const out = [], R = e => e.getBoundingClientRect(), side = document.querySelector('.libside');
      const flow = (box, list) => list.forEach((e, i) => { if (i && R(e).top < R(list[i - 1]).bottom - 1) out.push(`“${e.innerText.slice(0, 30)}” is on top of what is before it`); if (R(e).bottom > R(box).bottom + 1) out.push(`“${e.innerText.slice(0, 30)}” comes out of its card`); });
      flow(side, [...side.children]); flow(document.getElementById('drop'), [...document.getElementById('drop').children].filter(e => e.innerText.trim()));
      for (const l of [document.getElementById('recent'), document.getElementById('past')]) if (getComputedStyle(l).overflowY === 'visible') flow(l, [...l.children]); else if (l.clientHeight < 60) out.push(`only ${l.clientHeight} px are left for the list #${l.id}`);
      if (R(document.querySelector('.filebtn')).bottom > innerHeight) out.push('“Choose quiz file…” is below the end of the window');
      return out;
    });
    bad.forEach(x => { faults.push(`${t}: ${x}`); log('      ' + x); });
    await P.locator('#past .rrow').last().scrollIntoViewIfNeeded(); await P.locator('#past [data-past]').last().click(); await P.waitForSelector('#pastover'); await P.keyboard.press('Escape');      // the end of the page can be reached
  }
  await b.close();
}

/* ---------- the live quiz: a laptop with phones (Chrome's engine) ---------- */
async function live(browser, size, view) {
  const t = s => `player, ${s} · ${size}`, ph = s => `student, ${s} · with ${size}`;
  const P = watch(await (await browser.newContext(view)).newPage(), t('page'));
  await P.goto(`${BASE}/?${PQ}`); await P.waitForSelector('#file', { state: 'attached' }); await look(P, t('start'));
  await P.setInputFiles('#file', FILE); await P.waitForSelector('.net.ok', { timeout: 20000 }); await P.waitForSelector('#copyBtn'); const url = (await P.getAttribute('#copyBtn', 'data-url')).trim();
  const S = await Promise.all([PHONE, { ...IPHONE, colorScheme: 'dark' }].map(async (v, i) => { const s = watch(await (await browser.newContext(v)).newPage(), ph('page')); if (!i) { await s.goto(`${BASE}/join/?${PQ}`); await s.waitForTimeout(300); await look(s, ph('without a link')); } await s.goto(url); return s; }));
  const both = async s => { await look(S[0], ph(s) + ', phone'); await look(S[1], ph(s) + ', iPhone dark'); };
  for (const s of S) await s.waitForSelector('text=You’re in', { timeout: 25000 });
  await P.waitForFunction(() => document.querySelector('#joined b').textContent === '2', null, { timeout: 15000 }); await look(P, t('lobby')); await both('waiting');
  await P.click('#settingsBtn'); await P.waitForSelector('#setover #su'); await look(P, t('settings')); await P.keyboard.press('Escape'); await P.waitForSelector('#setover', { state: 'detached' });
  await P.click('#startBtn'); for (const s of S) await s.waitForSelector('.opt'); await P.waitForSelector('#left figure.qimg img'); await look(P, t('voting')); await both('case');
  for (const [i, l] of ['C', 'A'].entries()) { await S[i].click(`.opt[data-l="${l}"]`); if (!i) await look(S[0], ph('choice')); await send(S[i]); }
  await P.waitForSelector('text=Voting closed', { timeout: 10000 }); await look(P, t('voting closed')); await both('answered');
  await P.click('[data-act="reveal"]'); await P.waitForSelector('.explain'); await S[0].waitForSelector('.banner.good'); await S[1].waitForSelector('.banner.bad'); await look(P, t('explanation')); await both('explanation');
  await P.click('[data-act="end"]'); await P.click('[data-act="end"]'); await P.waitForSelector('.avg'); for (const s of S) await s.waitForSelector('.score'); await look(P, t('results')); await both('score');
  if (size === 'laptop') await remote(browser);
}

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', RELAY_PORT, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${RELAY_PORT}/`); await waitUp(BASE + '/join/');
  await Promise.all([startPage(chromium, 'Chrome'), startPage(webkit, 'Safari')]);
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  await Promise.all([study(chromium, 'Chrome'), study(webkit, 'Safari'), editor(chromium, 'Chrome').then(() => editor(webkit, 'Safari')), live(browser, 'laptop', LAPTOP).then(() => live(browser, 'projector', PROJECTOR))]);
  await Promise.all([tablet(webkit, 'Safari', 'iPad', { viewport: { width: 1180, height: 820 } }), tablet(webkit, 'Safari', 'iPad mini upright', { viewport: { width: 744, height: 1133 } }), tablet(chromium, 'Chrome', 'Android tablet upright', { viewport: { width: 800, height: 1280 } })]);
  if (faults.length) throw new Error(`${faults.length} faults on ${screens} screens:\n` + faults.join('\n'));
  log(`ALL PASSED: ${screens} screens`);
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e.message); stopAll(); process.exit(1); });
