# Voice stage 2: Axiom talks back — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When you spoke your message, Axiom says the opening of its answer aloud with Kokoro, and the whole answer is on screen as it is today.

**Architecture:** The voice server gains a speech module that owns Kokoro and a `/speak` route that returns one WAV per request. The backend forwards `/speak`, passes the voice server's `speech` status through `/health`, and adds rules to the prompt for a turn marked `spoken`. The page picks a voice, sends spoken messages with `spoken: true`, splits the answer's opening into sentences and plays them in order through one audio context. Everything the page decides is a plain function tested in Node; the browser parts are thin.

**Tech Stack:** Python 3.11 with FastAPI, Kokoro 0.9.4 and the standard `unittest`; React 18, TypeScript, Web Audio and `speechSynthesis`; Node's built-in test runner. No new npm packages.

**Spec:** `docs/superpowers/specs/2026-12-17-voice-conversation-design.md`, "Stage 2 — Talk back". Stage 1 is merged (`fca887d`). Stage 3 has its own plan.

## Global Constraints

- Typed conversations do not change: a typed turn's prompt, its answer and its silence are as today.
- Dictation never depends on Kokoro. With an older voice server, an older backend, no Kokoro or no Web Audio, voice input works as it does after stage 1 and nothing is said.
- The page only talks to the backend. No new npm packages.
- The only text sent to `/speak` is the opening of Axiom's own answer and the fixed lines. 600 characters at most. The voice server keeps no copy and logs the length and the time, never the words.
- The microphone is never open while Axiom is speaking.
- With messages on screen the core is never centred and never larger than 72px; the message column and the composer keep their size and place. New controls fit in the composer's existing row.
- Every colour comes from the variables at the top of `frontend/src/index.css`; the theme tests stay green. Speaking is in `--ion`. `--warn` stays on what waits for you or records you.
- Starting the voice server installs nothing and fetches only Kokoro's own three files.
- Words are in the app's existing voice. No em dashes in the interface.

## Review Focus

1. Click Voice while Axiom is speaking: the speech must stop before the microphone opens.
2. Send a typed message, open another chat or start a new one while Axiom is speaking: the speech stops and nothing of it plays later.
3. A voice server from before this change (no `speech` in health, no `/speak`): dictation as today, nothing said, and the speaker button says why.
4. The browser refuses the audio context or cannot decode a WAV: the reason shows once under the composer, nothing more is said, nothing throws.
5. The typed turn after a spoken turn is sent with today's prompt, letter for letter.

## Where things are checked

- Voice server tests: `cd servers && .venv/bin/python -m unittest discover -s tests -v`
- Backend tests: `backend/.venv/bin/python -m unittest discover -s tests -v` from the repo root, in the backend's own environment (laptop A). They sit in the repo's `tests/` folder, where the backend's tests already are. On the voice laptop that environment does not exist; the same tests run there with the voice environment's Python, `httpx` lent from another Python on the Mac and stand-ins for the three packages nothing here uses (`openai`, `ddgs`, `trafilatura`). That runner is a scratch file, not part of the repo.
- Page tests: `npm --prefix frontend test`. One file: `(cd frontend && node --import ./tests/resolve.mjs --test tests/<name>.test.ts)`.
- Type check: the project's `npm --prefix frontend run typecheck` on laptop A; on the voice laptop a TypeScript already on the Mac, under the project's `tsconfig`.

---

### Task 1: The speech module

**Files:**
- Create: `servers/speech.py`
- Test: `servers/tests/test_speech.py`

