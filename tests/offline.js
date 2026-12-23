// Self-study without internet: the saved page, opened sets, updates, and installing it as an app.
//
//   npm test        (or: node tests/offline.js; screenshots go to tests/output/)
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

const SITE = path.join(OUT, 'site');                    // a copy of the site, so that this test can publish a "new version"
let server = null;
function serve() { server = spawn('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', SITE], { stdio: 'ignore' }); children.push(server); return waitUp(BASE + '/study/'); }
async function unplug() { server.kill(); for (let i = 0; i < 50 && await up(BASE + '/study/'); i++) await new Promise(r => setTimeout(r, 100)); }

(async () => {
  fs.rmSync(SITE, { recursive: true, force: true });
  for (const f of ['study', 'sets', 'join', 'index.html']) fs.cpSync(path.join(ROOT, f), path.join(SITE, f), { recursive: true });
  await serve();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const S = await ctx.newPage();
  S.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });

  log('With internet');
  await S.goto(`${BASE}/study/`);
  await S.waitForSelector('#offline h2', { timeout: 15000 });
  assert((await S.textContent('#offline')).includes('also work without internet'), 'the page says so once it is ready to work without internet');
  await S.setInputFiles('#file', path.join(FIX, 'pictures.quiz.json')); await S.waitForSelector('#goBtn');
  const cdp = await ctx.newCDPSession(S);
  const man = await cdp.send('Page.getAppManifest'), bad = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map(e => e.errorId).filter(e => e !== 'in-incognito');
  assert(man.errors.length === 0 && bad.length === 0, 'the browser accepts it as an app that can be installed' + (bad.length ? ': ' + bad : ''));
  await S.goto(`${BASE}/study/`); await S.waitForSelector('#offline h2');
  await S.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__asked = true; }; window.dispatchEvent(e); });
  await S.click('#installBtn');
  assert(await S.evaluate(() => window.__asked) && !(await S.$('#installBtn')), '“Install on this device” opens the browser’s install question');

  log('Only self-study');
  for (const p of ['/', '/join/']) {
    const o = await ctx.newPage(); await o.goto(BASE + p); await o.waitForTimeout(300);
    assert(await o.evaluate(() => !navigator.serviceWorker.controller), `${p === '/' ? 'the player' : 'the phone page'} always comes fresh from the site`);
    await o.close();
  }

  log('Without internet');
  await unplug();
  await S.goto(`${BASE}/study/`); await S.waitForSelector('#mine .setrow', { timeout: 15000 });
  assert(true, 'the page opens and lists the sets opened before');
  await S.screenshot({ path: `${OUT}/56-study-offline.png`, fullPage: true });
  await S.click('#mine .setrow'); await S.click('#goBtn'); await S.waitForSelector('#opts .opt');
  assert(await S.$eval('.stem ~ figure img', i => i.complete && i.naturalWidth > 0), 'a case opens, with its picture');
  await S.click('#opts [data-pick="C"]'); await S.click('#submitBtn'); await S.waitForSelector('#verdict.good');
  await S.reload(); await S.waitForSelector('#mine .setrow');
  assert((await S.textContent('#mine')).includes('In progress: case 1 of 3'), 'answers are kept');

  log('A new version of the site');
  const f = path.join(SITE, 'study/index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('<title>', '<title>NEW '));
  await serve(); await S.reload(); await S.waitForSelector('#mine .setrow');
  assert((await S.title()).startsWith('NEW '), 'with internet again, the new version shows at the first load');
  await S.waitForTimeout(500); await unplug(); await S.reload(); await S.waitForSelector('#mine .setrow');
  assert((await S.title()).startsWith('NEW '), '… and is the one kept for later');

  log('iPhone');
  await serve();
  const I = await (await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })).newPage();
  I.on('pageerror', e => { errors++; log('[iphone pageerror]', e.message); });
  await I.goto(`${BASE}/study/`); await I.waitForSelector('#offline h2');
  assert((await I.textContent('#offline')).includes('Add to Home Screen'), 'an iPhone is told how to add it to the Home Screen');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
