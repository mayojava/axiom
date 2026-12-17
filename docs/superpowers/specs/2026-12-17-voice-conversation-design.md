# Voice conversation — design

Date: 2026-12-17. Size: a project, built in three stages that each work on their own.

## Why

Dictation works today: click Voice, speak, click Stop, and the words are transcribed and sent as a
message. The user wants two more things, in their words:

- "It does not talk back to me, I want the talk back."
- "I do not want to always explicitly click the voice button to let it know I am done. Maybe axiom
  should ask me after a momentary stop of about 4-5secs (not sure what is perfect here) if I am
  done and if I am done, it should start transcribing."

Asked along the way, they also decided:

- After Axiom answers aloud, the microphone opens again by itself ("Keep listening"), so a spoken
  exchange can go on hands-free.
- They will be looking at the screen while they talk to Axiom.
- Axiom speaks with **Kokoro**, a text-to-speech model, on the voice laptop.
- A conversation does not keep going when Axiom is in a background tab or minimised ("No, end
  it"): nothing listens or sends by itself unless Axiom's page is showing.

## Goals

1. **Send when I pause.** A voice message sends itself once you have stopped talking, after a
   countdown you can see. Clicking Stop still sends at once.
2. **Talk back.** When you spoke your message, Axiom says its answer aloud in a natural voice. The
   full answer is on screen as it is today.
3. **Keep listening.** After Axiom has spoken, the microphone opens again by itself, so you can
   answer without touching anything. It closes by itself when you stop answering.
4. **Always clear, always stoppable.** You can tell at a glance whether the microphone is open and
   whether Axiom is about to speak, and one key ends all of it.
5. **Nothing that works today gets worse.** If any new part is missing or broken (an older voice
   server, no Kokoro, a browser without Web Audio), dictation works exactly as it does now.

## Not goals (this version)

- No speech-to-speech model. Qwen stays the model that thinks, uses tools and writes the answer.
- No talking over Axiom to interrupt it. You interrupt with a click or a key.
- No wake word and no microphone that is open when you did not start a conversation.
- No reading of whole long answers, tables, code or links aloud.
- No talk-back for typed messages and no play button on answers. Typed messages stay silent.
- No choosing the voice in the interface. It is a setting on the voice laptop.
- No voices or pronunciation for languages other than English. An answer in another language is
  still read by the English voice, badly; turning voice replies off is the remedy for now.
- No streaming of audio, and no change to how the answer text arrives (still in one piece).

## What would make this a failure

- **The microphone is open and you do not know it.** It must never open except by your click or
  straight after Axiom has finished speaking to you in a conversation you started. It is never
  open while Axiom is speaking. It never opens by itself, and never stays open by itself, while
  the page is not visible. It never stays open past its limits. (A recording you started with a
  click behaves as it does today, also when you look at another window.)
- **Something is sent that you did not mean to send.** A half-finished thought sent too eagerly,
  room noise sent as a message, or Axiom's own voice heard by the microphone and sent back to it.
- **Dictation breaks.** The user's words for today's voice input are "works perfectly". That covers
  the transcription path, the Stop button, and the voice laptop's Python environment, which runs
  Transcribe 2 from a development build of `transformers`.
- **The chat area gives way.** The message column and the composer keep their size and position.
  Speaking does not move or enlarge the core: with messages on screen it is never centred and
  never larger than 72px. New controls fit in the composer's existing row of buttons.
- **An answer leaves the user's machines.** No cloud voice. The browser's own voices are used only
  if they run on the Mac.
- **Axiom reads symbols aloud.** Asterisks, pipes, URLs, code and JSON are never spoken.
- **Typed conversations change.** An answer to a typed message is written exactly as it is today.

## Approaches

### Where the voice comes from

1. **The Mac's own voice**, through the browser's `speechSynthesis`. Nothing to install and
   instant, but it sounds like a system voice, the page never gets the sound (so the core cannot
   move with it), and Chrome also offers Google voices that send the text to Google.
2. **Kokoro on the voice laptop**, beside Transcribe 2. An 82-million-parameter, Apache-licensed
   text-to-speech model, 327 MB, 54 voices. A natural voice, the same on every machine, nothing
   leaves the network, and the page has the real sound. Costs a one-time install on the voice
   laptop and a short wait before the first word. **Chosen by the user.**
3. **A speech-to-speech model** in place of Qwen. Faster and interruptible, but it would have to
   replace the model that runs Axiom's ten tools, its approvals, its memory and its written
   answers, and tool use is where such models are weakest. The user asked; this was ruled out.
4. **A cloud voice.** Best sound, but every answer would leave the user's machines. Ruled out.

The Mac's own voice is kept as a stand-in for when Kokoro is not available (my call, below).

### How Axiom hears that you have stopped

1. **The microphone level the page already measures** for the core, compared with the room's own
   background noise. No new parts, nothing to install, and it can be tested without a browser.
   A noisy room can fool it. **Chosen (my call).**
2. **A small speech-detector model in the browser.** More reliable in noise, but it needs a new
   package and a model file, and packages cannot be installed where this is being built.
   This is the upgrade if level alone proves unreliable.
3. **Sending the audio to the voice laptop as you speak** and letting it decide. Most accurate,
   and by far the largest change: a streaming connection and a second model.

### How you confirm you are done

The user suggested that Axiom ask "are you done?" after a pause. Instead the pause is **shown, not
asked**: after a short quiet the Voice button counts down ("Sending in 2…"), and speaking again
cancels the countdown. Asking would add a question and an answer to every single message; the
countdown gives the same chance to carry on, by simply carrying on. **My call.**

### What Axiom says

1. **The opening of the answer, written for the ear.** When the message was spoken, Axiom is asked
   to begin with one to three plain sentences that give the answer, and only that opening is read
   aloud. No extra wait, and the opening doubles as a summary on screen. **Chosen (my call).**
2. **A second request to Qwen** to summarise the finished answer for speech. Leaves the written
   answer untouched but adds seconds of silence before every reply.
3. **Read the whole answer.** Simple, and wrong for answers with tables, code and sources.

### How the sound reaches the page

1. **One complete WAV file per sentence**, fetched in order and played as each arrives, the next
   one fetched while the current one plays. Each response is an ordinary file the browser can
   decode. **Chosen (my call).**
2. **One streamed response.** Starts a little sooner and needs a framing format, a streaming proxy
   in the backend and a custom player. The upgrade if the wait before the first word is too long.

## The machines

- **Laptop A** runs the page, the backend, Qwen (through oMLX) and the image model.
- **The voice laptop** runs `servers/voice_server.py` from `servers/.venv`, started by
  `start-voice.sh`. It is the Mac this design was written on: an M1 Max with 64 GB, macOS 26.6.
  Its environment is Python 3.11.0 with torch 2.15.0 and transformers 5.28.0.dev0. It has no
  system `espeak-ng`, and none is needed: Kokoro's packages bring their own copy for Apple
  silicon (`espeakng-loader`). The voice server is running on it now; it is the user's process
  and the user restarts it to pick up new code.
- The page only ever talks to the backend. The voice laptop's address and token stay in the
  backend's settings. That rule is kept: the page asks the backend to speak, never the voice laptop.
- The page's packages cannot be installed on the voice laptop (they come from a private registry),
  so the page's real build and its run in a browser happen on laptop A, by the user. **No new npm
  packages**: everything the page needs is built into browsers (Web Audio, `MediaRecorder`,
  `speechSynthesis`).

## Stage 1 — Send when I pause

Page only. Works with today's backend and voice server.

While the microphone is open, a small detector watches the level readings the recorder already
takes about twenty times a second (`lib/core/meter.ts`, on the 0 to 1 scale of
`lib/core/level.ts`, where 0.1 is 4 dB and speech at a laptop microphone lands around 0.5 to 0.8).

- **Voice** is a level above the room's background by a margin, held for a moment so a click or a
  cough does not count. The background is the lowest level the room has held over the last few
  seconds, so the detector adapts to a fan or an open window.
- Until it has heard your voice once, nothing counts down. Silence before you start is not a pause.
- After your voice, **2 seconds of quiet** start a **2-second countdown**. The Voice button reads
  "Sending in 2…", then "Sending in 1…", and then the recording stops and is sent exactly as if
  you had clicked Stop.
- Speaking during the quiet or the countdown cancels it and the recording carries on.
- Clicking the button at any point sends at once, as today, whatever the detector has or has not
  heard. The 120-second limit stays.
- **The countdown runs only while you can see it.** While the page is not visible, nothing counts
  down and nothing sends itself. "Not visible" is what the browser reports
  (`document.visibilityState`): another tab or a minimised window always, and in some browsers a
  window completely covered by another. A recording you started with a click carries on until
  Stop or the limit, as it does today. Readings taken while the page is hidden are ignored:
  browsers run a hidden page's timers at most once a second, and the meter eases the level by a
  fixed step per reading, so they would be wrong. When the page is visible again the detector
  carries on from there, and 2 seconds of quiet start the countdown.

| Setting | Starting value |
| --- | --- |
| Quiet before the countdown | 2.0 s |
| Countdown | 2.0 s |
| Voice must last | 0.15 s |
| Voice is above | background + 0.14, and never below 0.22 |
| Wait for a first word when the microphone was reopened (stage 3) | 8.0 s |

These live together in one place in the code and the tests read them from there, so tuning one is
a one-line change. The user's own guess was 4 to 5 seconds from the last word to sending; 2 + 2
is the low end of that. They are to be tuned by ear once it runs.

The detector is a plain function of level readings and elapsed time, with no browser in it, so its
behaviour is pinned by tests: a quiet room, a noisy room, a pause that resumes, a cough, silence
from the start.

If the level meter cannot run (no Web Audio), there are no readings: nothing counts down, the
recording runs until Stop or the limit as it does today, and stage 3 never reopens the microphone.

Wording that changes: the composer's hint ("Voice records until you click Stop") becomes "Voice
sends when you pause", the placeholder while recording becomes "Listening… I'll send when you
pause.", and the line under the "Listening" status becomes "I'll send when you pause.", or
"Sending in 2… speak to keep going." during the countdown. Without a level meter the old wording
stays, because Stop is then the only way to send.

## Stage 2 — Talk back

### On the voice laptop

A new module, `servers/speech.py`, owns Kokoro. `voice_server.py` loads Transcribe 2 exactly as
today and starts answering. The module loads Kokoro in the background after that, so neither the
first download nor the warm-up can delay dictation. Until it is done, health says speech is not
ready, with "Loading Kokoro…" as the reason.

- **Transcription never depends on Kokoro.** If Kokoro cannot load for any reason (the package is
  not installed, a download fails, the model raises), the server still starts, prints why, and
  reports that it cannot speak. The module imports nothing heavy until it is asked to load.
- **Starting the server never installs anything, and fetches only Kokoro's own three files**
  (listed under "Installing it"). Left alone, Kokoro would do more than that in two cases, so the
  module checks for both before it builds Kokoro, and when either check fails speech reports not
  ready, with the reason and the command that fixes it:
  - Kokoro's English text handling loads a small spaCy language pack (`en_core_web_sm`) and, when
    the pack is missing, downloads and installs it on the spot.
  - For words it does not know, Kokoro uses the copy of `espeak-ng` that comes with its packages.
    When that copy fails to load, Kokoro quietly downloads a second model from Hugging Face
    (`PeterReid/graphemes_to_phonemes_en_us`) to do the job instead.
- **Warm-up.** After loading, it speaks one short sentence and throws the sound away. That way the
  model and the voice file arrive at start-up, where the console says so, and not in the middle
  of the first reply.
- **Settings**, as environment variables beside the existing `VOICE_*` ones:

  | Variable | Default | Meaning |
  | --- | --- | --- |
  | `SPEECH` | `on` | `off` skips loading Kokoro altogether |
  | `SPEECH_VOICE` | `af_heart` | Any English Kokoro voice (names starting `a` or `b`) |
  | `SPEECH_DEVICE` | `cpu` | `mps` to try the GPU |

  A voice that is not English is refused at start-up with a message that says so. The voice's
  first letter picks American or British pronunciation.
- **CPU by default.** The model is small, Kokoro refuses the Apple GPU unless a fallback switch is
  set (`PYTORCH_ENABLE_MPS_FALLBACK=1`), one write-up reports a crash on it, and the GPU is where
  Transcribe 2 runs. Speech has its own lock, separate from transcription's: one sentence
  is spoken at a time, and a long transcription does not hold up a reply.

**`POST /speak`** on the voice server:

- Request: JSON `{"text": "…"}`, 1 to 600 characters after trimming. The same `X-Axiom-Token`
  header as `/transcribe` when the server has a token.
- Response 200: a WAV file (`audio/wav`), mono, 16-bit, 24 000 Hz, holding all of the text spoken.
  Kokoro can hand a text back in several pieces (it splits at line breaks and at about 510
  sounds); the server joins them. The file is built in memory. The server keeps no copy of the
  text or the sound and logs only the length and the time taken, never the words.
- 401 wrong token. 422 empty or too long. 503 speech is not available, with the reason. 500 the
  model failed.

**`GET /health`** keeps every key it has and gains one:
`"speech": {"ready": true, "model": "Kokoro", "voice": "af_heart"}`, or
`{"ready": false, "detail": "<why>"}`. A server from before this change has no `speech` key, and
everything downstream treats that as "cannot speak".

**Installing it.** Three things are fetched, once:

1. Python packages into `servers/.venv`: `kokoro` 0.9.4 and what it needs, 54 packages on top of
   the 58 there now (`misaki`, spaCy and its parts, `phonemizer-fork`, `espeakng-loader`,
   `num2words`, `loguru`, `requests` and others). `requirements-voice.txt` gains `kokoro`.
   Kokoro's package fixes no version of torch, transformers or numpy, and supports Python 3.10
   to 3.12. A comparison of PyPI's listings with the installed packages on 2026-12-17 (latest
   releases only, nothing downloaded) found no requirement that an installed package fails to
   meet. The dry run below is still what decides.