**Interfaces:**
- Produces:
  - `SAMPLE_RATE = 24000`, `MAX_CHARS = 600`, `LOADING = "Loading Kokoro…"`
  - `class SpeechUnavailable(Exception)`: its text is the reason, written for the user.
  - `settings(env) -> dict`: `{"on": bool, "voice": str, "device": str}` from `SPEECH` (default `on`; `off` in any case turns it off), `SPEECH_VOICE` (default `af_heart`), `SPEECH_DEVICE` (default `cpu`).
  - `check_voice(voice) -> None`: `ValueError` unless the name starts with `a` or `b`.
  - `clean_text(text) -> str`: the text trimmed; `ValueError` when it is empty or longer than 600.
  - `to_wav(samples) -> bytes`: floats from -1 to 1 as a mono, 16-bit, 24 000 Hz WAV; louder values are clipped.
  - `missing(british) -> str | None`: the first thing Kokoro needs that is not there, as a sentence with the command that fixes it; `None` when all is there. Checks, in order: the `kokoro` package can be found; `spacy.util.is_package("en_core_web_sm")`; `misaki.espeak.EspeakFallback(british=british)` builds.
  - `build_kokoro(voice, device) -> say`, where `say(text)` returns the samples. The only code that imports `kokoro` and `torch`.
  - `class Speech(on=True, voice="af_heart", device="cpu", missing=missing, build=build_kokoro)` with `status() -> dict`, `load() -> None` (never raises), `load_in_background() -> threading.Thread | None`, `speak(text) -> bytes` (raises `SpeechUnavailable` when not ready; one call at a time, on its own lock).
  - `status()` is `{"ready": True, "model": "Kokoro", "voice": <voice>}` or `{"ready": False, "detail": <why>}`.

- [ ] **Step 1: Write the failing tests** in `servers/tests/test_speech.py`, with a stand-in `build` and `missing` (no Kokoro in these tests):
  - `settings`: the three defaults; `SPEECH=off` and `OFF` turn it off; a voice and device that were set come through.
  - `check_voice`: accepts `af_heart` and `bm_george`; refuses `jf_alpha` and `""`, and the message says "English".
  - `clean_text`: trims; refuses `""`, spaces only and 601 characters; accepts exactly 600.
  - `to_wav`: read back with `wave`: 1 channel, 2 bytes a sample, 24000, as many frames as samples; `0.0` is 0, `1.0` is 32767, `-1.0` is -32767, `2.0` is clipped to 32767.
  - a new `Speech` says `{"ready": False, "detail": "Loading Kokoro…"}` and `speak` raises `SpeechUnavailable` with that reason.
  - `on=False`: `load()` builds nothing, and the reason says speech is off.
  - `missing` gives a reason: not ready with exactly that reason, nothing built.
  - a voice that is not English: not ready, the reason says "English", nothing built.
  - a good load: ready, `status()` is `{"ready": True, "model": "Kokoro", "voice": "af_heart"}`, and the stand-in was asked to say one short sentence (the warm-up).
  - `build` raises, and separately the warm-up raises: not ready, the reason carries the error's text, `load()` does not raise.
  - `speak` hands the text to `say` unchanged and returns `to_wav` of what it gave back.
  - two threads calling `speak` are never inside `say` together.
  - `say` raising inside `speak` reaches the caller, and speech stays ready.
  - `load_in_background()` returns a thread; once joined, speech is ready. With `on=False` it returns `None`.
  - importing `speech` in a fresh Python loads none of `kokoro`, `torch`, `spacy`, `misaki`.

- [ ] **Step 2: Run them.** Expected: FAIL, `No module named 'speech'`.
- [ ] **Step 3: Write `servers/speech.py`.** `load()` sets the reason first to `LOADING`, then: off, `check_voice`, `missing(voice[0] == "b")`, `build`, warm-up with `"Hello."`; any exception becomes the reason as `"Kokoro could not start: <Type>: <text>"`. `build_kokoro` builds `KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M", device=device)` and joins the pieces a text comes back in.
- [ ] **Step 4: Run them.** Expected: all pass.
- [ ] **Step 5: Try the real thing once** (Kokoro is installed on the voice laptop): `Speech().load()`, then `speak("It's 29 degrees and raining in Lagos, so take an umbrella.")`. Expected: ready; a WAV of about 4 seconds, 24 000 Hz, mono, 16-bit.
- [ ] **Step 6: Commit** `servers/speech.py`, `servers/tests/test_speech.py`.

