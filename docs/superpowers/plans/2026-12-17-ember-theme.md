# Ember Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recolour Axiom as Ember (warm amber on cool indigo) with every colour coming from one block of variables.

**Architecture:** First fold the ~50 shades written directly into `index.css` into mixes of the existing variables, with no intended change to the look. Then change the variables' values to Ember. Then bring the two places outside the stylesheet that hold colours (the core's canvas drawing and the logo) into line, and pin all of it with tests that read the stylesheet.

**Tech Stack:** CSS custom properties and `color-mix(in srgb, …)` (already used in this stylesheet), React 18.3.1, Node's built-in test runner on the TypeScript sources.

**Spec:** `docs/superpowers/specs/2026-12-17-ember-theme-design.md`

## Global Constraints

- Colour only. No change to layout, sizes, type, wording or motion; no element may move.
- No theme switcher, no second theme in the code, no new dependency.
- Surfaces are cool indigo (hue 220°–290°); the accent is warm (hue 15°–50°). Only things that are selected, active or cited carry the accent as a background.
- Message text stays `--fg` on indigo. Amber is for accents only.
- Text on any surface: `--fg` at least 7:1; anything else that is read at least 4.5:1; a disabled control at least 3:1.
- `--warn` ("in flight / needs you") is at least 120° of hue from `--ion`, at least 60° from `--bad`; `--bad` is at least 30° from `--ion`.
- Variable names stay as they are (`--ion`, `--flare`, …). One new variable: `--shade`.
- Mixes are `color-mix(in srgb, var(--a) N%, var(--b))` or `… , transparent)`. No colour literal outside the variable block.
- Test command for the whole suite: `npm --prefix frontend test`.
- Nothing is committed unless the user asks. The work stays in the main checkout.

## Review Focus

1. A replaced shade names a variable that does not exist, so the browser drops the declaration and the element shows through — expected: every `var(--x)` in the stylesheet is defined. Pinned in Task 2.
2. A surface was classified wrongly and a panel turns amber-brown — expected: only selected, active, cited and status elements have a warm background. Pinned in Task 3.
3. Text on a tinted fill (badges, the approve button, the recording chip, a disabled send button) loses contrast under the new values — expected: the floors above. Pinned in Task 2.
4. The stylesheet changes and the core's canvas colours or the browser chrome colour do not follow — expected: they are equal. Pinned in Tasks 3 and 4.
5. States the screen walk does not reach (an active session row, a citation chip and its hover, the data table's bars, the range track, an error alert, the light behind the core while waiting and listening, the core's CSS stand-in) look wrong — expected: each reads as Ember and nothing is brown that should be indigo. Not testable in Node; looked at one by one in Task 5.

---

### Task 1: Stylesheet helpers for tests

**Files:**
- Create: `frontend/tests/stylesheet.ts`
- Test: `frontend/tests/stylesheet.test.ts`

**Interfaces:**
- Produces (all exported from `frontend/tests/stylesheet.ts`):
  - `type Rgb = [number, number, number]`
  - `type Rule = { selector: string; line: number; declarations: Record<string, string> }`
  - `readStylesheet(): string` — the text of `frontend/src/index.css`
  - `variables(css: string): Record<string, string>` — name without dashes → value, for every `--name: #rrggbb;` in the first `:root { … }` block
  - `withoutVariables(css: string): string` — the stylesheet with that block's contents blanked, line numbers unchanged
  - `rules(css: string): Rule[]` — every `selector { … }` whose body holds declarations, innermost blocks only; `line` is the line the selector ends on
  - `colourOf(value: string, palette: Record<string, string>): Rgb | null` — reads `#rrggbb`, `var(--name)`, and `color-mix(in srgb, A N%, B)` where A and B are either of the first two; `null` for anything else, including a mix with `transparent`
  - `contrast(a: Rgb, b: Rgb): number` — WCAG 2 contrast ratio
  - `hue(colour: Rgb): number | null` — degrees 0–360; `null` when the channels are within 2 of each other
  - `hueGap(a: number, b: number): number` — the smaller angle between two hues, 0–180

- [ ] **Step 1: Write the failing tests**

