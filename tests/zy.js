// TEMPORARY: finds out why a tap on the picture does nothing in Safari's engine on GitHub's Linux. It always ends as failed, so that its log is shown.
const { webkit } = require('playwright'); const { spawn } = require('child_process'); const path = require('path');
const ROOT = path.join(__dirname, '..'), WEB = process.env.LQ_WEB_PORT || '8080', PEER = process.env.LQ_RELAY_PORT || '9000';
const c = [spawn('node', [path.join(ROOT, 'node_modules/peer/dist/bin/peerjs.js'), '--port', PEER, '--host', '127.0.0.1', '--path', '/']), spawn('python3', ['-m', 'http.server', WEB, '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' })];
(async () => {
  await new Promise(r => setTimeout(r, 3000)); const w = await webkit.launch();
  const im = 'img[data-zoom]', E = (P, f) => P.evaluate(f);
  const ways = {
    'as it is': P => P.tap(im),
    'click handler on the picture': async P => { await E(P, () => { document.querySelector('img[data-zoom]').onclick = () => {}; }); await P.tap(im); },
    'cursor pointer': async P => { await E(P, () => { document.querySelector('img[data-zoom]').style.cursor = 'pointer'; }); await P.tap(im); },
    'role button, tabindex': async P => { await E(P, () => { const i = document.querySelector('img[data-zoom]'); i.setAttribute('role', 'button'); i.tabIndex = 0; }); await P.tap(im); },
    'inside a real button': async P => { await E(P, () => { const i = document.querySelector('img[data-zoom]'), b = document.createElement('button'); i.replaceWith(b); b.append(i); }); await P.tap(im); },
    'touch-action manipulation': async P => { await E(P, () => { document.querySelector('img[data-zoom]').style.touchAction = 'manipulation'; }); await P.tap(im); },
    'plain text': P => P.tap('.lead'),
    'QR open (button), then close by a tap on its background (div)': async P => { await P.tap('.chip[data-act="qr"]'); await P.waitForSelector('.qrover.open'); await P.touchscreen.tap(20, 20); await P.waitForTimeout(600); console.log('   QR closed by the tap: ' + !(await P.$('.qrover.open'))); }
  };
  for (const [name, act] of Object.entries(ways)) for (let i = 0; i < 1; i++) {
    const x = await w.newContext({ viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true }), P = await x.newPage();
    await P.goto(`http://127.0.0.1:${WEB}/?ph=127.0.0.1&pp=${PEER}&ps=0`); await P.setInputFiles('#file', path.join(ROOT, 'tests/fixtures/pictures.quiz.json')); await P.waitForSelector('.net.ok', { timeout: 30000 });
    await P.tap('#startBtn'); await P.waitForSelector('.opt');
    await P.evaluate(() => { window.ev = []; const t0 = performance.now(), n = q => q.target.tagName + '.' + q.target.className; for (const e of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'dragstart', 'contextmenu', 'click']) document.addEventListener(e, q => ev.push(`${e} ${n(q)} ${Math.round(performance.now() - t0)}`), true); });
    await act(P); const ok = !!await P.waitForSelector('.zoomover.open', { timeout: 3000 }).catch(() => 0);
    console.log(`${ok ? '✓ opened' : '✗ NOT opened'} · ${name} · ${(await P.evaluate(() => ev)).join(' | ')}`); await x.close();
  }
})().catch(e => console.log('FAIL', e.message)).finally(() => { c.forEach(q => q.kill()); process.exit(1); });