2. spaCy's small English pack: `python -m spacy download en_core_web_sm`.
3. From Hugging Face, at the first start: `config.json`, `kokoro-v1_0.pth` (327 MB) and
   `voices/af_heart.pt`. Kokoro loads the weights and the voice file with `weights_only=True`,
   so they are read as data and cannot run code.

Before anything is installed into `servers/.venv`, a dry run must show that no package already
installed there would change version (torch, transformers and numpy above all), and the current
package list is saved so the environment can be put back. The dry run is the first step of stage
2 and a stopping point: if Kokoro cannot be installed without changing one, it does not go into
that environment. It gets its own environment and its own small server instead, and that change
of shape comes back to the user first. `start-voice.sh` says when Kokoro is missing and
starts anyway. The README gains a voice section and loses its stale line that voice is "coming
soon".

### In the backend

- **`POST /speak`**: JSON `{"text": "…"}` in, the WAV bytes out, forwarded to the voice server
  with the token, the same way `/transcribe` is (`trust_env=False`, errors turned into messages
  written for the user). It refuses empty text and text over 600 characters itself, and gives up
  after 60 seconds. A voice server too old to have `/speak` produces a message that says to
  restart it from the updated code.
- **`GET /health`**: the voice entry carries the voice server's `speech` object through unchanged.
- **Chat messages** may carry `"spoken": true`. For that turn only, the system prompt gains the
  rules under "What Axiom says". The system message is already rebuilt at the start of every
  turn, so the next typed turn is back to today's prompt with no extra work. Nothing new is saved
  in the session file.

