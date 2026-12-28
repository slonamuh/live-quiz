# Developer notes

**Words on the screens:** a **set** of **cases**, saved as a **quiz file** (`.quiz.json`); "quiz" alone means the live activity (Start quiz, End quiz). In the code and in these notes a quiz file is a *pack* (`QUIZ`, `checkPack`, `make_pack.py`), and a case is one entry of `questions`. New texts on the pages should use the screen words.

## How it works

```
 teacher's browser (index.html)                          students' phones (join/index.html)
 ┌──────────────────────────────────┐   WebRTC data channel   ┌──────────────────────┐
 │ quiz pack loaded from local file │ ◀──────────────────────▶ │ no quiz data at all; │
 │ session state, timer, tallies    │   (one per phone)        │ renders what it gets │
 └──────────────┬───────────────────┘                          └──────────┬───────────┘
                │      only to introduce the peers (signalling)           │
                └──────────────▶  PeerJS server (0.peerjs.com)  ◀──────────┘
```

- The **player** registers on the PeerJS server under the id `livequiz-room-<code>` (5-character session code) and accepts a data connection from each phone. It is the single source of truth: it holds the pack, the session state and all answers.
- The **phone page** reads the code from `?s=CODE`, connects to that id, and shows only what a verified player sends (see *Verifying the teacher's screen*). It never contains questions or answers, so it can be public.
- **Teacher-only fields.** A pack's `description` and each case's `topic` and `concept` are shown only in the **Contents** list (`casesDialog`, opened from the library or the lobby; it takes the keyboard while open so Enter cannot start the quiz behind it), in the results list at the end (`buildEnd`, also in the projector window) with matching CSV columns, and in the editor. `stateFor` builds the phone messages from an explicit list of fields, so they never reach phones; no screen of a running session renders them (the classroom and two-screen tests check the screens and phones for them).
- The **player** contains no quiz content either; packs are loaded from the teacher's computer. Both pages are therefore safe on public GitHub Pages.
- **Addresses.** The player is the site's own address (`index.html`), because teachers type and bookmark it; students reach the phone page (`join/`) through the QR code or link. Two forwarders keep older addresses working: `presenter.html` (the player's old address) replaces itself with `./` plus its query and fragment, and the player, when opened with `?s=` (an old student link), replaces itself with `join/` plus query and fragment, before anything else runs. A remembered *Phone page address* equal to the old default (the folder itself, or its `index.html`) is moved to `join/` when the player starts.
- The **editor** (`editor.html`) runs only on the teacher's computer and never talks to the network. It opens a pack (file, pasted AI reply, or a "Recent sets" entry), edits it, and saves a `.quiz.json` file.

### Editor and player

- They share the player's IndexedDB `livequiz` (version 2, stores `packs` and `keys`); the editor opens it with the same version and upgrade code, so neither page can lock the other out. Its own draft lives in a separate database, `livequiz-editor` → `drafts` (key `current`), saved 0.6 s after each change, with the Chrome file handle when the browser allows it.
- **Edit** in the player links to `editor.html?pack=<key>`; the editor opens that "Recent sets" entry (or offers the unsaved draft first). **Play now** in the editor stores the pack under the player's own key formula (`packKey`, copied from the player), removes the entry it was opened from unless a saved session still uses it, and opens `./?open=<key>` (the player). The player removes `open` from the address at once, so a reload offers *Continue session* as usual.
- The editor keeps every field it does not edit (pictures, captions, unknown keys) and writes `format`, `version`, `id`, `title`, `created` first. Inside the editor, options carry their own "why not" line, so moving or removing an option keeps the explanations with it; the answer letter and the `why` keys are worked out on saving.
- Pasted replies: the first code block containing `"questions"` (or the whole text) is cut from the first `{` to the last `}`, and parsed; if that fails, once more with trailing commas removed.
- Saving: the File System Access API (`showOpenFilePicker` / `showSaveFilePicker`, Chrome) writes back to the opened file; elsewhere the file is downloaded.
- Pictures: decoded with `createImageBitmap` (or an `Image` for SVG), drawn on a canvas at most 1400 px on the long side, encoded as PNG and as JPEG (quality 0.82, on white); JPEG is kept only when the PNG is more than 1.25× larger. If the result is over 400 KB as a data URI, quality drops to 0.75 and 0.68, then the size shrinks by 15% at a time. Each picture gets a new random id (`q-…` with the case, `x-…` at the reveal); a picture no case uses any more is removed from `images`.
- Balancing: among the cases with the most common option count, the correct option of the most frequent letter is swapped with the option at the least frequent letter, latest case first and avoiding three equal answers in a row, until no letter is more than one ahead. The plan is shown before it is applied; Undo restores the cases.
- "Why not" pictures: each option carries its own picture id and caption (`wi`, `wc`) next to its "why not" line (`w`), so moving, balancing or removing options keeps them together; `whyImages` / `whyCaptions` are rebuilt by letter on saving, for the wrong options only. Picture slots are `image`, `explainImage` and `w0`…`w7`; a picture no slot uses any more is removed from `images`. The player sends the pictures of the revealed case to phones with the explanation picture (`reveal.whyImages`: letter → `{id, caption, hash}`), and the projector may enlarge them only after the reveal.
- Printing: the chosen sheet is built into `#printView`, the only element shown under `@media print`, then `window.print()` runs.