### Task 2: `/speak` and health on the voice server

**Files:**
- Modify: `servers/voice_server.py`, `start-voice.sh`, `servers/requirements-voice.txt`, `README.md`
- Test: `servers/tests/test_voice_server.py`

**Interfaces:**
- Consumes: Task 1's `Speech`, `SpeechUnavailable`, `clean_text`, `settings`.
- Produces: `POST /speak` (JSON `{"text": "…"}`; 200 `audio/wav`; 401, 422, 503 with the reason, 500) and `GET /health` with one more key, `speech`. Module names: `voice_server.speaker` (the `Speech`), `voice_server.SpeakRequest`, `voice_server.speak(request, x_axiom_token)`.

- [ ] **Step 1: Write the failing tests** in `servers/tests/test_voice_server.py`. They import `voice_server` (which loads no model at import), put a stand-in in `voice_server.speaker` and call the route functions directly:
  - `health()` still has `ready`, `model`, `device` and `busy`, and `speech` is the stand-in's `status()`.
  - `speak` returns a response whose media type is `audio/wav` and whose body is the stand-in's bytes; the speaker was given the text trimmed.
  - with a token set: a wrong or missing token is 401; the right one passes. With no token set, none is needed.
  - `""`, spaces only and 601 characters are 422, and the speaker is not called.
  - a wrong token with an empty text is 401, not 422.
  - `SpeechUnavailable("Loading Kokoro…")` is 503 with that reason as the detail.
  - any other error from the speaker is 500, and the detail does not contain the text.
  - what `speak` prints has the length and a time, and not the words.
- [ ] **Step 2: Run them.** Expected: FAIL, `voice_server` has no `speaker`.
- [ ] **Step 3: Change `voice_server.py`.** `speaker = Speech(**settings(os.environ))` at import. The lifespan loads Transcribe 2 exactly as today, prints `Ready`, then calls `speaker.load_in_background()` and yields without waiting for it. `speak` is a plain `def` (a worker thread), in this order: token, text, speaker. The module docstring lists the three `SPEECH*` settings.
- [ ] **Step 4: Run both test files.** Expected: all pass.
- [ ] **Step 5: `start-voice.sh`** says in one line when `kokoro` cannot be imported, with the two install commands, and starts anyway; its header lists the `SPEECH*` settings. **`requirements-voice.txt`** gains `kokoro==0.9.4` and a comment naming the spaCy pack. **`README.md`** gains a "Voice" section (dictation, sending on a pause, talk back, the one-time Kokoro install, the settings) and loses the sentence that voice is coming soon.
- [ ] **Step 6: Run a real server on a spare port** (`127.0.0.1:8012`, the full Transcribe 2 model, real Kokoro), then stop it. Expected: `/health` answers at once with `speech.ready` false and "Loading Kokoro…", then true; `/speak` returns a valid WAV; that WAV sent to `/transcribe` comes back as the same words; a 601-character text is 422.
- [ ] **Step 7: Commit.**

### Task 3: The backend

**Files:**
- Modify: `backend/app/voice.py`, `backend/app/main.py`, `backend/app/health.py`, `backend/app/sessions.py`, `backend/app/agent/propmts.py`
- Test: `tests/test_speak.py` (the client, the route, health), `tests/test_spoken_turn.py` (the prompt, the session, the socket)

**Interfaces:**
- Produces:
  - `voice.SPEAK_TIMEOUT = 60`, `voice.SPEAK_MAX_CHARS = 600`, `async voice.speak(text) -> bytes` (raises `VoiceError`).
  - `POST /speak` on the backend: JSON `{"text": "…"}` in, `audio/wav` out; errors as `{"detail": "<message for the user>"}`.
  - `GET /health`: `servers.voice.speech` is the voice server's `speech` object, unchanged; the key is absent when the voice server sent none.
  - Chat messages may carry `"spoken": true`. `sessions.start_turn(session, text, spoken=False)`; `propmts.system_prompt(spoken=False)`; `propmts.SPOKEN_RULES`.

