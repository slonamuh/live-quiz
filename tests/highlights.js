// Highlighted words of a case: they point to the answer, so nobody sees them, and no phone receives them, before it is shown.
//
//   npm test -- highlights        (or: node tests/highlights.js)
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const send = require('./lib/answer');
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.LQ_WEB_PORT || '8080', PEER = process.env.LQ_RELAY_PORT || '9000';      // tests/run.js gives each suite its own
const BASE = `http://127.0.0.1:${WEB}`, PQ = `ph=127.0.0.1&pp=${PEER}&ps=0`, PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const log = (...a) => console.log(...a);
let errors = 0;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); log('  ✓', m); }
const children = [];
function start(cmd, args) { children.push(spawn(cmd, args, { cwd: ROOT, stdio: 'ignore' })); }
function up(url) { return new Promise(r => http.get(url, res => { res.resume(); r(true); }).on('error', () => r(false))); }
async function waitUp(url) { for (let i = 0; i < 50; i++) { if (await up(url)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('server did not start: ' + url); }
function stopAll() { for (const c of children) { try { c.kill(); } catch (e) {} } }

/* placeholder cases; the words to mark: two in the text (one with <, & and quotes), one on a lab line, one that is not in the case */
const WORDS = ['first & "second" <word>', 'far away', 'Value two: 88'];
const CASE = n => ({ stem: `Placeholder case ${n} has a first & "second" <word> in it.\nThe other one is far away, in a new paragraph.\n• Value one: 12\n• Value two: 88 units`, lead: 'Which option is correct?',
  options: ['Alpha', 'Beta', 'Gamma'], answer: 'B', explain: 'Beta is correct in this test.', highlights: [...WORDS, 'not in the case'] });
const PACK = path.join(OUT, 'highlights.quiz.json');
const pack = (extra) => ({ format: 'live-quiz', version: 1, id: 'highlights-test', title: 'Highlights test', questions: [CASE(1), { ...CASE(2), highlights: undefined }], ...extra });
fs.writeFileSync(PACK, JSON.stringify(pack()));

(async () => {
  start(process.execPath, [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', PEER, '--host', '127.0.0.1', '--path', '/']); start('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT]);
  await waitUp(`http://127.0.0.1:${PEER}/`); await waitUp(BASE + '/join/');
  const b = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const page = async (view, tag) => { const p = await (await b.newContext(view)).newPage(); p.on('pageerror', e => { errors++; log(`[${tag} pageerror]`, e.message); }); return p; };
  const marks = (p, sel) => p.$$eval(`${sel} mark.key`, ms => ms.map(m => m.textContent)), same = a => JSON.stringify(a) === JSON.stringify(WORDS);
  /* a student's phone that writes down everything the player sends */
  const student = async P => { const s = await page(PHONE, 'student'); await s.addInitScript(() => { const parse = JSON.parse; window.got = []; JSON.parse = function(t){ window.got.push(String(t)); return parse.apply(this, arguments); }; });
    await s.goto(await P.getAttribute('#copyBtn', 'data-url')); await s.waitForSelector('text=You’re in', { timeout: 20000 }); return s; };
  const got = s => s.evaluate(() => ({ all: window.got.some(t => t.includes('Placeholder case 1')), marks: window.got.some(t => /highlights|not in the case/.test(t)) }));
  const lobby = async exam => { const P = await page({ viewport: { width: 1280, height: 720 } }, 'player'); await P.goto(`${BASE}/?${PQ}`); await P.setInputFiles('#file', PACK); await P.waitForSelector('.net.ok', { timeout: 20000 }); if (exam) await P.check('#modeExam'); return P; };

  const practice = async () => {
    const P = await lobby(false), s = await student(P);
    await P.click('#remoteBtn'); await P.waitForSelector('#remQr'); const R = await page(PHONE, 'remote'); await R.goto(await P.getAttribute('#remQr', 'data-url')); await R.waitForSelector('#no', { timeout: 20000 }); await P.click('#remYes'); await R.waitForSelector('#net.ok'); await P.waitForSelector('#remState'); await P.keyboard.press('Escape');
    await P.click('#startBtn'); await s.waitForSelector('.opt'); await P.waitForSelector('#left .stem');
    assert(!(await marks(P, 'body')).length && !(await marks(s, 'body')).length, 'voting: nothing is marked on the screen or the phone'); assert(!(await P.$('#cluesBtn')) && !(await R.$('#cluesBtn')), '… and there is no Key clues button yet, on the screen or the remote');
    await R.click('#wholeBtn'); assert(!(await marks(R, '#stem')).length, 'the remote does not mark anything until “Show to me”');
    await R.click('#showBtn'); assert(same(await marks(R, '#stem')), '… and then marks the words on the teacher’s phone only');
    await s.click('.opt[data-l="B"]'); await send(s); await P.waitForSelector('text=Voting closed'); await s.waitForSelector('summary');
    let g = await got(s); assert(g.all && !g.marks && !(await marks(P, 'body')).length, 'before the reveal the phone has not received the highlights at all');
    await P.click('[data-act="reveal"]'); await s.waitForSelector('.banner.good'); assert((await got(s)).marks, 'they come with the reveal');
    await s.click('summary'); assert(same(await marks(s, 'details .stem')), 'phone, “Show the case”: the words are marked, also on a lab line; signs like < and & are shown as they are');
    assert(!(await P.$('#left mark.key')), 'the explanation on the screen has no new line'); await P.click('#left [data-act="togglestem"]'); await P.waitForSelector('#left .stem');
    assert(!(await marks(P, '#left')).length && (await P.textContent('#cluesBtn')) === 'Show key clues', 'screen, “Show the case again”: nothing is marked until “Show key clues”');
    await P.click('#cluesBtn'); assert(same(await marks(P, '#left .stem')) && (await P.textContent('#cluesBtn')) === 'Hide key clues', '“Show key clues”: the words are marked on the screen, and the button now says “Hide key clues”');
    await P.click('#cluesBtn'); assert(!(await marks(P, '#left')).length && await P.$('#left .stem'), '“Hide key clues”: the case stays, without the marks');
    await P.click('#left [data-act="togglestem"]'); await P.waitForSelector('#left .explain'); await P.click('#cluesBtn'); assert(same(await marks(P, '#left .stem')), 'pressed over the explanation: the case opens with its clues');
    const says = t => R.waitForFunction(t => { const b = document.getElementById('cluesBtn'); return b && b.textContent === t && !b.disabled; }, t);
    await says('Big screen: hide key clues'); await R.tap('#cluesBtn'); await P.waitForFunction(() => !document.querySelector('#left mark.key')); await says('Big screen: show key clues'); await R.tap('#cluesBtn'); await P.waitForSelector('#left mark.key'); await says('Big screen: hide key clues'); await R.screenshot({ path: `${OUT}/96-clues-remote.png` });
    assert(true, 'the remote has the same button, and both follow each other');
    assert((await P.innerText('#left .stem')).replace(/\s+/g, ' ').includes('has a first & "second" <word> in it. The other one is far away, in a new paragraph.'), '… and the text itself is unchanged');
    await P.screenshot({ path: `${OUT}/90-highlights-screen.png` }); await s.evaluate(() => window.scrollTo(0, 1e5)); await s.screenshot({ path: `${OUT}/91-highlights-phone.png` });
    await P.keyboard.press('Enter'); await s.waitForSelector('text=Case 2 of 2'); assert(true, 'after a click on the button, Enter still goes to the next case'); await s.click('.opt[data-l="B"]'); await send(s); await P.waitForSelector('text=Voting closed'); await P.click('[data-act="reveal"]'); await s.waitForSelector('.banner.good'); await s.click('summary');
    await R.waitForSelector('#extraBtn'); assert(!(await marks(s, 'body')).length && !(await P.$('#cluesBtn')) && !(await R.$('#cluesBtn')), 'a case without clues has no button, on the screen and on the remote');
  };
  const exam = async () => {
    const P = await lobby(true), s = await student(P); await P.click('#startBtn');
    for (const n of [1, 2]) { await s.waitForSelector(`text=Case ${n} of 2`); await s.click('.opt[data-l="A"]'); await send(s); await P.waitForSelector('[data-act="next"]'); if (n === 1) await P.click('[data-act="next"]'); }
    const g = await got(s); assert(g.all && !g.marks, 'exam: nothing about the highlights is sent while it runs');
    await P.click('[data-act="next"]'); await s.waitForSelector('.banner.bad'); await s.click('summary'); assert(same(await marks(s, 'details .stem')), 'exam: marked when the answers are reviewed');
  };
  const windows = async () => {
    const P = await lobby(false); const [A] = await Promise.all([P.waitForEvent('popup'), P.click('[data-act="audience"]')]); A.on('pageerror', e => { errors++; log('[projector pageerror]', e.message); });
    await A.waitForSelector('.audjoin'); await P.click('#startBtn'); await P.waitForSelector('#ccase'); await A.waitForSelector('#left .stem');
    assert(!(await P.$('#cluesBtn')), 'two windows, voting: no button'); const color = () => P.$eval('#ccase mark.key', m => getComputedStyle(m).backgroundColor), clear = c => c === 'rgba(0, 0, 0, 0)';
    const hidden = await P.$('#peekBtn') && !(await P.$('#copts .opt.key')); if (hidden) { assert(clear(await color()), 'two windows: the laptop marks nothing while the answer is hidden there'); await P.click('#peekBtn'); await P.waitForSelector('#copts .opt.key'); }
    assert(clear(await color()) && !(await marks(A, 'body')).length && !(await P.$('#cluesBtn')), 'before the reveal there is no button, and nothing is marked on either screen');
    await P.click('[data-act="close"]'); await P.click('[data-act="reveal"]'); await P.click('#stemBtn'); await A.waitForSelector('#left .stem'); assert(!(await marks(A, 'body')).length, 'the case shown again on the projector: still without marks');
    await P.click('#cluesBtn'); await A.waitForSelector('#left .stem mark.key'); assert(same(await marks(A, '#left .stem')) && !clear(await color()) && !(await A.$('#cluesBtn')), '“Show key clues” on the laptop: marked on the projector and on the laptop; the projector has no button'); await P.screenshot({ path: `${OUT}/97-clues-laptop.png` });
    await P.click('#cluesBtn'); await A.waitForFunction(() => !document.querySelector('mark.key')); assert(true, '“Hide key clues”: gone on the projector');
    await P.click('[data-act="next"]'); await P.click('[data-act="close"]'); await P.click('[data-act="reveal"]'); await P.waitForSelector('#stemBtn'); assert(!(await P.$('#cluesBtn')), 'two windows: no button in a case without clues');
  };
  const study = async () => {
    const U = await page({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' }, 'self-study');
    const go = async (mode, nbme) => { await U.goto(`${BASE}/study/?gh=none/none`); await U.setInputFiles('#file', PACK); await U.waitForSelector('#goBtn'); if (await U.$('#restartBtn')) await U.click('#restartBtn'); await U.check(`input[name="mode"][value="${mode}"]`); await U.setChecked('#nbme', nbme); await U.click('#goBtn'); await U.waitForSelector('#opts'); };
    await go('practice', false); assert(!(await marks(U, 'body')).length, 'self-study: nothing is marked before the answer');
    await U.click('#opts [data-pick="A"]'); await U.click('#submitBtn'); await U.waitForSelector('#verdict'); assert(!(await marks(U, '.stem')).length, 'self-study: after the answer the checkbox is there, not ticked'); assert(await U.$eval('#cluesBox', c => c.getBoundingClientRect().bottom <= document.querySelector('.stem').getBoundingClientRect().top + 1), '… above the case'); await U.click('.cluebox'); assert(same(await marks(U, '.stem')), '… ticked: the words are marked'); await U.click('.cluebox'); assert(!(await marks(U, '.stem')).length, '… and unticked'); await U.click('.cluebox'); await U.screenshot({ path: `${OUT}/92-highlights-study.png` });
    const N = await page({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' }, 'self-study NBME'); await N.goto(`${BASE}/study/?gh=none/none`); await N.setInputFiles('#file', PACK); await N.waitForSelector('#goBtn'); await N.check('input[name="mode"][value="practice"]'); await N.setChecked('#nbme', true); await N.click('#goBtn'); await N.waitForSelector('#nbText');
    const box = await (await N.$('#nbText p')).boundingBox(); await N.mouse.move(box.x + 2, box.y + 10); await N.mouse.down(); await N.mouse.move(box.x + 260, box.y + 10, { steps: 5 }); await N.mouse.up(); const own = await N.$$eval('#nbText mark[data-hl]', m => m.map(x => x.textContent).join('')); assert(own.length > 5 && !(await marks(N, '#nbText')).length, 'NBME style: the student’s own highlight works as before');
    await N.click('#opts [data-pick="B"]'); await N.click('#nbGo'); await N.waitForSelector('#verdict'); assert(!(await marks(N, '#nbText')).length, 'NBME style: nothing is marked until Key clues is ticked');
    { const m = await (await N.$('.nbmark')).boundingBox(), k = await (await N.$('#nbClues .cluebox')).boundingBox(); assert(k.x > m.x + m.width && Math.abs(k.y - m.y) < 4, 'NBME style: Key clues stands to the right of Mark Question'); } await N.click('.cluebox');
    const key = (await marks(N, '#nbText')).join('|'), now = await N.$$eval('#nbText mark[data-hl]', m => m.map(x => x.textContent).join('')); assert(key === WORDS.join('|') && now === own, 'NBME style, Key clues ticked: the words are marked, and the student’s own highlight stays'); await N.screenshot({ path: `${OUT}/93-highlights-nbme.png` });
    await N.click('#nbText mark[data-hl]'); assert(!(await N.$('#nbText mark[data-hl]')) && (await marks(N, '#nbText')).join('|') === WORDS.join('|'), '… it can still be removed, the key words stay'); await N.click('#skipBtn'); await N.waitForSelector('text=Placeholder case 2'); await N.click('#opts [data-pick="B"]'); await N.click('#nbGo'); await N.waitForSelector('#verdict'); assert(!(await N.$('#cluesBox')), 'NBME style: no checkbox in a case without clues');
    const X = await page({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' }, 'self-study exam'); await X.goto(`${BASE}/study/?gh=none/none`); await X.setInputFiles('#file', PACK); await X.waitForSelector('#goBtn'); await X.check('input[name="mode"][value="exam"]'); await X.click('#goBtn'); await X.waitForSelector('#opts');
    await X.click('#opts [data-pick="B"]'); await X.click('#submitBtn'); await X.click('#prevBtn'); await X.waitForSelector('#saved'); assert(!(await marks(X, 'body')).length, 'self-study exam: nothing is marked while it runs, also in an answered case'); assert(!(await X.$('#cluesBox')), '… and there is no checkbox');
    await X.click('#allBtn'); await X.click('#finBtn'); if (await X.$('#finWarn')) await X.click('#finBtn'); await X.click('#reviewBtn'); await X.waitForSelector('#verdict'); await X.click('.cluebox'); assert(same(await marks(X, '.stem')), 'self-study exam: the checkbox is there in the review'); await X.click('[data-do="nextrev"]'); await X.waitForSelector('text=Placeholder case 2'); assert(!(await X.$('#cluesBox')), 'self-study: a case without clues has no checkbox');
  };
  const stale = async () => {
    const p = pack(); p.questions = [{ ...CASE(1), highlights: ['not in the case'] }]; const f = path.join(OUT, 'highlights-stale.quiz.json'); fs.writeFileSync(f, JSON.stringify(p));
    const P = await page({}, 'player'); await P.goto(`${BASE}/?${PQ}`); await P.setInputFiles('#file', f); await P.waitForSelector('.net.ok', { timeout: 20000 }); await P.click('#startBtn'); await P.click('[data-act="close"]'); await P.click('[data-act="reveal"]'); await P.waitForSelector('#left .explain');
    assert(!(await P.$('#cluesBtn')), 'clues that are not in the case text any more: no button either');
  };
  const files = async () => {
    const P = await page({}, 'player'); await P.goto(`${BASE}/?${PQ}`); const bad = pack(); bad.questions[0].highlights = 'far away'; const f = path.join(OUT, 'highlights-bad.quiz.json'); fs.writeFileSync(f, JSON.stringify(bad));
    await P.setInputFiles('#file', f); await P.waitForSelector('#loaderr .warn'); assert((await P.textContent('#loaderr')).includes('highlights must be a list'), 'a file with wrong highlights is refused with a clear message');
    const w = execFileSync('python3', ['-I', '-c', 'import sys,json; sys.path.insert(0, sys.argv[1]); from make_pack import validate; print(json.dumps(validate(json.load(open(sys.argv[2], encoding="utf-8")))[:2]))', path.join(ROOT, 'tools'), PACK]).toString();
    const [e, warn] = JSON.parse(w); assert(!e.length && warn.filter(x => /highlight/.test(x)).length === 1 && warn.some(x => /'not in the case' is not in the stem/.test(x)), 'make_pack.py check names the highlight that is not in the case');
  };
  await Promise.all([practice(), exam(), windows(), study(), stale(), files()]);
  assert(errors === 0, 'no script errors');
  log('ALL PASSED'); await b.close(); stopAll(); process.exit(0);
})().catch(e => { console.error('FAILED', e); stopAll(); process.exit(1); });