```ts
test('contrast is 21 for black on white and 1 for a colour on itself', () => {
  assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21)
  assert.equal(contrast([40, 90, 200], [40, 90, 200]), 1)
})
test('hue reads the colour wheel and gives nothing for a grey', () => {
  assert.equal(hue([255, 0, 0]), 0)
  assert.equal(hue([0, 255, 0]), 120)
  assert.equal(hue([0, 0, 255]), 240)
  assert.equal(hue([128, 129, 127]), null)
  assert.equal(hueGap(350, 20), 30)
})
test('variables reads the block at the top and nothing below it', () => {
  const css = ':root {\n  --void: #0a0811;\n  --ion: #ffb561;\n  color-scheme: dark;\n}\n.a {\n  --orb-size: 72px;\n  color: #123456;\n}\n'
  assert.deepEqual(variables(css), { void: '#0a0811', ion: '#ffb561' })
  assert.ok(!withoutVariables(css).includes('#0a0811'))
  assert.ok(withoutVariables(css).includes('#123456'))
  assert.equal(withoutVariables(css).split('\n').length, css.split('\n').length)
})
test('colourOf follows variables and mixes, and refuses what it cannot read', () => {
  const palette = { a: '#000000', b: '#ffffff' }
  assert.deepEqual(colourOf('#102030', palette), [16, 32, 48])
  assert.deepEqual(colourOf('var(--b)', palette), [255, 255, 255])
  assert.deepEqual(colourOf('color-mix(in srgb, var(--b) 20%, var(--a))', palette), [51, 51, 51])
  assert.equal(colourOf('color-mix(in srgb, var(--b) 20%, transparent)', palette), null)
  assert.equal(colourOf('var(--missing)', palette), null)
  assert.equal(colourOf('linear-gradient(var(--a), var(--b))', palette), null)
})
test('rules finds declarations inside nested blocks', () => {
  const css = '.a {\n  color: var(--fg);\n  background: var(--well);\n}\n@media (max-width: 620px) {\n  .b:disabled {\n    color: #111111;\n  }\n}\n'
  const found = rules(css)
  assert.deepEqual(found.map((rule) => rule.selector), ['.a', '.b:disabled'])
  assert.deepEqual(found[0].declarations, { color: 'var(--fg)', background: 'var(--well)' })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd frontend && node --import ./tests/resolve.mjs --test tests/stylesheet.test.ts`
Expected: FAIL — the module `./stylesheet` does not exist.

- [ ] **Step 3: Implement `frontend/tests/stylesheet.ts`** with the signatures above. `rules` walks the file line by line with a stack of open selectors; a one-line rule (`.a { color: red; }`) is read from that line.

- [ ] **Step 4: Run to verify it passes**

Run: the same command. Expected: 5 pass.

---

### Task 2: Every colour comes from the variables

**Files:**
- Modify: `frontend/src/index.css` (51 colour literals outside the variable block, and the block itself: add `--shade`)
- Test: `frontend/tests/theme.test.ts` (create)

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: a stylesheet in which the only colour literals are the values in the `:root` block; a new variable `--shade` (`#000000` in this task).

- [ ] **Step 1: Write the tests**

```ts
const css = readStylesheet()
const palette = variables(css)

test('every colour in the stylesheet comes from the variables at the top', () => {
  const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|:\s*(?:white|black)\b|[\s,(](?:white|black)[\s,;)]/
  const found = withoutVariables(css).split('\n').flatMap((text, index) => (literal.test(text) ? [`${index + 1}: ${text.trim()}`] : []))
  assert.deepEqual(found, [])
})
test('every variable the stylesheet uses is defined in it', () => {
  const defined = new Set([...css.matchAll(/^\s*--([\w-]+)\s*:/gm)].map((match) => match[1]))
  const missing = [...new Set([...css.matchAll(/var\(--([\w-]+)/g)].map((match) => match[1]))].filter((name) => !defined.has(name))
  assert.deepEqual(missing, [])
})
test('text is readable on every surface', () => {
  const on = (text: string, ground: string) => contrast(colourOf(`var(--${text})`, palette)!, colourOf(`var(--${ground})`, palette)!)
  for (const ground of ['void', 'glass', 'well', 'glass-hi']) {
    assert.ok(on('fg', ground) >= 7, `fg on ${ground}`)
    for (const text of ['dim', 'ion', 'flare', 'ok', 'warn', 'bad']) assert.ok(on(text, ground) >= 4.5, `${text} on ${ground}`)
  }
  assert.ok(on('on-accent', 'ion') >= 4.5)
  assert.ok(on('warn', 'warning-fill') >= 4.5)
})
test('wherever a rule sets both text and background, the text is readable', () => {
  let checked = 0
  for (const rule of rules(css)) {
    const text = colourOf(rule.declarations.color ?? '', palette)
    const ground = colourOf(rule.declarations['background-color'] ?? rule.declarations.background ?? '', palette)
    if (!text || !ground) continue
    checked += 1
    const floor = rule.selector.includes(':disabled') ? 3 : 4.5
    assert.ok(contrast(text, ground) >= floor, `${rule.selector} (line ${rule.line}): ${contrast(text, ground).toFixed(1)}`)
  }
  assert.ok(checked >= 12, `only ${checked} pairs were found`)
})
```

