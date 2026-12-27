// The repository itself: the built pages belong to the sources, and no quiz file is in the wrong place.
//
//   npm test        (or: node tests/repo.js)
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const ROOT = path.join(__dirname, '..');
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'livequiz-build-'));

try {
  console.log('Quiz files');
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(f => f && fs.existsSync(path.join(ROOT, f)));
  const okPlace = f => /^(sets|tests\/fixtures)\/[^/]+$/.test(f);
  const lost = files.filter(f => /\.quiz\.json$/i.test(f) && !okPlace(f));
  assert(!lost.length, 'quiz files are only in sets/ and tests/fixtures/' + (lost.length ? '; not allowed: ' + lost.join(', ') : ''));
  // a quiz file under another name
  const hidden = files.filter(f => /\.(json|txt)$/i.test(f) && !okPlace(f) && /"questions"\s*:\s*\[/.test(read(ROOT, f)) && /"answer"\s*:/.test(read(ROOT, f)));
  assert(!hidden.length, 'no quiz file is saved under another name' + (hidden.length ? ': ' + hidden.join(', ') : ''));

  console.log('Built pages');
  // built in a copy, because other suites are reading the real pages at the same time
  for (const d of ['src', 'tools', 'sets', 'VERSION']) fs.cpSync(path.join(ROOT, d), path.join(TMP, d), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(TMP, 'node_modules'), 'dir');
  execFileSync('python3', [path.join(TMP, 'tools', 'build_pages.py')], { stdio: ['ignore', 'ignore', 'inherit'] });
  assert(true, 'the pages build: scripts without syntax errors, no quiz content, sets in sets/ are correct');
  const plain = s => s.replace(/(v\d+ · )\d{4}-\d\d-\d\d/g, '$1date');                 // the build day may differ, the version may not
  for (const f of ['index.html', 'join/index.html', 'editor.html', 'study/index.html', 'study/sw.js', 'study/manifest.webmanifest', 'presenter.html'])
    assert(plain(read(TMP, f)) === plain(read(ROOT, f)), `${f} is built from the current sources (if not: npm run build, then commit)`);
  assert(plain(read(TMP, 'remote/index.html')) === plain(read(ROOT, 'remote/index.html')), 'remote/index.html is built from the current sources, too');
  console.log('ALL PASSED');
} catch (e) { console.error('FAILED', e); process.exitCode = 1; }
fs.rmSync(TMP, { recursive: true, force: true });
