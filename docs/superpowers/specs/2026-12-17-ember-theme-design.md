# Ember theme — design

Date: 2026-12-17. Size: a medium change to colour only.

## Why

The green-on-green-black theme is calm and readable, but it reads as a terminal, one green does
every job, and the blacks are tinted the same green as the accent, so the page is flat. Asked
which of three directions to build (Night aurora, Ember, Living light), the user chose **Ember**:
a warm amber core on a cool indigo ground.

## Goals

- Axiom looks like Ember everywhere: page, panels, text, accents, the core, the logo.
- Light and ground are different temperatures: every surface is cool indigo, the accent is warm.
- Every colour in the interface comes from one block of variables at the top of
  `frontend/src/index.css`, so the next theme is a change to that block.
- Nothing gets harder to read than it is today.

## Not goals

- No change to layout, sizes, type, wording or motion. Every element stays where it is.
- No theme switcher and no second theme kept in the code.
- No colour that changes with what Axiom is doing beyond what exists today (that was Living light).

## What would make this a failure

- The chat area is taken over by colour. Message text stays warm white on indigo; amber appears
  only on accents (the core, links, focus, selected items, the send button).
- Panels turn brown. Today's dark surfaces are numerically "a little accent over black"; carried
  over literally they would become amber-tinted browns and the page would be flat again, in brown.
  Surfaces are indigo. Only things that are selected, active or cited carry the accent.