### In the page

- **Voice replies switch.** A small speaker button beside Voice. On by default, remembered in the
  browser between visits. When it is on and a voice is available, a spoken message is sent with
  `spoken: true` and its answer is spoken. When it is off, or no voice is available, voice input
  is dictation as today plus stage 1, the message is sent without `spoken`, and nothing is said.
  Its tooltip names the voice in use, or says why there is none.
- **Which voice.** Kokoro when health says the voice server's speech is ready. Otherwise the Mac's
  own voice, if the browser has an English voice that runs on the Mac (`localService`); the
  system's default voice when that qualifies, else the first that does. Otherwise none.
- **Playing Kokoro.** The text to say is split into sentences; a full stop inside a number
  ("3.5") or after a common abbreviation ("e.g.", "Dr.") does not end one. Each is fetched from
  the backend's `/speak` in order and played through one audio context as it arrives, the next
  fetched while the current one plays. The audio context is created or resumed inside the click
  on Voice, because browsers only allow sound that follows a user's action. The sound passes
  through a level reader, which feeds the core the same 0 to 1 level the microphone does.
- **Stopping.** Stopping cuts the sound at once and abandons any sentence still being fetched.
- **When speaking fails** (the voice laptop is unreachable, the model errors), the reason is shown
  once in the line under the composer where voice errors already appear, nothing more is said,
  and the conversation ends. There is no switch to the other voice in the middle of an answer.
