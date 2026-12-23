# Voice: Axiom speaks while it works — design

Put to the user on 2026-12-23. They chose "Spoken lines" from three approaches. Everything
marked *my call* below was decided by Claude, not by the user, and is theirs to change.

## Why

The user: "When I dictate and I am done, the model starts to transcribe but stays silent while
transcribing and working. I want some feedback while processing is ongoing … I want it to talk
back to me and not just keep quiet until the result is ready."

Today there is no sound from the user's last word until the answer is spoken. That stretch has
three parts: the recording is transcribed, the model works (thinking and tools), and the voice
for the answer is prepared. Each can take seconds; together, often more than ten.

## Goals

- From the moment the user stops speaking they can hear that Axiom heard them.
- While Axiom works they hear, in a few words, that it is working and on what.
- None of it delays the answer or talks over it.

## Not goals

- A new switch. These lines belong to voice replies: on with them, off with them. *My call.*
- Lines for a typed message. Only a spoken message with voice replies on gets them, the same
  rule as the spoken answer.
- Lines written by the model. (See Approaches.)
- Saying the answer as it is written. The answer still arrives in one piece.
- Anything new on screen. The message column and the message box do not change at all.

## What would make this a failure

- Axiom talks over its own answer, or says a line after the answer has begun.
- The answer starts later than it does today by more than the end of one short line.
- Chatter: a line every second or two, or the same line twice in a row.
- A line that cannot be said shows an error or ends a voice conversation.
- The microphone is open while a line is being said.
- A line is heard in a turn that was typed, or with voice replies off.

## Approaches

**What fills the silence**

1. *Spoken lines from a fixed list.* Chosen by the user. Short lines Axiom says itself, some
   general ("One moment."), some naming what it is doing ("Searching the web.").
2. *Sounds only.* A quiet pulse while it works. Never repetitive, but says nothing about what
   is happening. Not chosen.
3. *The model's own words.* The model writes "Let me check the fixtures" before it starts. The
   most natural, but nothing is heard until the model has answered once, and it depends on the
   local model doing it every time. Not chosen.

**How a line gets its voice** (*my call*)

1. *Clips kept ready.* Chosen. The lines are a fixed list of about seventeen short sentences.
   The page asks the voice server for each once, ahead of time, and keeps the sound. A line
   then plays at once, and nothing is asked of the voice laptop while it is busy transcribing.
2. *Asked for at the moment.* Each line would wait about a second for the voice server, which
   is the silence this is meant to fill, and would compete with the transcription.

## The design

### What the user hears

In order, after a spoken message (voice replies on):

1. **Heard.** The moment the recording ends with something to send, one soft note. It is a
   third cue beside the two a voice conversation has (rising: the microphone is open; falling:
   the conversation ended), and no louder.
2. **One moment.** If Axiom has said nothing 1.5 seconds after that, it says one short line:
   "One moment.", "Let me look.", "On it." or "Give me a second.", taking turns.
3. **What it is doing.** When Axiom starts a tool it says that tool's sentence, the same words
   the screen already shows: "Searching the web.", "Reading the source.", "Checking scores and
   results.", "Creating your image.", "Exploring your workspace.", "Reading your file.",
   "Writing your file.", "Running your code.", "Saving that to memory.", "Transcribing your
   recording."
4. **Still working.** After 10 seconds with no line, one of "Still working.", "Bear with me."
   or "This is taking a little longer.", taking turns.
5. **The answer**, as today.

### The rules (*my calls*; each number is one constant)

- **One clock.** Everything is timed from the moment the recording ended, whatever Axiom is
  doing inside (transcribing or working). The user cannot hear the difference, so the rules do
  not make one.
- **A gap between lines.** A new line starts no sooner than 3 seconds after the last one ended.
- **Tools.** A tool's line is said when the tool starts, if the gap allows. If not, it is said
  when the gap ends and only if that tool is still running. A tool that came and went in the
  gap is not mentioned.
- **Each tool sentence once.** Three searches one after another are announced once. After that
  the "still working" lines take over. (Made exact after the review: a tool's sentence is said
  once for a message, so searching and reading by turns are two lines, not a line every few
  seconds for the whole turn.)
- **An approval.** When Axiom asks to be allowed something, that question is already spoken.
  No line is said while it waits for the answer.
- **The answer wins.** Once the answer has arrived no new line starts. A line being said is
  allowed to finish (none is longer than about two seconds), and the answer's voice is
  prepared meanwhile, so the answer follows it directly.
- **Stopping.** Whatever stops Axiom's voice today cuts a line at once: Esc, End, pressing
  Voice, a failed turn, a conversation ending, Axiom leaving the screen. Esc and End keep the
  meaning they have had since "keep listening": they end the voice conversation, so no more
  lines are said and the answer is shown, not spoken. (Corrected after approval: the first
  version said the answer would still be spoken, which the existing rule does not allow.)
- **The microphone.** Lines are Axiom's voice. The rule that the microphone never opens while
  Axiom speaks covers them, by the same code.
- **A line that cannot be said is skipped.** A clip that is not ready, a voice server that is
  down, a browser that will not play: no error, no ended conversation, no waiting. The spoken
  answer keeps its own rules for failure.

### The voice

- Lines use whichever voice answers use at that moment: Kokoro, or this Mac's own voice when
  Kokoro is not answering.
- For Kokoro the clips are fetched one at a time, in the background, when the page first sees
  the voice server ready with voice replies on, and again if the voice is switched. They are
  kept in memory only, for as long as the page is open.
- This Mac's own voice needs no clips: it speaks at once.
- While a line is said, the core on screen moves with it as it does with the answer.

## Left to the builder

- Where the rules live. They are pure (time and events in, "say this line" out) and belong in
  a module of their own under `frontend/src/lib/voice/`, tested like `talk.ts`.
- How the speaker keeps clips and lets an answer wait for a line: its own interface.
- The exact pitch of the "heard" note.

## How it will be checked

- The rules and the speaker: tests in `frontend/tests/`, written first.
- The whole thing in a browser against stand-ins, as the voice conversation was.
- Not checkable on this Mac: how it sounds and feels with a real microphone, real speakers and
  the real model's timings. The numbers above (1.5 s, 3 s, 10 s) are first guesses for the
  user to judge by ear.