### Self-study page

`study/index.html` (from `src/study.src.html`) runs on its own: no PeerJS, no teacher. It shares the pack checker (`src/shared/pack.js`, also in the player) and the lab values sheet (`src/shared/labs.js` and `labs.css`, also on the phone page); the build inlines them (`/*__PACK__*/`, `/*__LABS__*/`, `/*__LABSCSS__*/`).
- **Course sets** are the `.quiz.json` files in `sets/`. The build writes `sets/index.json` (`{"sets": [{file, title, description, n}]}`) and checks every set with `tools/make_pack.py`, failing on errors. On GitHub Pages the page also asks GitHub's API for the folder listing (`repos/<owner>/<repo>/contents/sets`, owner and repo taken from the `github.io` address, or `REPO` in `src/study.src.html` on any other https address such as a domain of our own, or `?gh=owner/repo`), cached for 20 minutes per device because unauthenticated requests are limited to 60 an hour per address; files missing from the index are listed under their file name. Without either list, sets already opened on the device are shown.
- **My sets:** a file the student opens. Both kinds are validated with `checkPack` and kept in IndexedDB `livequiz-study` (store `sets`, key `course:<file>` or `file:<hash>`), so they work offline afterwards.
- **Progress** is in `localStorage['livequiz-study-progress-v1']` per set: mode, current case, answers, done and score, plus the set's content hash; a changed set starts again. `i` is the position in the run, or the number of cases on the *All cases* screen; `flags` holds the flagged cases. The row of buttons and the *All cases* grid share `src/shared/nav.css` with the phone page. In Practice an answer cannot be changed; in an Exam it can until `finishRun` (`tests/studynav.js`). A shuffled run keeps its order in `list` (case indexes; the choice is in `localStorage['livequiz-study-order']`), answers are stored by the case's index in the set, and results and review follow `orderOf`. `tests/studyorder.js` covers this. `miss` lists the missed cases still to practise and `re` is a round through them (`{list, i, answers}`), kept apart from the run so the last score does not change (`missOf`, `retry`, `nextMistake`; `tests/mistakes.js`).
- **NBME style** works in both modes; `isNbme(p)` tells. An exam run has `limit` (90 s × cases) and `used` (ms), see `timed(p)`. A practice run has `nb: 1`, no limit, and a Submit button: until it is pressed the choice is in `pick[case]`, then in `answers` and `nbArea` adds the verdict and the explanation. A one-second interval adds to `used` only while an item is on the screen and the page is visible, at most 5 s per step, and calls `finishRun` at the limit. Such a run has its own full screen (`body.nb`, `nbDraw`; the usual header and dock are hidden, colours are always light), modelled on the public USMLE practice test of 2026; icons and code are ours, and the screen carries no NBME or USMLE name or logo. In an exam `nbmeSet` saves an answer on tap (there is no Submit). Per case, `out` holds the struck-out letters, `hl` the highlights as `[from, to]` in the text of the case, `notes` the note, `flags` the mark. There is no *All cases* screen; `nbPanel` draws notes, calculator, settings and the End Block question. The choice is in `localStorage['livequiz-study-nbme']`, text size, strikeout buttons and full screen in `livequiz-study-nbme-look`. Full screen (`setFull`) is on only while the exam screen is open; `act` opens it again after Start or Continue, because browsers allow it only after a click, and there is no button where `document.fullscreenEnabled` is false. `tests/studynbme.js` covers this.
- **Swiping** (touch only): `touchstart`/`touchend` on the page, `swipeTo` presses the same buttons (`skipBtn`, `prevBtn`, or those of the review), so all their rules hold. Ignored: moves that are short, slow or slanted, starting within 24 px of the edge (the phone's own Back), with a panel, the lab values, the list or a picture open, while zoomed in, or with text selected. `tests/studyswipe.js` covers this.
- **Time in Practice:** `countTime` runs every second and before every action. It adds to `total` (the whole set) and, until the case is answered, to `t[case]`, both in ms; nothing is counted once every case is answered, while the page is hidden, for a set that is not open, or in a round of mistakes. `drawTimes` shows them in the header, the NBME style in its bar. `tests/studytime.js` covers this.
- **Without internet:** `study/sw.js` (from `src/study-sw.js`) is a service worker whose scope is `study/` only, so the player and the phone page are never served from a cache. It takes the page from the network first and falls back to the saved copy when there is no connection, or no answer in 4 seconds. Its cache is named after the build label; older ones are deleted. Sets are not in that cache: they are in IndexedDB. `study/manifest.webmanifest` is written by the build, the icons by `tools/make_icons.py`. Tests that replace network answers block service workers (`serviceWorkers: 'block'`). `tests/offline.js` stops the server to check all this.
- Navigation: entering a set pushes one history entry so the phone's Back returns to the list; the lab sheet's own Back is recognised through `labPopHandled`.
- `tests/study.js` covers the list, Practice, progress after a reload, Labs, results and review, Exam, a student's own file, bad files, removal, and the GitHub listing (simulated).

### Exam mode

`settings.mode` (lobby: Practice or Exam) is copied into the session as `S.mode` when the quiz starts, so a resumed session keeps it. In Exam mode `closeVoting` still goes to `closed`, but the screen shows no bars or answer and the next step is `next()`; revote and reveal are off. After the last case, or **End exam**, `startReview()` sets `S.review` and walks `S.played` in `reveal` (the usual reveal screen and phone messages), then `finish()`. Phones get two optional flags in the state message, `exam` and `review`, used only for wording (older phone pages ignore them); answers still reach phones only in `reveal`. The projector window gets `mode` and `review` in `view.S`. `tests/exam.js` covers a full exam, the review, unanswered cases, and ending early.

### Self-paced

Self-paced is always an exam: `selfPaced()` is true only when `settings.mode` is `exam` and `settings.pace` is `self` (Practice always runs together; the lobby shows Pace only for an exam). Self-paced runs in its own phase, `run`: `startRun()` sets `S.played` to the cases from *Start at case* on, `S.deadline` to one total time (`settings.tp` seconds per case × cases, or none) and gives every phone a seat in `S.seats[sid]`: `{order, i}`, the case order (`S.played`, or shuffled per student with `crypto.getRandomValues` when `settings.order` is `shuffle`) and the position. A phone that connects during the run gets a seat at once. `runStateFor()` sends each phone only the case at its position (`phase` `vote`), with `pace:'self'`, `pos` and `count`; after the last case, or when the time is up, `phase:'done'` with `{answered, timeUp, finished}`. Answers are kept in `S.answers[qi][1]` as in the class mode, so tallies, results and the CSV need no changes. An answer moves the seat on at once. A phone whose `hello` carries `nav: 1` (v24 and later) can also move freely: `seat.i` may be any position, or the number of cases for the *All cases* screen (`phase` `overview`); its answers may be changed, `seat.flags` holds its flagged cases, and the state carries `nav`, one digit per case in its own order (1 answered + 2 flagged). It is `done` only after `finish` sets `seat.fin` (`seatDone`). A phone page without `nav` moves forward only and is done after its last case. `tests/examnav.js` covers all this. When the time is up (`runTimeUp`, also on resume) answers are refused; `addRunTime` (+5 min) reopens it. The screen draws `runSummary()`: finished students, completion, anonymous progress bars, and, only on the laptop while the projector window is open, % correct per case with the answer key; the projector window gets the summary in `view.run`, never the answers. **End** goes straight to the results (no class review). `tests/selfpaced.js` covers the lobby choices, the same order and shuffling, the projector window, time up after a reload, +5 min, and the review after the end.

After the end, in either pace, a phone may ask for one case from its results with `{t:'rev', qi}` (`qi: -1` = back); the state then carries `rev: {qi, q, reveal, final}`.

### Projector window (two screens)

- **Open projector window** opens `./?audience=<id>` (the player's own path) as a pop-up named `livequiz-audience`. `<id>` (12 random characters) is kept in the tab's `sessionStorage`, so the laptop tab and its projector window still match after either reloads. Where `screen.isExtended` is true and `getScreenDetails()` is allowed, the pop-up is moved to the other screen (an external one if there is one).
- The projector window runs the same page in **view mode** (`runApp(..., 'view')`): no PeerJS, no keys, no storage writes, no timers that change anything. It draws the existing projector screens from the state it receives, with the controls, links and settings left out, and a separate join screen in the lobby. It has no quiz until the laptop sends one.
- They talk over `BroadcastChannel('livequiz-view')`, which only links windows of the same browser profile and site; every message carries the id, and each side ignores other ids.

| From → to | Message | Purpose |
| --- | --- | --- |
| projector → laptop | `{t:'beat', id, has}` every second | "I am open, and I have pack `has`". The laptop treats the projector as open while beats arrive (15 s grace) and the pop-up it opened is not closed. A beat with a different `has` gets the pack. |
| laptop → projector | `{t:'pack', id, key, quiz}` | The whole pack (checked again with `checkPack` on arrival); a new key replaces the view instance without reloading, so full screen is kept. |
| laptop → projector | `{t:'view', id, key, S, online, net, join, check, confidence, qr, stem, clues, zoom, scale}` | The screen state: the session without phone ids (`answers` only for the current question, all of them at the end; `n` = students), the join link and check code, QR / question-or-explanation / enlarged-picture state, and the text size chosen with A− / A+ (`scale`, 0.8–1.4; the projector sets `--scale` on its root, and the laptop keeps 1 while a projector window is open). Sent after every change (at most every 80 ms) and on every beat. |
| projector → laptop | `{t:'key', id, key}` · `{t:'act', id, act}` · `{t:'zoom', id, img}` | Keys (Enter, Space, →, Page Down, D, +, Q, Esc), the clicks it allows (`qr`, `unzoom`, `togglestem`), and a picture to enlarge (accepted only if that picture is on the projector). |
| laptop → projector | `{t:'bye', id}` · `{t:'close', id}` | The laptop window is leaving (reload, other quiz, editor): show the waiting screen. / Close yourself. |
| projector → laptop | `{t:'gone', id}` | The projector window is closing or reloading. |

- While the projector is open and a question is on, the laptop draws the **presenter view** (`buildConsole` / `updateConsole`) instead of the projector screen; in the lobby and at the end it keeps its usual screens. When the projector stops beating or closes, the laptop goes back to the one-screen view at once, which is the safe choice if the projector mirrors the laptop.
- The answer is marked on the laptop before the reveal only when `screen.isExtended === true`, or after **Show answer**. With one screen the laptop shows a warning about mirroring.
- The highlights of a case (`highlights`, drawn by `src/shared/stem.js`) give the answer away, so they appear only after the answer. The teacher shows them with the **Show key clues** button, a self-study student with the **Key clues** checkbox; both exist only when `hasClues(q)` is true: `clues` in the player (off again at every case; the projector window gets it in its `view` message, the remote as `clues: {c, on, label}`, sent back as the command `clues`), `cluesAt` in self-study. `stateFor` sends the words to phones inside `reveal`, and the phone marks them under **Show the case**. The remote also marks them privately after **Show to me**. They are not part of `caseOf`; keep it that way.
- The explanation picture is never sent to the projector before the reveal; any picture enlarged on the laptop is mirrored only if `onProjector(id)` is true at that moment.
- No answers, keys or phone ids leave the laptop window except as the counts and letters in `view.S.answers`, which stay inside the same browser.

### The player on a tablet

`TOUCH` (the main pointer is a finger) hides the projector window, which needs a second screen, and the keyboard hints; targets are at least 44 px high. The player asks for a screen wake lock while a session is open. When the page becomes visible again it reconnects at once instead of waiting for the next try. `tests/tablet.js` runs a quiz in Safari's engine by touch. In Safari's engine a tap gives a click only on something that can be pressed, and a handler on the document does not count: pictures and overlays that react to a tap carry `onclick="void 0"`.

### The teacher's phone as a remote

`remote/` (from `src/remote.src.html`) controls the player from the teacher's own phone. It connects to the same PeerJS id as the students, but starts with `rhello` instead of `hello`, so it is never counted as a student. The page holds no quiz: the case and its answer are sent to it.

- **Everything is encrypted and authenticated** with AES-GCM (`remoteLine` in `src/shared/remote.js`, built into both pages), on top of WebRTC: the PeerJS server could otherwise put itself in the middle. The key is in the fragment of the private QR code (`remote/?s=CODE#r=<key>`). Both sides' random numbers, the direction and a counter are part of every message, so nothing can be altered, repeated or sent back.
- **Allowing:** a QR code works only while the dialog is open, for one phone, and only after **Yes** on the laptop. The phone shows a two-digit number, which the teacher compares. Then the phone gets a new key of its own (`S.remoteKey` in the session, `localStorage['livequiz-remote-v1']` on the phone), and the QR code is worthless. A new session, *Remove the phone* or another phone ends it.
- **Orders:** `{a:'do', c, at}`. The player accepts only what it is offering at that moment (`mainStep()`, which also labels the main button on the laptop, the extra button and the menu), and only if `at` (phase, case, round) is still the current step. The phone also ignores taps for 0.9 s after its big button has changed, because voting can close by itself just before a tap.

| From → to | Message | Purpose |
| --- | --- | --- |
| phone → player | `{t:'rhello', n, p}` | `n` random, `p: 1` with a key from a QR code, `0` with its own |
| player → phone | `{t:'rhi', n}` · `{t:'rno'}` | Its own random number / not accepted (not encrypted, so the phone deletes nothing) |
| both | `{t:'r', i, j, n, d}` | Encrypted message `i`, piece `j` of `n` (PeerJS takes about 16,000 bytes at once) |

Inside: phone `ask` (number, kind of device), `back`, `do`, `hb`; player `ok` (the phone's key), `no`, `gone`, `case` (once per case), `s` (state, after every change), `hb`. `tests/remote.js` covers this and the attacks.

### When a phone cannot connect

A phone that has not been connected for 15 seconds (`HELP_MS`, counted from `lostAt`) adds a help box to its screen (`helpHtml`). `status` `waiting` means the relay knows no player with that code, so it says to check the code; any other status means the direct connection does not open, so it names VPNs and the network. The box goes as soon as the teacher's screen is verified. `tests/connection.js` covers both, by blocking WebRTC in one phone.

### Verifying the teacher's screen

Anyone can register `livequiz-room-<code>` on the public PeerJS server while the real player is offline (laptop asleep, tab reloading). Phones therefore never trust the id; they trust a key.

- When a session starts, the player creates an **ECDSA P-256 key pair** with WebCrypto. The private key is non-extractable and kept in IndexedDB (`livequiz` → `keys`) so *Continue session* keeps the same key. **New session** makes a new one.
- **Fingerprint** = the first 16 bytes of SHA-256(raw public key), base64url (22 characters). The QR code and the shared link carry it in the fragment: `…?s=CODE#k=<fingerprint>`. The fragment never reaches a web server.
- **Check code** = the first 5 bytes of the same hash in Crockford base32 (8 characters, shown as `XXXX-XXXX`). A student who types the session code by hand must also type the check code; the phone joins with `#c=<check>` and, once verified, rewrites its address to the full `#k=` so reloads use the stronger check. Typing `O`/`I`/`L` is read as `0`/`1`.
- **Handshake:** the phone sends a random nonce in `hello`; the player answers with `auth` = its public key and a signature over `livequiz-auth|CODE|nonce`. The phone checks the key against the fingerprint (or check code) and the signature. Until then it ignores every message, and it gives up after 10 s.
- **Every screen update is signed** over `CODE|nonce|seq|body`, with `seq` strictly increasing per connection, so messages cannot be forged, altered or replayed.
- **Pictures** travel unsigned (they are large), but the signed state carries each picture's SHA-256; a picture that does not match is not shown.
- After verification the phone still validates every field (types, lengths, phases, letters A–H, 2–8 options) and escapes everything it prints. A message that fails any check is dropped whole.
- If the player finds its id taken for more than 15 s, it shows **Another device is holding this session's code** with **Move to a new code** (same key, new code, QR opens). Phones on the old code show *This isn't your teacher's screen* and need the new QR code or link.

### Messages (JSON over the PeerJS data channel)

| From → to | Message | Purpose |
| --- | --- | --- |
| phone → player | `{t:'hello', sid, nonce, nav}` | Identify the phone (random id kept in the phone's localStorage per session code) and challenge the player. The player accepts one `hello` per connection. |
| player → phone | `{t:'auth', pub, sig}` | The session's public key (raw, base64url) and its signature over `livequiz-auth|CODE|nonce` |
| phone → player | `{t:'answer', qi, round, c, sure}` | Submit an answer once per question and round |
| phone → player | `{t:'go', i}` · `{t:'flag', qi, on}` · `{t:'finish'}` | Self-paced exam: open the case at position `i` (the number of cases = *All cases*), flag the current case, finish. Ignored after finishing or when the time is up |
| phone → player | `{t:'rev', qi}` | After the end: open case `qi` from the results (`-1` = back to the results) |
| phone → player | `{t:'hb'}` every 5 s | Heartbeat; the player counts a phone as connected if heard from in the last 16 s |
| player → phone | `{t:'pong'}` | Heartbeat reply; a phone that hears nothing for 17 s reconnects |
| player → phone | `{t:'s', seq, body, sig}` | A signed screen update. `body` is the JSON text of `{t:'state', phase, qi, total, round, q, mine, first, remaining, reveal, final, result, …}`: the full screen for that phone, sent on every change and personalised (`mine`, `final`, `result`). `reveal` (answer and explanation) is only included in the reveal phase. Pictures are referenced as `{id, caption, hash}`. |
| player → phone | `{t:'img', id, i, n, d}` | A picture in pieces of 15,000 characters (data channels limit message size); the phone reassembles them, checks the hash, and late joiners get them too. Sent only after `auth`. |

Phases: `lobby → vote (round 1) → closed → [vote (round 2) → closed] → reveal → … → end`; self-paced: `lobby → run → end` on the screen, and per phone `vote ⇄ overview → done`.

### Where state lives

- **Projector window:** nothing; it gets everything from the laptop window. The laptop tab keeps the link id in `sessionStorage['livequiz-view-id']`.
- **Player:** the session (code, phase, answers) in `localStorage['livequiz-session-v2']`, so a reload offers *Continue session* (once the quiz has started, or a phone has joined the lobby). Loaded packs are stored in IndexedDB (`livequiz` → `packs`) for the "Recent sets" list, and the session key in `livequiz` → `keys`. Packs from storage are checked again every time they are opened. Settings are in `localStorage['livequiz-settings-v1']`.
- **Past results:** IndexedDB `livequiz-results` → `results`, separate from `livequiz` so that the version shared with the editor stays 2. `keepResults()` writes one record per session (key from `S.createdAt`) shortly after each `save()` that has answers, and at once in `finish()`: title, date, mode, class average, the rows of the results screen and the CSV text, but no phone ids.
- **Phone:** only its random id per session code; the key fingerprint lives in the page address.
- **Editor:** the unsaved draft in IndexedDB `livequiz-editor`; quizzes handed to the player in `livequiz` → `packs`.

## Building

```bash
npm install                    # PeerJS, qrcode-generator (+ the local relay and Playwright for tests)
python3 tools/build_pages.py   # src/player → index.html, src/join → join/index.html, src/editor → editor.html, src/study → study/index.html, + presenter.html forwarder and sets/index.json
```

In VS Code the same steps are tasks (*Terminal → Run Task…*): **Set up (first time)**, **Build pages** (Cmd+Shift+B), **Run all tests** and **Preview pages** (http://127.0.0.1:8000). The built pages open read-only there; change `src/` and rebuild. `CLAUDE.md` holds the project rules for Claude.

The build inlines both libraries (no CDN needed in class), syntax-checks every script with `node --check`, and refuses to write a page that looks like it contains quiz data.

The build also inlines the shared parts from `src/shared/` at their `/*__NAME__*/` placeholders: `theme.css` (the palette, font, `.btn` buttons, the page links, the keyboard focus ring and `.vh` for file inputs kept reachable by Tab; every page), `theme-dark.css` (the dark palette; the phone pages only), `pack.js` (the pack checker) and `labs.js` / `labs.css` (the lab values sheet), and `nav.css` (Back, Flag, All cases, Next; the phone page and self-study). Colours come from the theme's variables (`--accent`, `--soft`, `--track`, `--warn-ink`…); text on a solid accent, green or red fill uses `--accent-ink`, which turns dark in dark mode so it stays readable.

## Testing

```bash
npx playwright install chromium webkit   # once
npm test                          # every suite in tests/; logs and screenshots in tests/output/
npm test -- study exam            # only these suites
```

`tests/run.js` runs every `tests/*.js`, up to four side by side (`LQ_JOBS=1` for one at a time), and gives each its own ports in `LQ_WEB_PORT` and `LQ_RELAY_PORT`. A suite started alone uses 8080 and 9000. A suite fails if it ends with an error, checks nothing, or takes more than 5 minutes. To add one, create `tests/<name>.js`; it does not have to be listed anywhere.

`tests/ui.js` checks how the pages look: about 180 screens of the player, the phone page, the editor and self-study, on a phone, a laptop and a projector, in light and dark mode; self-study and the editor also in WebKit, Safari's engine. The rules are in `RULES`: nothing wider than the screen, no text cut off in a button, no button on top of another, big enough for a finger on a phone, a name for screen readers, text contrast of WCAG AA (4.5, large text 3), pictures loaded, no “undefined”. It does not compare stored pictures, because fonts differ between computers. A picture of every screen is saved in `tests/output/ui/` to look through.

**On GitHub** the same tests run on every pull request, and on `main` after a merge (`.github/workflows/tests.yml`). The result shows at the bottom of the pull request. When a run fails, its page has the names of the failed suites and, for 7 days, their logs and screenshots (*Artifacts → test-output*).

`tests/repo.js` builds the pages in a temporary copy and compares them with the committed ones (the date in the version label may differ), and checks that quiz files are only in `sets/` and `tests/fixtures/`. `tests/pages.js` opens every page on a phone, a laptop and a projector size, checks that nothing is loaded from other sites, and continues self-study runs saved by version 24.

`tests/e2e.js` starts its own PeerJS relay and a static server, then drives one presenter and up to four phones (light and dark mode) through two packs from `tests/fixtures/`. It covers: the old `presenter.html` address and an old student link forwarding to the right pages; an old remembered phone page address moved to `join/`; rejecting bad files; auto-close; hidden results while voting; revote; reveal; phone reload; presenter reload and resume; private scores; CSV export; pictures, including a late joiner; 4 and 6 options; missing explanations; recent quizzes; and the timer. Regenerate the placeholder fixtures with `python3 tests/make_fixtures.py`.

`tests/security.js` replays the attacks from the security review and checks that they fail: one connection posing as 50 students; a fake screen that claims the session code after the player closes (sending nothing, then its own key); the player recovering with *Move to a new code*; typed joins with a right, wrong and missing check code; a screen with a valid key sending markup, a bad answer letter, a picture with the wrong hash, a replayed and a wrongly signed message; and a relay address planted in the link.

`tests/editor.js` drives the editor: a new quiz written from scratch; the giveaway checks; adding, duplicating, moving and deleting cases; removing and moving options (the answer and the "why not" lines follow); saving by download and checking the file with `tools/make_pack.py`; pasting a whole AI reply with a trailing comma and markup in it; a file with pictures and unknown fields saved unchanged; the draft surviving a closed tab; Edit from the lobby and from Recent quizzes; Play now (and its refusal when a case is incomplete); and saving back to the opened file with a stubbed File System Access API. Version 2 adds: a 2600 px photo chosen through the file picker (resized to 1400 px JPEG under 400 KB, checked with Pillow), a flat diagram dropped on the reveal box (kept PNG), a picture pasted while typing, captions, removing a picture (and its data); balancing 9-of-10 answers on A to 2 of each letter with every "why not" line kept with its option, and Undo; moving one answer to a chosen letter; dragging a case to a new place; and the three print sheets (questions only has no answers anywhere).

`tests/highlights.js` checks the highlighted words: nothing about them reaches a phone before the reveal (or, in an exam, before the review); then the Key clues button (screen, projector window, remote) or checkbox (self-study) marks them, only in cases that have them.

`tests/audience.js` drives the two-screen mode with two phones: opening the projector window from the lobby (same code and link on the projector, no settings there); Page Down on the projector window starting the quiz; no controls, answer or results on the projector while voting, while the laptop shows live results, the answer (after **Show answer**, since the test browser has one screen and must warn about mirroring), the notes and the next case; a picture enlarged on both and closed with Esc on either; the QR code shown and hidden; results after voting closes and the explanation after the reveal, with the laptop switching the projector back to the case; the projector window reloading; Enter on the projector moving on; the explanation picture staying on the laptop before the reveal; the laptop reloading (projector waits, both reconnect after *Continue*); closing the projector window from the laptop and with its ×; opening it mid-question; and the results screen without buttons on the projector.

### Using your own PeerJS server

For testing, both pages accept `?ph=<host>&pp=<port>&ps=<0|1>&pt=<path>`, but only when the host is `127.0.0.1` or `localhost`; any other host is ignored, so a link cannot send phones to someone else's relay. The player passes these parameters on in the QR link. To use your own public PeerJS server permanently, change `peerOpts` in both sources and rebuild.

## Limits and known risks

- The free public PeerJS server has no uptime guarantee. If it is down, sessions cannot start; already-connected phones keep working.
- Some networks block WebRTC between devices. The alternative is a hosted realtime database (for example Firebase Realtime Database), with the same pages talking to it instead of to each other. The message protocol above maps directly onto database paths.
- The teacher's browser is the hub: if the laptop sleeps, phones wait and reconnect when it wakes.
- Someone can still hold the session code while the player is away (they cannot impersonate it, only block it); the player then offers *Move to a new code*.
- A student with the link can open several connections and so answer more than once. Each connection counts as one student; there is no sign-in to prevent this.
- Tested with ~5 simulated phones. A data channel per phone is light; classes of 50–100 should be fine on a normal laptop, but have not been load-tested.

## Changing the pages

Edit `src/player.src.html`, `src/join.src.html` or `src/editor.src.html`, run the build and the tests, then commit `src/` and the built `index.html`, `join/index.html`, `editor.html` and `presenter.html` together. Keep the phone page backwards-compatible: phones that loaded an older version must not break when the player sends new fields.
