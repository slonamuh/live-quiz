// "Why not" pictures (whyImages / whyCaptions): self-study, the editor, and a class session with a phone.
//
//   npm test        (or: node tests/whypics.js; screenshots go to tests/output/)
//
// Starts its own PeerJS relay (127.0.0.1:9000) and a static web server (127.0.0.1:8080) serving this repository.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', RELAY_PORT = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`;
const PQ = `ph=127.0.0.1&pp=${RELAY_PORT}&ps=0`;
const FILE = path.join(FIX, 'why-pictures.quiz.json');
const PACK = JSON.parse(fs.readFileSync(FILE, 'utf-8'));          // case 1: answer C, pictures for A (with caption) and D
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }

const children = [];
function start(cmd, args) { const p = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' }); children.push(p); return p; }
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }
const whyPics = (pg, sel) => pg.$$eval(sel, lis => lis.map(li => {
  const img = li.querySelector('figure.qimg img'), cap = li.querySelector('figure.qimg figcaption');
  return { l: li.querySelector('b').textContent, img: !!img && img.naturalWidth > 100, cap: cap ? cap.textContent : '' };
}));

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', RELAY_PORT, '--host', '127.0.0.1', '--path', '/']);
  start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${RELAY_PORT}/`); await waitUp(BASE + '/join/');
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });

  log('Self-study');
  const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await sctx.route('**/sets/index.json', r => r.fulfill({ contentType: 'application/json', body: '{"sets":[]}' }));
  const S = await sctx.newPage();
  S.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });
  await S.goto(`${BASE}/study/?gh=none/none`);
  await S.setInputFiles('#file', FILE);
  await S.waitForSelector('fieldset.mode'); await S.click('#goBtn');
  await S.waitForSelector('#opts .opt');
  await S.click('#opts [data-pick="A"]'); await S.click('#submitBtn');
  await S.waitForSelector('#verdict.bad');
  await S.waitForFunction(() => [...document.querySelectorAll('.why figure.qimg img')].every(i => i.complete && i.naturalWidth > 0));
  const sp = await whyPics(S, '.why li');
  assert(JSON.stringify(sp.map(x => x.l)) === '["A","B","D","E"]', 'the four “why not” lines are listed');
  assert(sp[0].img && sp[0].cap === 'Red test picture' && !sp[1].img && sp[2].img && sp[2].cap === '' && !sp[3].img,
    'a picture (with its caption) sits under the lines that have one, and only those');
  await S.screenshot({ path: `${OUT}/whypics-study.png`, fullPage: true });
  await S.click('.why li:first-child figure.qimg img');
  await S.waitForSelector('.zoom img');
  assert(true, 'a “why not” picture enlarges when tapped');
  await S.click('.zoom'); await sctx.close();

  log('Editor');
  const ectx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  await ectx.addInitScript(() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; });   // save by download
  const E = await ectx.newPage();
  E.on('pageerror', e => { errors++; log('[editor pageerror]', e.message); });
  await E.goto(`${BASE}/editor.html`);
  await E.setInputFiles('#fileInput', FILE);
  await E.waitForSelector('.item');
  await E.waitForFunction(() => document.querySelectorAll('.wpic img').length === 2 && [...document.querySelectorAll('.wpic img')].every(i => i.naturalWidth > 0));
  assert((await E.$$('.wpic.empty')).length === 2 && (await E.inputValue('[data-wcap="0"]')) === 'Red test picture',
    'each wrong option shows its picture (with caption) or a “+ Picture” button');
  const save = async name => {
    const [dl] = await Promise.all([E.waitForEvent('download'), E.click('#saveBtn')]);
    const f = path.join(OUT, name); await dl.saveAs(f); return JSON.parse(fs.readFileSync(f, 'utf-8'));
  };
  let o = await save('whypics-1.quiz.json');
  assert(JSON.stringify(o.questions[0].whyImages) === JSON.stringify(PACK.questions[0].whyImages) &&
    JSON.stringify(o.questions[0].whyCaptions) === JSON.stringify(PACK.questions[0].whyCaptions) && !o.questions[1].whyImages &&
    JSON.stringify(o.images) === JSON.stringify(PACK.images), 'saving keeps the pictures, the captions and the letters unchanged');
  await E.click('[data-odown="0"]');                                // option A (with the red picture) becomes B
  o = await save('whypics-2.quiz.json');
  assert(o.questions[0].whyImages.B === 'wred' && !o.questions[0].whyImages.A && o.questions[0].whyCaptions.B === 'Red test picture' &&
    o.questions[0].why.B === PACK.questions[0].why.A, 'moving an option takes its picture and caption with it');
  await E.click('[data-odel="3"]');                                 // remove option D (blue picture)
  o = await save('whypics-3.quiz.json');
  assert(!('D' in o.questions[0].whyImages) && !o.images.wblue && !!o.images.wred, 'removing an option removes its picture from the set');
  await E.click('[data-pic-del="w1"]');                             // the red picture, now under B
  o = await save('whypics-4.quiz.json');
  assert(!o.questions[0].whyImages && !o.questions[0].whyCaptions && !o.images, 'Remove takes the picture out of the case and the set');
  await E.context().close();

  log('Class session');
  const P = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  P.on('pageerror', e => { errors++; log('[player pageerror]', e.message); });
  await P.goto(`${BASE}/?${PQ}`);
  await P.evaluate(b => localStorage.setItem('livequiz-settings-v1', JSON.stringify({ studentUrl: b + '/join/', t1: 90 })), BASE);
  await P.goto(`${BASE}/?${PQ}`);
  await P.setInputFiles('#file', FILE);
  await P.waitForSelector('.net.ok', { timeout: 20000 }); await P.waitForSelector('#copyBtn');
  const url = (await P.getAttribute('#copyBtn', 'data-url')).trim();
  const T = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  T.on('pageerror', e => { errors++; log('[phone pageerror]', e.message); });
  await T.goto(url); await T.waitForSelector('text=You’re in', { timeout: 25000 });
  await P.click('#startBtn'); await T.waitForSelector('.opt');
  await T.click('.opt[data-l="D"]'); await T.click('button[data-sure="1"]');
  await P.waitForSelector('text=Voting closed', { timeout: 10000 });
  await P.click('[data-act="reveal"]'); await P.waitForSelector('.explain');
  await P.waitForFunction(() => document.querySelectorAll('.explain ul.why figure.qimg img').length === 2);
  const pp = await whyPics(P, '.explain ul.why li');
  assert(pp.filter(x => x.img).map(x => x.l).join('') === 'AD' && pp[0].cap === 'Red test picture', 'the screen shows the pictures under why not A and D');
  await T.waitForFunction(() => { const im = document.querySelectorAll('.why figure.qimg img'); return im.length === 2 && [...im].every(i => i.naturalWidth > 100); }, null, { timeout: 15000 });
  const tp = await whyPics(T, '.why li');
  assert(tp.filter(x => x.img).map(x => x.l).join('') === 'AD' && tp[0].cap === 'Red test picture', 'the phone receives, checks and shows the same pictures');
  await T.screenshot({ path: `${OUT}/whypics-phone.png`, fullPage: true });
  await P.click('.explain ul.why li:first-child figure.qimg img');
  await P.waitForSelector('.zoomover.open');
  assert(true, 'a “why not” picture enlarges on the screen');

  assert(errors === 0, 'no script errors on any page');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error(e); stopAll(); process.exit(1); });
