// TEMPORARY: finds out why a tap on the picture does nothing in Safari's engine on GitHub's Linux. It always ends as failed, so that its log is shown.
const { webkit } = require('playwright'); const { spawn } = require('child_process'); const path = require('path');
const ROOT = path.join(__dirname, '..'), WEB = process.env.LQ_WEB_PORT || '8080', PEER = process.env.LQ_RELAY_PORT || '9000';
const c = [spawn('node', [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', PEER, '--host', '127.0.0.1', '--path', '/']), spawn('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' })];
(async () => {
  await new Promise(r => setTimeout(r, 3000)); const w = await webkit.launch();
  const ways = {
    'tap at once': P => P.tap('img[data-zoom]'),
    'tap after 1 s': async P => { await P.waitForTimeout(1000); await P.tap('img[data-zoom]'); },
    'tap after a screenshot': async P => { await P.screenshot(); await P.tap('img[data-zoom]'); },
    'tap, picture not draggable': async P => { await P.evaluate(() => { document.querySelector('img[data-zoom]').draggable = false; }); await P.tap('img[data-zoom]'); },
    'tap, no title': async P => { await P.evaluate(() => document.querySelector('img[data-zoom]').removeAttribute('title')); await P.tap('img[data-zoom]'); },
    'tap twice, 1 s apart': async P => { await P.tap('img[data-zoom]'); await P.waitForTimeout(1000); if (!await P.$('.zoomover.open')) await P.tap('img[data-zoom]'); },
    'mouse click': P => P.click('img[data-zoom]')
  };
  for (const [name, act] of Object.entries(ways)) for (let i = 0; i < 2; i++) {
    const x = await w.newContext({ viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true }), P = await x.newPage();
    await P.goto(`http://127.0.0.1:${WEB}/?ph=127.0.0.1&pp=${PEER}&ps=0`); await P.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/pictures.quiz.json')); await P.waitForSelector('.net.ok', { timeout: 30000 });
    await P.tap('#startBtn'); await P.waitForSelector('.opt');
    await P.evaluate(() => { window.ev = []; const t0 = performance.now(), n = q => q.target.tagName + '.' + q.target.className; for (const e of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'dragstart', 'contextmenu', 'click']) document.addEventListener(e, q => ev.push(`${e} ${n(q)} ${Math.round(performance.now() - t0)}`), true); });
    await act(P); const ok = !!await P.waitForSelector('.zoomover.open', { timeout: 3000 }).catch(() => 0);
    console.log(`${ok ? '✓ opened' : '✗ NOT opened'} · ${name} · ${(await P.evaluate(() => ev)).join(' | ')}`); await x.close();
  }
})().catch(e => console.log('FAIL', e.message)).finally(() => { c.forEach(q => q.kill()); process.exit(1); });
