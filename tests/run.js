// Run the regression tests: every suite in tests/, a few side by side, each with its own ports.
//
//   npm test                     all suites
//   npm test -- study exam       only these
//   LQ_JOBS=1 npm test           one after another (for a slow computer)
//
// A new suite is any new file tests/<name>.js; it is picked up without being listed anywhere. It must take its ports from
// LQ_WEB_PORT, LQ_RELAY_PORT (PeerJS) and LQ_WSS_PORT (relay/), and end with exit code 0 only when everything passed. Logs and screenshots: tests/output/.
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');

const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const LIMIT = 5 * 60 * 1000;                             // a suite that hangs is stopped and counts as failed
const all = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && f !== 'run.js').map(f => f.slice(0, -3)).sort();
const asked = process.argv.slice(2);
const unknown = asked.filter(n => !all.includes(n));
if (unknown.length) { console.error(`No such suite: ${unknown.join(', ')}. There are: ${all.join(', ')}`); process.exit(2); }
// the longest ones first, so that the last minute is not one suite running alone
const LONG = ['security', 'connection', 'e2e', 'ui', 'editor'];
const rank = n => (LONG.includes(n) ? LONG.indexOf(n) : LONG.length);
const queue = (asked.length ? [...new Set(asked)] : all).sort((a, b) => rank(a) - rank(b));
const jobs = Math.max(1, Number(process.env.LQ_JOBS) || Math.min(4, Math.floor(os.cpus().length / 2)));

function freePort() { return new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(String(p))); }); }); }
const used = new Set();
async function port() { for (;;) { const p = await freePort(); if (!used.has(p)) { used.add(p); return p; } } }

const running = new Set(), results = [];
async function run(name) {
  const env = { ...process.env, LQ_WEB_PORT: await port(), LQ_RELAY_PORT: await port(), LQ_WSS_PORT: await port() }, t0 = Date.now();
  let log = '', late = false;
  // its own process group: a suite that is stopped takes its servers and browser with it
  const child = spawn(process.execPath, [path.join(__dirname, name + '.js')], { env, detached: true }); running.add(child);
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const timer = setTimeout(() => { late = true; stop(child); }, LIMIT);
  const code = await new Promise(r => { child.on('exit', c => r(c)); child.on('error', e => { log += e; r(1); }); });
  clearTimeout(timer); running.delete(child);
  fs.writeFileSync(path.join(OUT, name + '.log'), log);
  const checks = (log.match(/✓/g) || []).length, ok = code === 0 && checks > 0, s = Math.round((Date.now() - t0) / 1000);
  results.push({ name, ok, checks, s });
  console.log(`${ok ? '✓' : '✗'} ${name.padEnd(11)} ${String(checks).padStart(3)} checks  ${s} s`);
  if (!ok) console.log(`\n--- ${name}${late ? ' (stopped: it took too long)' : ''}, the end of tests/output/${name}.log\n${log.trimEnd().split('\n').slice(-25).join('\n')}\n---\n`);
}
function stop(child) { try { process.kill(-child.pid, 'SIGKILL'); } catch (e) {} }
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { running.forEach(stop); process.exit(130); });

(async () => {
  console.log(`${queue.length} suites, ${jobs} at a time`);
  const t0 = Date.now();
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await run(queue.shift()); }));
  const bad = results.filter(r => !r.ok).map(r => r.name).sort(), checks = results.reduce((n, r) => n + r.checks, 0);
  const line = bad.length ? `FAILED: ${bad.join(', ')} (${results.length - bad.length} of ${results.length} suites passed)` : `ALL PASSED: ${results.length} suites, ${checks} checks`;
  console.log(`\n${line} in ${Math.round((Date.now() - t0) / 1000)} s`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${line}\n\n| Suite | Result | Checks | Time |\n| --- | --- | --- | --- |\n` + results.sort((a, b) => a.name.localeCompare(b.name)).map(r => `| ${r.name} | ${r.ok ? '✅ passed' : '❌ failed'} | ${r.checks} | ${r.s} s |`).join('\n') + '\n');
  process.exit(bad.length ? 1 : 0);
})();