- [ ] **Step 1: Write the failing tests.** Like the tests already in `tests/`, they import the backend with stand-in values for `OMLX_API_KEY`, `MODEL` and `TAVILY_API_KEY`. The tests that need a voice server start a small stand-in on `127.0.0.1` with `http.server` and point `voice.VOICE_URL` at it.
  - The prompt: `SPOKEN_RULES` is not in `system_prompt()`; `system_prompt(spoken=True)` is `system_prompt()` followed by a blank line and `SPOKEN_RULES` (compared with the date line left out); the rules name one to three sentences, figures for percentages and dollars, words for other units, and that a stat block goes after the opening.
  - The session: a spoken turn puts the rules in the system message; the typed turn after it has a system message without them; the turn has exactly the keys `user`, `events`, `started` and the session gains no key.
  - The client: the stand-in receives `{"text": <trimmed>}` and the token header, and `speak` returns its bytes; empty and 601 characters are refused with status 422 and the stand-in is never called; 404 gives a message that says to restart the voice server from the updated code; 401 gives the token message; 503 with a detail carries the detail and status 503; 422 keeps 422; a closed port gives status 503 and "Can't reach the voice server", and so does a voice laptop that does not take the connection within 5 seconds; a stand-in slower than `SPEAK_TIMEOUT` (patched to a fraction of a second) gives 504; a proxy set in the environment is not used.
  - Health: `check_server` passes a `speech` object through unchanged, and adds no `speech` key when the server sent none.
  - The route and the socket: the `/speak` route returns `audio/wav` with the bytes from `voice.speak`, and turns a `VoiceError` into its status and message; over a stand-in socket, a message with `"spoken": true` reaches the agent with the rules in its system message and the next message without `spoken` reaches it without them; `"spoken": "yes"` is not spoken.
- [ ] **Step 2: Run them.** Expected: FAIL (`voice` has no `speak`; `system_prompt` takes no `spoken`).
- [ ] **Step 3: Write the code.** `voice.speak` posts JSON with `trust_env=False` and the 60-second limit and has its own wording for speech errors. `main.py`: `SpeakRequest`, the route, and `spoken = msg.get("spoken") is True` handed to `start_turn`. `health.check_server` copies `speech` when the server sent one. `SPOKEN_RULES` holds the rules of the design's "What Axiom says" in the prompt's own voice, and goes last in the prompt.
- [ ] **Step 4: Run them.** Expected: all pass.
- [ ] **Step 5: One real round on the voice laptop:** `voice.speak("…")` against the real server of Task 2 Step 6. Expected: a valid WAV.
- [ ] **Step 6: Commit.**

### Task 4: What Axiom says

**Files:**
- Create: `frontend/src/lib/voice/say.ts`
- Test: `frontend/tests/say.test.ts`

**Interfaces:**
- Produces: `NOTHING_TO_SAY = 'The answer is on screen.'`, `APPROVAL_LINE = 'I need your OK on screen to continue.'`, `SAY = { sentences: 3, characters: 400 }`, `sentences(text: string): string[]`, `openingToSay(markdown: string): string`.