- [ ] **Step 2: Run to verify the first fails for the right reason**

Run: `cd frontend && node --import ./tests/resolve.mjs --test tests/theme.test.ts`
Expected: "every colour…" FAILS listing 47 lines; the other three PASS (they guard what already holds).

- [ ] **Step 3: Replace each literal.** The table of replacements (line, old value, new value, what it colours) is the fold map kept with the plan's workspace. Rules: a surface is a mix of `--edge` into `--void`, or the nearest of `--glass` / `--well` / `--glass-hi` / `--edge` when within a few levels; a selected, active or cited element is a mix of `--ion` into `--void`; text shades are mixes of `--dim` and `--fg`; glows are a variable mixed with `transparent` at the old alpha; anything darker than the page mixes in `--shade`.

- [ ] **Step 4: Run.** Expected: "every colour…" PASSES; "every variable the stylesheet uses is defined in it" now FAILS with `['shade']`.

- [ ] **Step 5: Add `--shade: #000000;` to the variable block.** Run again. Expected: 4 pass.

- [ ] **Step 6: Run the whole suite.** Run: `npm --prefix frontend test`. Expected: all pass, 0 fail.

---

### Task 3: The Ember values

**Files:**
- Modify: `frontend/src/index.css` (the variable block only), `frontend/index.html` (the `theme-color` meta)
- Test: `frontend/tests/theme.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: the variable values in the spec's palette table.

- [ ] **Step 1: Write the failing tests**

```ts
const colour = (name: string) => colourOf(`var(--${name})`, palette)!

test('the accent is warm and every surface is cool', () => {
  const accent = hue(colour('ion'))!
  assert.ok(accent >= 15 && accent <= 50, `accent hue ${accent}`)
  for (const surface of ['void', 'glass', 'well', 'glass-hi', 'edge']) {
    const at = hue(colour(surface))!
    assert.ok(at >= 220 && at <= 290, `${surface} hue ${at}`)
  }
})
test('the colour that asks for you cannot be mistaken for the accent or an error', () => {
  const [accent, asks, error] = ['ion', 'warn', 'bad'].map((name) => hue(colour(name))!)
  assert.ok(hueGap(asks, accent) >= 120)
  assert.ok(hueGap(asks, error) >= 60)
  assert.ok(hueGap(error, accent) >= 30)
})
test('only things that are selected, active, cited or a status carry a warm background', () => {
  const allowed = /selected|active|\.cite|status-badge|send-button|approval-run|orb-|bg-|range-|recording/
  for (const rule of rules(css)) {
    const ground = colourOf(rule.declarations['background-color'] ?? rule.declarations.background ?? '', palette)
    const at = ground && hue(ground)
    if (at === null || at === undefined || (at >= 220 && at <= 290)) continue
    assert.match(rule.selector, allowed, `${rule.selector} (line ${rule.line}) has a background of hue ${Math.round(at)}`)
  }
})
test('the browser chrome is the colour of the page', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.equal(html.match(/name="theme-color" content="(#[0-9a-f]{6})"/)?.[1], palette.void)
})
```

- [ ] **Step 2: Run.** Expected: the first three FAIL (accent hue about 139; ask/accent gap about 101; `body` or the first surface has a green background); the fourth PASSES.

- [ ] **Step 3: Set the variable block to the spec's palette table.** Run. Expected: the first three PASS, the fourth FAILS (`#090c0a` is not `#0a0811`).

- [ ] **Step 4: Set `theme-color` in `frontend/index.html` to the value of `--void`.** Run. Expected: all pass, including Task 2's four.

- [ ] **Step 5: Run the whole suite.** Expected: the only failures, if any, are in `tests/render.test.ts` and are about the core's colours; none are expected.

---

### Task 4: The core and the logo

**Files:**
- Modify: `frontend/src/lib/core/render.ts` (`CORE_COLOURS`, the three body gradient stops), `frontend/src/components/Brand.tsx`
- Test: `frontend/tests/theme.test.ts`