- Amber means two things. Today amber is the colour for "in flight" and "needs you" (a running
  tool's spinner, the approval card, the recording chip, notices). With an amber accent those
  would be indistinguishable from Axiom's own colour.

## Approaches

Which theme: Night aurora (least change, still reads as a green app), Ember (chosen), Living light
(colour follows state; most work). Chosen by the user.

How the stray shades become variables — about 50 shades are written directly into the stylesheet:

1. **Each becomes a mix of two variables** (`color-mix(in srgb, var(--ion) 13%, var(--void))`), or
   the nearest existing variable where that is within a few levels. Chosen: the shades follow the
   palette automatically, no new names are needed, and the stylesheet already uses `color-mix`.
2. A new named variable per shade. Rejected: about 30 new names, each needing a hand-picked Ember
   value.
3. Replace each with a hand-picked Ember hex. Rejected: the next theme would cost the same again.

The colour for "needs you", now that amber is taken:

1. **Ice blue.** Chosen (my call): it is opposite amber, so it cannot be mistaken for the accent or
   for an error, including by people who confuse reds and greens, and it gives the theme a simple
   rule: warm is Axiom working, cool is something waiting on you.
2. Pink, as in the sketch. Rejected: it sits next to both the error red and the amber.
3. A whiter amber. Rejected: too close to the accent.

Amended after the review. The first build gave ice blue everything the old gold had carried, so it
also marked a running tool, an offline service, "Backend unreachable" and a block that could not be
drawn. That broke the rule above twice: a running tool is Axiom working, and a dead backend is not
a request. There are now three signals and each means one thing:

- **Amber (`--ion`)** is Axiom, including Axiom at work: the core, a running tool and its spinner.
- **Ice blue (`--warn`)** asks for you: the approval card, a step waiting for approval, "waiting
  for you", the core while it waits, and the recording chip while the microphone is live.
- **Red (`--bad`)** is broken: errors, a failed tool, an offline service, "Backend unreachable",
  "couldn't draw this block".

One exception, my call: a stat card whose tone the model sets to `warn` ("take care with this
figure") is ice blue. Amber is the only caution hue and it is taken, so a "careful" figure and the
accent would be the same colour.

## The palette

| Variable | Today | Ember | Used for |
| --- | --- | --- | --- |
| `--void` | `#090c0a` | `#0a0811` | the page |
| `--glass` | `#0e1510` | `#100d1a` | panels |
| `--well` | `#101712` | `#141022` | the composer, drawers, wells |
| `--glass-hi` | `#19291e` | `#1e1930` | raised and hovered surfaces |
| `--edge` | `#29372e` | `#312b49` | hairlines |
| `--fg` | `#e3ebe5` | `#f1ebe3` | text (warm white) |
| `--dim` | `#92a397` | `#a79fb6` | secondary text |
| `--ion` | `#91e8ad` | `#ffb561` | the accent: Axiom, links, focus, send |
| `--ion-deep` | `#72bf8b` | `#e09543` | deeper accent |
| `--ion-border` | `#3e5e48` | `#674a2f` | accent hairlines (bronze) |
| `--flare` | `#c1eaa8` | `#ffe0a6` | the hottest highlight; the core while listening |
| `--ok` | `#9cdeb1` | `#8fdcae` | success (stays green) |
| `--warn` | `#e5be79` | `#8ecbff` | asks for you: an approval, a live microphone |
| `--bad` | `#ed979c` | `#ff8087` | broken: errors, and what is offline or unreachable |
| `--warning-fill` | `#241f14` | (removed) | was the fill behind notices; they are now `--bad` mixed 12% into `--void` |
| `--on-accent` | `#0d1b11` | `#24160a` | text on the accent |
| `--shade` | (new) | `#05030a` | shadows and anything darker than the page |

The core's drawing uses the same colours: amber when idle, thinking or working; `--flare` while
listening; `--warn` while waiting for approval; when offline an ash violet, `--dim` mixed 67% into
`--edge`. Its glass body runs from `--edge` at the lit upper left through `--well` to `--shade` at
the rim. A canvas cannot read the stylesheet, so `lib/core/render.ts` holds copies of these values
in two tables and a test fails if a copy drifts or the file draws in any other colour. The logo's
metal gradient is built from the same variables.

## Floors

- Text on any surface: at least 7:1 for `--fg`, 4.5:1 for everything else that is read.
- Wherever one rule sets both a text colour and a background, that pair is at least 4.5:1
  (3:1 for a disabled control).
- The accent is warm (hue 15°–50°) and every surface is cool (hue 220°–290°).
- "Needs you" is at least 120° of hue from the accent and 60° from the error colour; the error
  colour is at least 30° from the accent.
- A background names a signal colour (`--ion` and its shades, `--ok`, `--warn`, `--bad`) only on
  what is selected, active, cited, a status or notice, Send, Approve, the recording chip, a part of
  the core, or one of three small accent marks. Every colour in every background is read for this,
  washes and gradients included; one that cannot be read fails.
- The glow over the page is the accent at 5% or less.
- `--warn` appears only on what waits for you or records you; what is offline or unreachable is
  `--bad`.
- Every colour variable is a six-digit colour in the block at the top of the stylesheet.

## How it is checked

The live app cannot be run here (its dependencies cannot be installed in this environment), so:

- Rules above are tests in `frontend/tests/`, run with `npm --prefix frontend test`.
- The look is checked in the same scratch page as the core rebuild: the real components on
  React 18.3.1 with a stand-in backend, at 1440×900, 1024×768 and 375×812, every stage.
- Layout is compared with the green version at every stage: no element may move.

## My calls, not the user's

- Ice blue for "needs you" (the sketch showed pink). Changing it means `--warn` in the stylesheet,
  the core's `waiting` copy in `render.ts`, and, for a hue outside 152°–271°, the test that keeps
  it apart from the accent and the error colour.
- After the review: a running tool is amber, and faults (offline, unreachable, a block that could
  not be drawn) are red. A `warn` stat stays ice blue.
- Success stays green; errors become a clearer red.
- Text is warm white, secondary text is lavender grey.
- Selected, active and cited things carry a little amber; every other surface is indigo.
- The core's glass body is indigo; the logo becomes bronze.
- The green theme is not kept in the code. A copy of every file as it was before this change is
  kept in the plan's git-ignored workspace until the work is committed.

## Left to the builder

Exact mix percentages for the stray shades; test file layout; small adjustments to the values
above if a screen looks wrong, within the floors.
