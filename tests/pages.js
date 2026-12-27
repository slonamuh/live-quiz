// Every page on every kind of screen, and what the last version left in a student's browser.
//
//   npm test        (or: node tests/pages.js; screenshots go to tests/output/)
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

const SCREENS = { 'a small phone': { width: 360, height: 640 }, 'a small laptop': { width: 1280, height: 720 }, 'a projector': { width: 1920, height: 1080 } };
const PAGES = [['the player', '/'], ['the phone page', '/join/'], ['the editor', '/editor.html'], ['self-study', '/study/']];

PAGES.push(['the remote', '/remote/']);

(async () => {
  children.push(spawn('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT], { cwd: ROOT, stdio: 'ignore' }));
  await waitUp(BASE + '/study/');
  const browser = await chromium.launch();
  const version = 'v' + fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim() + ' · ';

  log('Every page opens');
  for (const [name, url] of PAGES) {
    const outside = new Set();
    for (const [screen, viewport] of Object.entries(SCREENS)) {
      const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' }), p = await ctx.newPage();
      p.on('pageerror', e => { errors++; log(`[${name} pageerror]`, e.message); });
      p.on('request', r => { if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(BASE)) outside.add(r.url()); });
      await p.goto(BASE + url); await p.waitForFunction(() => document.body.innerText.trim().length > 20);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(wide <= 0, `${name} fits ${screen}` + (wide > 0 ? ` (${wide} px too wide)` : ''));
      if (url !== '/join/') assert((await p.evaluate(() => document.body.innerText)).includes(version), `… and shows ${version.slice(0, -3)}`);
      await ctx.close();
    }
    assert(!outside.size, `${name} loads nothing from other sites` + (outside.size ? ': ' + [...outside].join(', ') : ''));
  }

  log('Self-study started in version 24, continued in this one');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const S = await ctx.newPage(); S.on('pageerror', e => { errors++; log('[study pageerror]', e.message); });
  const KEY = 'livequiz-study-progress-v1';
  // version 24 knew these fields only: no order of the cases, no flags
  const old = p => S.evaluate(([k, p]) => { const all = JSON.parse(localStorage.getItem(k)), id = Object.keys(all)[0]; all[id] = { ver: all[id].ver, startedAt: all[id].startedAt, miss: null, ...p }; localStorage.setItem(k, JSON.stringify(all)); }, [KEY, p]);
  const reopen = async () => { await S.goto(BASE + '/study/'); await S.click('#mine .setrow'); };
  await S.goto(BASE + '/study/');
  await S.setInputFiles('#file', path.join(FIX, 'pictures.quiz.json')); await S.click('#goBtn'); await waitHead(S, 'Practice · Case 1');      // answers C, F, B
  await S.click('#opts [data-pick="C"]'); await S.click('#submitBtn'); await S.waitForSelector('#verdict.good');
  const first = await S.evaluate(k => Object.values(JSON.parse(localStorage.getItem(k)))[0].answers, KEY);
  assert(JSON.stringify(first) === '{"0":"C"}', 'answers are still saved the way version 24 saved them');
  await old({ mode: 'practice', i: 1, answers: { 0: 'C' }, done: false }); await reopen();
  await S.click('#goBtn'); await waitHead(S, 'Practice · Case 2');
  assert(true, 'a practice run continues at the case where it stopped');
  await old({ mode: 'exam', i: 2, answers: { 0: 'C', 1: 'A' }, done: false }); await reopen();
  await S.click('#goBtn'); await waitHead(S, 'Exam · Case 3');
  await S.click('#opts [data-pick="B"]'); await S.click('#submitBtn'); await S.waitForSelector('.cells');
  await S.click('#finBtn'); await S.waitForSelector('#finWarn'); await S.click('#finBtn'); await S.waitForSelector('#score');
  assert((await S.textContent('#score')) === '2 / 3', 'an exam continues and counts the earlier answers');

  assert(errors === 0, 'no script errors');
  log('ALL PASSED');
  await browser.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
