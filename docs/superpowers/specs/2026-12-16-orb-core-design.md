# The core on the empty and working screens: design

Date: 2026-12-16
Status: approved in conversation ("Yes, build it", after the chat-area limits below were added).

## Intent

Axiom's first screen and its waiting moments should feel futuristic. Today the first
screen is a 20px heading over four buttons with about two-thirds of the area blank, and
while Axiom works the screen shows a spinning logo and the word "thinking". The one
imaginative asset, the wireframe core in `frontend/src/components/VoiceOrb.tsx`, is drawn
at 38px, where it reads as a green dot.

## Goals

One core that is in exactly one of three places:

- **Empty chat (centre):** the core sits centre screen at about 300px and shrinks with the
  window. The existing headline sits under it in display type. The four suggestions are
  callouts either side of it, and stack below it on narrow widths.
- **Working (in the turn):** one compact line in the running turn: the core at about 72px,
  what Axiom is doing, what it is doing it on, and for how long. It leaves when the answer
  lands.
- **Idle with messages (header):** where it is today, at 38px, redrawn with fewer and
  heavier lines so it reads as a globe at that size.

The core reacts to what is happening: the microphone level while the user records, each
tool step, and typing. On send it moves from where it was to the working line.

The composer's separate voice orb becomes a mic icon, so there is one orb.

## Non-goals

- Streaming the answer as it is written. That needs backend changes
  (`backend/app/agent/loop.py`) that cannot be exercised without the model server.
- The other findings in the review: colour and depth, the type scale elsewhere, the
  answer column's width, and the listed defects.

## Anti-goal

The chat area stays large and central. The core must not take it over (the user,
2026-12-16). So, on any screen that has messages:

- the message column and composer keep their current size and position;
- the core is never centred and never larger than about 72px.

The large core exists only on the empty screen, in space that is blank today. This is the
rule already written in `frontend/src/index.css`: "Presence stays in the toolbar so
messages own the screen."

## Constraints

- No new dependencies. `frontend/package-lock.json` is not touched.
- React 18.3.1 APIs only.
- `prefers-reduced-motion` is respected: one still frame, no flight on send.
- The status text stays a single live region for screen readers; visual copies of it are
  hidden from them.
- The core never asks for the microphone. It only reads the level of a recording the user
  started.

## Approaches considered

1. **Keep the canvas drawing, make it size-aware, and move one core between three
   places.** Chosen. The drawing already looks right at 300px; it needs line weights that
   scale and less detail when small.
2. **WebGL.** A heavy new dependency for no visible gain at this size.
3. **Static SVG or CSS art.** Cannot react to voice or tool activity, which is the point.
4. **Only enlarge the existing orb.** Its strokes stay sub-pixel and the waits stay empty.

## How (the builder's calls, not the user's)

- The logic lives in small modules with no React or DOM in them, under
  `frontend/src/lib/core/`: which place the core is in, what the status says, the level
  and impulse signal the drawing reads, how much detail to draw at a size, and the drawing
  itself against a 2D context.
- Those modules are tested first with Node's built-in test runner (`npm test` in
  `frontend/`), which needs nothing installed.
- The move on send uses the browser's View Transitions where it exists and is instant
  where it does not.

## Checking it

The live app cannot run on this machine because its dependencies are not installed. So:

- logic: the tests above;
- types: the project's sources checked with a TypeScript compiler already on this Mac;
- look and behaviour: the real components run in a scratch page with a copy of React that
  is already on this Mac. That copy is React 19.2 and the project pins 18.3.1, so it is a
  close check, not an exact one.

## As built (2026-12-17)

Where the build differs from the text above. Each was decided during the build and
reported to the user with its cost.

- **Long turns.** The working line is the first thing in the running turn, and a long
  turn scrolls it away. While less than half of it is in view, the core docks in the
  header at 38px with its status, as it does when idle, and it returns to the line when
  that is scrolled back. So the rule is: the core is in the running turn while its line is
  on screen. There is still only ever one core.
- **Short windows.** Where the window is too short for the empty screen, the suggestions
  come first: the line under the headline is hidden while idle, and the core takes only
  the height that is left, down to 32px.
- **Phones.** The working-line core is 56px at widths up to 620px.
- **The move on send.** The browser gets 400 ms to start it. After that the message is
  sent without the flight, so a stalled window never holds a message back.
- **Checking it.** React 18.3.1 itself turned up in another project on this Mac, and the
  scratch page was run on it, so that check is exact for React. Still not run: the live
  app, the project's own type check and build, the real backend and microphone, Safari
  and Firefox, and the system's reduced-motion setting.