**Interfaces:**
- Consumes: `CORE_COLOURS: Record<CorePhase, string>` from `frontend/src/lib/core/render.ts` (each value `"r,g,b"`), and Tasks 1–3.
- Produces: `CORE_COLOURS` with idle, thinking and working equal to `--ion`, listening equal to `--flare`, waiting equal to `--warn`, offline `128,120,148`; an indigo glass body; a logo whose colours are `var(--…)` and `color-mix(…)` set through `style`.

- [ ] **Step 1: Write the failing tests**

```ts
test("the core is drawn in the stylesheet's colours", () => {
  const drawn = (name: string) => colour(name).join(',')
  assert.equal(CORE_COLOURS.idle, drawn('ion'))
  assert.equal(CORE_COLOURS.thinking, drawn('ion'))
  assert.equal(CORE_COLOURS.working, drawn('ion'))
  assert.equal(CORE_COLOURS.listening, drawn('flare'))
  assert.equal(CORE_COLOURS.waiting, drawn('warn'))
})
test('no colour is written into a component', () => {
  const found = sources('../src').filter((file) => !file.endsWith('lib/core/render.ts'))
    .flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((text, index) => (/#[0-9a-fA-F]{6}\b|\brgba?\(/.test(text) ? [`${file}:${index + 1}`] : [])))
  assert.deepEqual(found, [])
})
```

`sources(directory)` lists every `.ts` and `.tsx` file under a directory, recursively; it lives in the test file.

- [ ] **Step 2: Run.** Expected: both FAIL (the core is still green; `Brand.tsx` holds six literals).

- [ ] **Step 3: Set `CORE_COLOURS` and the body stops** (`rgba(52,42,84,.68)`, `rgba(20,15,36,.85)`, `rgba(6,4,12,.9)`). Run `tests/render.test.ts` too. Expected: "the core is drawn…" PASSES; `render.test.ts` passes unchanged.

- [ ] **Step 4: Rebuild the logo's gradient from variables**, each stop set with `style={{ stopColor: … }}`: dark bronze, pale highlight, mid amber, light, dark bronze, in the same positions; the small stroke is `var(--ion)`. Run. Expected: both pass.

- [ ] **Step 5: Run the whole suite.** Expected: all pass, 0 fail.

---

### Task 5: Look at every screen

**Files:**
- Modify: only what a screen shows to be wrong, within the Global Constraints.

**Interfaces:**
- Consumes: the scratch page from the core rebuild (the real components on React 18.3.1 with a stand-in backend) and a copy of the sources as they were before this plan.

- [ ] **Step 1: Layout has not moved.** At 1440×900, 1440×900 with the details panel, 1024×768 and 375×812, walk the stages (empty, thinking, tool, approval, done) and compare every measured rectangle with the saved measurements. Expected: the same PASS counts as before this plan (80, 80, 80, 88) and 0 FAIL.

- [ ] **Step 2: Each stage reads as Ember.** Screenshot empty, thinking, tool running, approval, answer landed, long turn, listening, offline at 1440×900 and empty, working at 375×812. Expected: indigo surfaces, amber accents, ice-blue "in flight / needs you", no brown panel, message text warm white.

- [ ] **Step 3: The states the walk does not reach** (Review Focus 5), one by one, in the gallery page or by forcing the state.

- [ ] **Step 4: Run the whole suite and the type check.** Expected: all pass; 0 type errors.

---

## Amendments after the final review

The tasks above were executed as written. One review of the whole change followed, and one fix
pass. Where the code now differs from this plan, the spec (amended at the same time) is the
authority:

- **Global Constraints.** `--warn` now means "asks for you" only; a running tool is `--ion` and
  faults are `--bad`. `--warning-fill` was removed, so "variable names stay as they are" holds for
  every name but that one.
- **Task 3.** The test "only things that are selected, active, cited or a status carry a warm
  background" is replaced by "only what is selected, active, cited, a status or an accent mark is
  filled with a signal colour". It goes by the variables a background names, on whole class names,
  and reads every colour in every background. Three tests were added beside it: the variable block
  holds only six-digit colours, components fill only a few listed marks with a signal colour, and
  the two tests that keep `--warn` to what waits for you.
- **Task 4.** `CORE_COLOURS.offline` is `128,121,146` (`--dim` mixed 67% into `--edge`), and the
  glass body is a second table, `CORE_BODY`: `--edge`, `--well`, `--shade`. Both are pinned.
- **`tests/stylesheet.ts`.** Comments are removed before rules are read, a repeated declaration
  takes its later place, and `paintsOf`, `groundOf`, `backgroundsOf` and `variableBlock` were added.
