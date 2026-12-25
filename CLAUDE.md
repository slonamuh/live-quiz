# Live Quiz: notes for Claude

A classroom quiz app for a medical school. The teacher's laptop runs the **player**, and students answer on their phones after scanning a QR code (PeerJS / WebRTC, no backend). There is also a **quiz editor** for writing sets and a **self-study** page. All are static pages that GitHub Pages serves from `main`: https://slonamuh.github.io/live-quiz/

Before changing how the pages talk to each other, read `docs/developer.md`. The quiz file format is in `docs/pack-format.md`. `README.md` is the teachers' guide.

## This repository is public

- **Never commit a quiz file (`.quiz.json`)** or any case text together with its answers. Quiz files are the master copies and live outside this repository, in the teacher's Google Drive.
- There are two exceptions:
  - `sets/` holds open-practice sets for the self-study page. They are public on purpose, answers included. Add one only when the teacher asks, and say that it will be public.
  - `tests/fixtures/` holds placeholder packs for the tests.
- `.gitignore` ignores `*.quiz.json` everywhere else. Don't work around it.
- The player and the phone page must never contain quiz content. The build refuses to write a page that looks like it does (the leak scan); keep it that way.
- Keep the protocol's protections:
  - signed state messages;
  - the phone's `cleanState` checks;
  - per-phone `stateFor`, so teacher-only fields (description, topic, concept) never reach phones;
  - relay parameters accepted only for 127.0.0.1 or localhost.

  `tests/security.js` replays the known attacks.
- No student names, personal data or credentials in the repository.

## Layout

| Source | Built page (do not edit by hand) | Used by |
| --- | --- | --- |
| `src/player.src.html` | `index.html` | teacher's laptop and its projector window |
| `src/join.src.html` | `join/index.html` | students' phones |
| `src/editor.src.html` | `editor.html` | teacher, writing sets |
| `src/study.src.html` | `study/index.html` | students, self-study |
| `src/study-sw.js` | `study/sw.js` | self-study without internet (never the player or the phone page) |
| `src/check.src.html` | `check/index.html` | teacher and devices, connection check |
| `src/shared/*` | built into several pages | theme, dark theme, pack checker, lab values |

- `tools/build_pages.py` also writes `presenter.html` (a forwarder for the old address), `sets/index.json` and `study/manifest.webmanifest`. The built pages are committed because GitHub Pages serves them; VS Code shows them as read-only.
- `relay/` is the relay on Cloudflare (`relay/README.md`). Only the connection check uses it so far. Deploy it only with the teacher; never commit a Cloudflare token.
- `tools/make_pack.py` checks quiz files and embeds pictures.
- `tests/*.js` are the regression tests, mostly Playwright driving a player and simulated phones (`run.js` runs them, `repo.js` checks the built pages and quiz files); `tests/make_fixtures.py` rebuilds the fixtures.

## Commands

```bash
npm install                              # once: PeerJS + QR library (the build inlines them), local relay, Playwright
npx playwright install chromium webkit   # once, for the tests (Chrome's and Safari's engines)
python3 -m pip install --user pillow     # once, for tests/editor.js (picture checks)

npm run build                            # src → built pages, node --check on every script, leak scan
npm test                                 # the regression tests: all suites in tests/, about 1 minute; logs and screenshots go to tests/output/
npm test -- study exam                   # only these suites
```

- `tests/run.js` runs a few suites side by side and gives each its own ports. A suite started alone (`node tests/study.js`) uses 127.0.0.1:9000 (PeerJS), 127.0.0.1:8080 (pages) and, for `relay`, 127.0.0.1:9100.
- `tests/ui.js` opens every main screen on several sizes, light and dark, and checks how it looks (nothing cut off, overlapping or hard to read). Add a new screen there with one `look(…)` line.
- GitHub runs the same tests on every pull request and on `main` (`.github/workflows/tests.yml`). A new file `tests/<name>.js` is picked up by itself. Never weaken or skip a test to make a pull request pass; fix the cause.
- To look at the pages, run `python3 -m http.server 8000 --bind 127.0.0.1` (VS Code task *Preview pages*) and open http://127.0.0.1:8000/.

## Making a change

1. Edit the source in `src/`, never a built page.
2. Run `npm run build`, then `npm test`. Add or update a test for anything a teacher or student would notice.
3. Commit the sources and the rebuilt pages together.
4. Keep the phone page backwards-compatible: a phone that loaded an older version must not break when the player sends new fields.
5. When behaviour changes, update `README.md` (for teachers) and `docs/developer.md` (for developers).

## Releasing

- Bump the number in `VERSION` and rebuild. Every page then shows "vN · date":
  - player: top right of the first page, and in Settings;
  - editor: top right of the start page;
  - self-study: bottom of the page.
- The build writes today's UTC date into that label, so a rebuild on another day changes every built page. Rebuild once, just before the release commit.
- Pushing `main` publishes the live site within a minute or two. **Push only when the teacher says so.** Afterwards, check the label on the live pages (hard refresh: Cmd+Shift+R).
- Sets and pages are sometimes uploaded on github.com directly. Pull before you start work.

## Words and rules on the pages

- Use the screen words: a **set** of **cases**, saved as a **quiz file**. "Quiz" alone means the live activity (Start quiz, End quiz). In the code a quiz file is a *pack*.
- Write short, plain English. The readers are teachers and medical students, many of them not native English speakers.
- Take colours, fonts and buttons from `src/shared/theme.css` (`--accent`, `--soft`, `.btn` …); the phone pages also use `theme-dark.css`.
- Modes:
  - **Practice** always runs together.
  - **Exam** runs together or self-paced. Pace is offered only for Exam, and Shuffle only for Exam · Self-paced. (Self-study has its own order choice, for both modes.)
  - Voting always closes by itself once everyone has answered (there is no setting for it).
- Every page must work on a phone, on a small laptop (1280×720 at the A+ text sizes) and on a projector.

## Cases and quiz files

Cases are written outside this repository: with Claude's live-quiz-packs skill, or with `docs/llm-instructions.md` given to any assistant.

- Cases are original. UWorld and usmle.org samples are only examples of style and logic, never copied.
- When sources disagree, First Aid and Pathoma win.
- Lab values use the NBME reference ranges, in conventional units.