- [ ] **Step 1: Write the failing tests** in `frontend/tests/say.test.ts`:
  - `sentences`: splits at `.`, `!`, `?` and `…` followed by a space or the end; keeps closing quotes and brackets with their sentence; does not split inside `3.5`, after `e.g.`, `i.e.`, `etc.`, `vs.`, `Dr.`, `Mr.`, `Mrs.`, `Ms.`, `Prof.`, `St.` or after a single capital letter (`J. K. Rowling`); `No. It closed.` is two sentences; text with no end mark is one sentence; `''` gives `[]`; no sentence has spaces at its ends.
  - `openingToSay`, the design's three examples: the sentence before a table is said and the table is not; a `stat` block, then `Renting comes to about **$315 to $630**. That's roughly 210 hours on [an H100](https://example.com/h100).`, then a heading, gives `Renting comes to about $315 to $630. That's roughly 210 hours on an H100.`; only a table gives `NOTHING_TO_SAY`.
  - it skips fenced blocks of any language, headings, bulleted and numbered lists, tables, quotes, images and rules, and takes the first paragraph after them.
  - it strips bold, italic, code ticks and HTML tags, turns a link into its text and drops a bare URL, leaving single spaces.
  - a paragraph on several lines is read as one.
  - at most three sentences: of five, the first three.
  - at most 400 characters: a third sentence that would pass 400 is left out.
  - one sentence longer than 400 is cut at the last whole word that fits, and nothing is cut inside a word.
  - `''`, spaces only, and a paragraph that is only a URL give `NOTHING_TO_SAY`.
- [ ] **Step 2: Run it.** Expected: FAIL, `Cannot find module`.
- [ ] **Step 3: Write `say.ts`.**
- [ ] **Step 4: Run it, then the whole suite.** Expected: all pass.
- [ ] **Step 5: Commit.**

### Task 5: Which voice, and playing in order

**Files:**
- Create: `frontend/src/lib/voice/voices.ts`, `frontend/src/lib/voice/queue.ts`
- Modify: `frontend/src/lib/types.ts`, `frontend/src/lib/voice/wording.ts`
- Test: `frontend/tests/voices.test.ts`, `frontend/tests/queue.test.ts`, `frontend/tests/wording.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `SpeechStatus = { ready: boolean; model?: string; voice?: string; detail?: string }`; `ServerStatus` gains `speech?: SpeechStatus`.
  - `voices.ts`: `SystemVoice = { name: string; lang: string; localService: boolean; default: boolean; voiceURI: string }`; `VoiceChoice = { kind: 'kokoro'; name: string } | { kind: 'system'; name: string; voiceURI: string; reason: string } | { kind: 'none'; reason: string }` (`reason` says why Kokoro is not the voice); `chooseVoice(voice: ServerStatus | undefined, systemVoices: readonly SystemVoice[]): VoiceChoice`; `REPLIES_KEY = 'axiom.voiceReplies'`; `readReplies(storage?): boolean`; `writeReplies(storage, on): void`.
  - `queue.ts`: `Player<T> = { fetch(text, signal): Promise<T>; play(clip, signal): Promise<void> }`; `sayInOrder<T>(texts, player, signal): Promise<'finished' | 'stopped'>`, which rejects with the player's error.
  - `wording.ts`: `REPLIES_NAME = 'Voice replies'`, `repliesTitle(on, choice): string`; `voiceLabel(state, seconds, countdown, speaking = false)` reads `Interrupt` while Axiom speaks.

- [ ] **Step 1: Write the failing tests.**
  - `voices.test.ts`: Kokoro when the voice server is up and its speech is ready, named by `speech.voice`; when it is not ready, down, or has no `speech` key, the Mac's own English voice that runs on the Mac: the default one when it qualifies, else the first that does; a voice that is not local is never chosen, nor one that is not English; with neither, `none` with a reason that says why Kokoro is not there (the server's own detail, "the voice server is offline", or that the voice server needs restarting from the updated code). `readReplies` is on by default, off only when `'off'` was stored, and on when storage is missing or throws; `writeReplies` stores `'on'` or `'off'` and swallows a storage that throws.
  - `queue.test.ts`, with a player made of promises the test settles: plays in order; fetches the second while the first plays, and never the third before the second has started playing; `[]` finishes at once without a fetch; stopping during a clip resolves `'stopped'`, plays nothing more and aborts the fetch that is on its way; stopping before the first clip arrives plays nothing; a fetch that fails rejects with its error and nothing later is fetched or played; a clip that fails to play does the same; a fetch-ahead that fails while a clip plays leaves no unhandled rejection.
  - `wording.test.ts`: `repliesTitle` for on with Kokoro (names the voice), on with the Mac's voice (names it and says Kokoro is not available), on with none (gives the reason) and off; `voiceLabel` while speaking.
- [ ] **Step 2: Run them.** Expected: FAIL, the modules and exports do not exist.
- [ ] **Step 3: Write the code.**
- [ ] **Step 4: Run them, then the whole suite.** Expected: all pass.
- [ ] **Step 5: Commit.**

### Task 6: The core speaks

**Files:**
- Modify: `frontend/src/lib/core/presence.ts`, `frontend/src/lib/core/render.ts`, `frontend/src/lib/core/signal.ts`, `frontend/src/index.css`
- Test: `frontend/tests/presence.test.ts`, `frontend/tests/render.test.ts`, `frontend/tests/signal.test.ts`, `frontend/tests/theme.test.ts`

**Interfaces:**
- Produces: `CorePhase` gains `'speaking'`; `PresenceInput` gains `speaking?: boolean`; `describePresence` answers `['speaking', 'Speaking', 'Saying the answer aloud.']`; `CORE_COLOURS.speaking` is the `--ion` colour; the line round the sphere is drawn while listening and while speaking, from `frame.level`.

- [ ] **Step 1: Write the failing tests.** Presence: speaking shows when nothing is running; a running turn outranks it (thinking, working and approval needed all stay as they are while Axiom speaks); it outranks listening and transcribing; a lost connection outranks it; the core's place does not depend on it. Render: `speaking` is in the list of phases every size is drawn for; an aura is drawn while speaking and reaches further with a higher level; no aura in the other five phases. Signal: a voice raises the energy while speaking. Theme: `CORE_COLOURS.speaking` is `ion`; the stylesheet has a `.phase-speaking` rule and it does not use `--warn`.
- [ ] **Step 2: Run them.** Expected: FAIL (the type has no `speaking`; no aura; no rule).
- [ ] **Step 3: Write the code.**
- [ ] **Step 4: Run the whole suite and the type check.** Expected: all pass, 0 errors.
- [ ] **Step 5: Commit.**

### Task 7: Speaking in the page

**Files:**
- Create: `frontend/src/lib/voice/speaker.ts`, `frontend/src/hooks/useSpeaker.ts`
- Modify: `frontend/src/lib/api.ts`, `frontend/src/hooks/useAgent.ts`, `frontend/src/App.tsx`, `frontend/src/components/Composer.tsx`, `frontend/src/components/Icon.tsx`, `frontend/src/components/SystemStatus.tsx`, `frontend/src/index.css`
- Test: `frontend/tests/theme.test.ts` (the new rules), a page check in a browser

**Interfaces:**
- Consumes: Tasks 4, 5 and 6.
- Produces (stage 3 builds on these):
  - `api.speak(text: string, signal: AbortSignal): Promise<ArrayBuffer>`: `POST /api/speak`; on a failure, an `Error` whose message is the backend's `detail`.
  - `agent.send(text: string, spoken = false): boolean`: the socket message carries `spoken: true` only when asked.
  - `createSpeaker({ fetchSpeech, onLevel }): { prime(): void; say(text: string, choice: VoiceChoice): Promise<'finished' | 'stopped'>; stop(): void }`. `say` rejects with the reason when the answer cannot be spoken. `prime()` creates or resumes the one audio context and must be called inside a click.
  - `useSpeaker({ voice, onLevel, onError })` returns `{ speaking: boolean; replies: boolean; setReplies(on: boolean): void; choice: VoiceChoice; prime(): void; say(text: string): Promise<'finished' | 'stopped' | 'failed'>; stop(): void }`. `say` never rejects: a failure is reported through `onError` once and resolves `'failed'`.

- [ ] **Step 1: `api.speak` and `agent.send(text, spoken)`.**
- [ ] **Step 2: `speaker.ts`.** Kokoro: `sayInOrder(sentences(text), …)` with `fetch` = `fetchSpeech` then `decodeAudioData`, and `play` = a buffer source through an analyser to the output; the analyser is read every 50 ms with `loudness` and `follow` from `lib/core/level.ts` and reported through `onLevel`, and 0 is reported when the speech ends or stops. The Mac's own voice: one utterance a sentence through `speechSynthesis`, level held at 0.25, finished only on the browser's `end` event; if that does not come within 10 seconds plus 120 ms a character, the speech is cancelled and `say` rejects. Stopping aborts the signal, which stops the source or cancels the utterance.
- [ ] **Step 3: `useSpeaker.ts`.** Holds the switch (from `readReplies(localStorage)`), the system voices (from `speechSynthesis.getVoices()` and `voiceschanged`), the choice (`chooseVoice`) and `speaking`. Turning the switch off stops the speech. Leaving the page stops it.
- [ ] **Step 4: `Composer.tsx`, `Icon.tsx`, `index.css`.** A speaker button to the left of Voice: `aria-pressed`, its name `REPLIES_NAME`, its title from `repliesTitle`; crossed out when off or when there is no voice. While Axiom speaks the voice button reads `Interrupt` and is enabled. Styles from the theme's variables only; the row does not grow (measure it at 1024 and 375 wide).
- [ ] **Step 5: `App.tsx`.**
  - A spoken message is sent with `spoken: true` when replies are on and the choice is not `none`.
  - In the effect that already takes in the running turn's new events: in a turn sent as spoken, an `answer` is said as `openingToSay(text)`, and each `approval_request` as `APPROVAL_LINE`. Nothing is said for a turn that was typed, a conversation that is reopened, or an answer that arrives while the microphone is recording.
  - A click on Voice primes the speaker; while Axiom speaks it stops the speech first and then starts the recording.
  - Sending a message, opening another chat, starting a new one and Esc stop the speech. Esc stops speech before it closes the panel.
  - The speaker's level goes to `coreSignal.level`; `speaking` goes to `describePresence`.
  - A failure to speak goes to the line under the composer where voice errors show.
- [ ] **Step 6: `SystemStatus.tsx`.** A row "Kokoro" under Transcribe 2: Online when `servers.voice.speech.ready`, else Offline with the reason as its title; "Unknown" before the first health answer.
- [ ] **Step 7: Run the whole suite and the type check.** Expected: all pass, 0 errors.
- [ ] **Step 8: Check the page in a browser** against a stand-in backend whose `/speak` returns a short tone: a spoken message is sent with `spoken: true`, the status reads Speaking and returns to ready when the sound ends, the answer text is whole on screen; Interrupt stops the sound and opens the microphone, and the sound is over before the microphone is asked for; Esc stops it; a typed message is sent without `spoken` and nothing is said; with the switch off nothing is said and `spoken` is not sent; a `/speak` that fails shows its reason once; the composer's row is the same height and width as before at 1024 and 375 wide; health without `speech` gives the Mac's own voice or none, and dictation still works.
- [ ] **Step 9: Commit.**

## Known limits, accepted for this stage

1. An answer in another language is read by the English voice, badly. Turning voice replies off is the remedy.
2. The opening is found by its shape. If Qwen opens with a list or a table in spite of the rules, Axiom says "The answer is on screen."
3. The Mac's own voice gives the page no sound, so the core holds a steady level while it speaks.
4. The wait before the first word is one request to the voice laptop: about half a second for a sentence on the voice laptop's CPU, plus the network.
5. The backend's tests have not run in the backend's own environment, which is on laptop A.

## Calls made in this plan

1. Tests are plain `unittest` on both Python sides, so neither environment needs a new package.
2. The speech module checks for the bundled `espeak-ng` as the design says, but for a different reason than the design gives: in the installed Kokoro 0.9.4 a failed `espeak-ng` downloads nothing; unknown words are skipped without a word. Speech that drops words is reported as not ready, with the fix.
3. `kokoro` is pinned to 0.9.4 in `requirements-voice.txt`, because the start-up checks were written against that version's habits.
4. In stage 2 the voice button reads Interrupt while Axiom speaks, and Esc stops the speech. The End button comes with stage 3, where there is a conversation to end.
5. The Mac's own voice is spoken a sentence at a time, like Kokoro, so one piece of code plays both.
6. The opening is said as it stands in the answer. Nothing in the page rewrites figures or units; the prompt's rules do that.