- **System status** shows the voice as its own row under Transcribe 2: "Kokoro", online or not.

### What Axiom says

**The opening, read aloud.** A plain function takes the answer's markdown and returns the text to
say:

1. Take the first block of the answer that is ordinary prose. Fenced blocks (including `stat`,
   `compare` and `steps`), headings, lists, tables, quotes and images are skipped.
2. Strip the markdown: bold and italic marks, code ticks, HTML tags. A link becomes its text. A
   bare URL is dropped.
3. Keep whole sentences, at most three and at most 400 characters. Never cut inside a word. If
   the first sentence alone is longer than that, it is cut at the last word that fits.
4. If there is no prose at all, say the fixed line "The answer is on screen."

Examples:

- `It's 29 degrees and raining in Lagos, so take an umbrella.` followed by a table: the sentence
  is spoken, the table is not.
- A `stat` block, then `Renting comes to about **$315 to $630**. That's roughly 210 hours on
  [an H100](https://…).`, then a heading and details: "Renting comes to about $315 to $630.
  That's roughly 210 hours on an H100."
- Only a table: "The answer is on screen."

**The rules Axiom is given for a spoken turn** (the wording is the builder's; the rules are fixed):

- Begin with one to three short sentences that answer the question in plain spoken words: no
  markdown, lists, links or code. Numbers, years, percentages ("14%") and amounts in dollars,
  pounds or euros ("$315") may be written as figures, because Kokoro's reader turns exactly
  those into words. Every other unit or sign is written as a word ("5,000 naira", "29 degrees",
  "about 210 hours"), because the reader skips or stumbles on signs it does not know.
- Those sentences are read aloud and everything after them is only shown. Put tables, sources,
  links, code and rich blocks after them, and do not repeat the opening there.
- If the opening is the whole answer, stop there.
- The rule to cite a source right after a claim applies to the part that is shown. The opening
  carries no links. A `stat` block, which today goes first, goes after the opening.

**One more fixed line.** Each time a tool needs an approval during a spoken turn, Axiom says:
"I need your OK on screen to continue." Once for each request, not once for the turn.

### The core

A new phase, **speaking**, in Axiom's own colour (`--ion`), because it is Axiom acting. The line
around the sphere that swells with your voice while listening does the same with Axiom's voice
while speaking; with the Mac's own voice there is no sound to read, so it holds a low steady
level. The status reads "Speaking". Where the core sits and how large it is are unchanged:
speaking happens once the answer has arrived, so with messages on screen the core is in the
header. In the order the status is decided, speaking comes after a running turn and before
listening: while the one line about an approval is being said, the core still shows waiting.

## Stage 3 — Keep listening

A **conversation** begins when a message you spoke is sent with voice replies on. It is the state
in which the microphone may reopen by itself.

```text
click Voice → Listening → (you pause) Sending in 2… → Transcribing → Thinking
    → Speaking → rising tone → Listening again → …
```

- When Axiom finishes speaking, the microphone opens again within about half a second: a short
  rising tone plays first and is over before recording starts. The microphone is never open while
  Axiom is speaking. Closed means released, as it is after a recording today: the page lets go
  of the microphone, so the browser's own indicator goes off too.
- "Finished" is known, never guessed. With Kokoro, the page plays the sound itself and knows when
  the last sentence ends. With the Mac's own voice, the microphone reopens only when the browser
  reports that the speech has ended; if that report does not come within a time the builder
  sets, the conversation ends instead of reopening.
- In a reopened window, if you say nothing for 8 seconds, the microphone closes, a falling tone
  plays and the conversation ends. That recording is thrown away in the page and goes nowhere.
- If you switch away from the page while Axiom is speaking, it finishes what it is saying. The
  microphone then does not reopen, and the conversation ends (6 below).
- The decisions (what happens next after each event) are a plain function with no browser in it,
  so every rule below is pinned by a test. A hook wires it to the recorder, the agent and the
  speaker.

**What ends a conversation:**

1. You press Esc or click End.
2. You say nothing for 8 seconds after the microphone reopens.
3. A recording has no speech in it, or cannot be transcribed.
4. The turn fails, or the connection to the agent drops.
5. You send a typed message, start or open another chat, or turn voice replies off.
6. The page is not visible at the moment the microphone would reopen, or stops being visible
   while a window that Axiom reopened is open. (A window you opened with a click carries on, as a
   recording does today.)
7. The answer could not be spoken.
8. The browser does not hand over the microphone when it would reopen (today's message for a
   blocked microphone is shown).

A falling tone plays when it ends by itself (2, 3, 4, 6, 7, 8), and none when you ended it. Both
tones are made by the page itself; there are no sound files.

Turning voice replies off during a conversation ends it the same way as End. Before a
conversation has begun, while you record a first message, the switch only decides whether that
message is sent as spoken.

**Ending never sends and never loses your words.** If you end while the microphone is open and it
has heard your voice, or while your words are being transcribed, the words go into the message
box, unsent. If the meter was running and heard no voice, there is nothing to keep and the
recording is dropped. Without a level meter, every recording counts as having your voice in it.
If Axiom is thinking, the turn carries on and its answer appears, silently.

**What happens to a recording, in one place:**

| You, or the page | The recording |
| --- | --- |
| Click Stop, at any point, in any window | Sent, whatever the detector heard |
| Pause, and the countdown runs out | Sent |
| The conversation ends (End, Esc, or by itself) and voice was heard, or there is no meter | Transcribed into the message box, unsent |
| The conversation ends and the meter heard no voice | Dropped in the page |
| 8 seconds without a voice in a window Axiom reopened | Dropped in the page |

**Controls.** The composer's row, by what is happening (voice replies on):

```text
                      replies     voice button            end
not using voice       speaker     Voice                   —
listening             speaker     Stop · 0:07             End
you have paused       speaker     Sending in 2…           End
transcribing          speaker     Transcribing…           End
Axiom is working      speaker     Voice (off for now)     End
Axiom is speaking     speaker     Interrupt               End
```

- **The voice button always means "I want to talk".** It starts a recording, sends one, or, while
  Axiom is speaking, stops the speech and opens the microphone. A window you opened by clicking
  has no 8-second limit.
- **End and Esc mean "stop voice now".** They stop speech, close the microphone and end the
  conversation. While voice is doing anything, Esc does this and leaves the details panel alone;
  the rest of the time Esc closes the panel as it does today. With voice replies off there is no
  End button, and Esc still stops a recording the same way.
- The live microphone keeps its ice-blue colour, the one that means "asks for you". Speaking and
  everything else new is in Axiom's amber or the neutral surface colours. Every colour comes from
  the variables at the top of the stylesheet and the theme tests stay green.

**Approvals.** A tool that needs your OK is still approved with a click. Axiom says its one line,
the core shows its waiting state as today, and after your click the turn carries on, the answer
is spoken and the microphone reopens.

## Kept as it is

- Stop sends at once. A recording under 0.3 seconds is refused with today's message. Recordings
  stop at 120 seconds.
- Spoken words that cannot be sent go into the message box.
- `/transcribe`, the `transcribe_audio` tool and the voice server's transcription code.
- Voice is unavailable when the voice server is down, with today's message.
- The size and position of the message column, the composer and the core.

## Privacy and safety

- Audio leaves the page only as a recording you made, to your own backend and voice laptop, as
  today. In a window Axiom reopened, a recording in which no voice was detected is discarded in
  the page and goes nowhere, unless you click Stop to send it yourself.
- The only text sent to `/speak` is the opening of Axiom's own answer and the two fixed lines.
- The voice server stores nothing and logs no words. `/speak` needs the same token as
  `/transcribe`, takes 600 characters at most, and speaks one request at a time.
- The Mac's own voice is used only if it runs on the Mac. Voices that send text elsewhere are
  never chosen, and if only those exist there is no stand-in.
- Known limit: a television or another person talking in the room is speech. In a conversation it
  would be transcribed and sent, and Axiom would answer it. The user is at the screen and Esc
  ends it; this version does nothing cleverer.

## How it is checked

**By tests that run without a browser** (Node's test runner, as the existing 168): the pause
detector, the text-to-say function and the sentence splitter, the conversation rules, the status
wording for the new states, and the new phase's colour in the theme tests. The type check passes.

**By Python tests**: the voice server's speech helpers and the `/speak` route's checks with a
stand-in for Kokoro (`servers/.venv` has FastAPI but no HTTP test client, so the route is called
directly or through a real instance on a spare port); the prompt with and without `spoken`. Tests
that need the backend's own environment are written here and run by the user on laptop A, where
that environment is.

**On the voice laptop, only with the user's OK** to install Kokoro and download its model there:
that it installs without disturbing Transcribe 2's packages, that it loads with this torch and
this development build of transformers, how long a sentence takes on the CPU, that the WAV is
valid, that the `espeak-ng` it brings loads on this Mac, that figures such as "$315" and "14%"
come out as words, and a round trip: Kokoro's speech fed to Transcribe 2 comes back as the same
words. Nothing has been installed or downloaded so far. Kokoro's programming interface and its
two start-up habits above were read from its source on GitHub on 2026-12-17
(`KPipeline(lang_code, repo_id=…, device=…)`, called with `voice=…`, giving results whose
`.audio` is a 24 000 Hz tensor); the installed 0.9.4 is checked against that here.

**Only the user can check**: how the voice sounds (and which of the 54 they prefer), whether the
timings feel right, and the whole loop in a browser on laptop A with a microphone and speakers.

## My calls, not the user's

Each is a proposal the user can overrule.

1. The pause is shown as a countdown, not asked as a question. They suggested asking.
2. 2 seconds of quiet and a 2-second countdown; 8 seconds to answer in a reopened window.
3. Hearing the pause from the microphone level, with no speech-detector model.
4. Talk-back is automatic for spoken messages, with a speaker switch that stays where you leave
   it. No checkbox to opt in.
5. Typed messages stay silent and there is no play button on answers. An earlier sketch of mine
   had a play button; it is left out to keep this version small, and is easy to add once
   speaking exists.
6. Axiom says the opening of its answer, shaped by rules added to the prompt for spoken turns
   only: three sentences and 400 characters at most.
7. The Mac's own voice stands in when Kokoro is not available, local voices only. With it, the
   microphone reopens only when the browser reports that the speech has ended.
8. Kokoro runs on the CPU, speaks as `af_heart` until the user picks another, and is set up
   through environment variables.
9. One WAV per sentence, no streaming.
10. Interrupting is a click on the voice button; Esc and End stop everything. No talking over it.
11. A click on Stop always sends. Ending never sends: your words go into the message box, and a
    recording is dropped only when the meter was running and heard no voice.
12. Esc serves voice first and the details panel second.
13. The two tones.
14. The spoken line when an approval is needed, said for each request.
15. The microphone does not reopen when voice replies are off, and turning them off in the
    middle of a conversation ends it like End.
16. A failure to speak ends the conversation; no change of voice mid-answer.
17. English voices only.
18. Kokoro shares the voice server and its environment with Transcribe 2, guarded by a dry run
    that must show no installed package changing, with a separate environment and server as the
    fallback.
19. Kokoro loads in the background once the voice server is answering, so it cannot delay
    dictation.
20. Before it builds Kokoro, the speech module checks for the spaCy pack and the bundled
    `espeak-ng`, so that starting the server installs nothing and fetches only Kokoro's files.
21. Inside the user's decision that a conversation ends when Axiom is out of sight: Axiom
    finishes the sentence it is saying; your words are kept in the message box; a recording you
    started with a click carries on but does not send itself until you are back; and what
    counts as out of sight is whatever the browser reports, which for a window that is only
    covered differs between browsers.

Corrected since it was first said: I told the user Kokoro could not be run from where this is
being built. The voice server turns out to be running on this very Mac, so with their OK it can
be installed and tried here before they hear it.

## Left to the builder

- File, function and class names beyond the routes, settings and message fields given above, and
  how the page's hook and components are divided.
- How the background level is estimated, and the exact rules of the sentence splitter, within
  the behaviour described. Both are covered by tests.
- The wording of the prompt rules and of error messages, in the app's existing voice.
- The look of the speaker button, the End button and the two icons, within the theme's rules, and
  how the row behaves on a narrow screen.
- The pitch and length of the two tones: short and quiet.
- Whether the level reader for playback shares code with the microphone's.
- How long after start-up the "meter is not working" case is declared.
- How long to wait for the browser's report that the Mac's own voice has finished.
