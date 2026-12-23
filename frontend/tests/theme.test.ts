import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CORE_BODY, CORE_COLOURS } from '../src/lib/core/render'
import { backgroundsOf, colourOf, contrast, groundOf, hue, hueGap, paintsOf, readStylesheet, rules, variableBlock, variables, withoutVariables } from './stylesheet'

const css = readStylesheet()
const palette = variables(css)

test('every colour in the stylesheet comes from the variables at the top', () => {
  const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|:\s*(?:white|black)\b|[\s,(](?:white|black)[\s,;)]/
  const found = withoutVariables(css)
    .split('\n')
    .flatMap((text, index) => (literal.test(text) ? [`${index + 1}: ${text.trim()}`] : []))
  assert.deepEqual(found, [])
})

test('every variable the stylesheet uses is defined in it', () => {
  const defined = new Set([...css.matchAll(/^\s*--([\w-]+)\s*:/gm)].map((match) => match[1]))
  const used = new Set([...css.matchAll(/var\(--([\w-]+)/g)].map((match) => match[1]))
  assert.deepEqual([...used].filter((name) => !defined.has(name)), [])
})

test('every colour variable is a six-digit colour in the block at the top', () => {
  const odd = Object.entries(variableBlock(css)).filter(([, value]) => !/^#[0-9a-fA-F]{6}$/.test(value))
  assert.deepEqual(odd.map(([name, value]) => `--${name}: ${value}`), [])
  // Below the block a rule may set a size of its own (--orb-size), never a colour.
  const colourful = new RegExp(`color-mix\\(|var\\(--(?:${Object.keys(palette).join('|')})\\)`)
  const own = rules(withoutVariables(css)).flatMap((rule) =>
    Object.entries(rule.declarations)
      .filter(([name, value]) => name.startsWith('--') && colourful.test(value))
      .map(([name]) => `${rule.selector} (line ${rule.line}) defines ${name}`),
  )
  assert.deepEqual(own, [])
})

test('text is readable on every surface', () => {
  const on = (text: string, ground: string) => contrast(colourOf(`var(--${text})`, palette)!, colourOf(`var(--${ground})`, palette)!)
  for (const ground of ['void', 'glass', 'well', 'glass-hi']) {
    assert.ok(on('fg', ground) >= 7, `fg on ${ground}: ${on('fg', ground).toFixed(1)}`)
    for (const text of ['dim', 'ion', 'flare', 'ok', 'warn', 'bad']) {
      assert.ok(on(text, ground) >= 4.5, `${text} on ${ground}: ${on(text, ground).toFixed(1)}`)
    }
  }
  assert.ok(on('on-accent', 'ion') >= 4.5)
})

test('wherever a rule sets both text and background, the text is readable', () => {
  let checked = 0
  for (const rule of rules(css)) {
    const text = colourOf(rule.declarations.color ?? '', palette)
    const ground = colourOf(groundOf(rule), palette)
    if (!text || !ground) continue
    checked += 1
    const floor = rule.selector.includes(':disabled') ? 3 : 4.5
    const ratio = contrast(text, ground)
    assert.ok(ratio >= floor, `${rule.selector} (line ${rule.line}): ${ratio.toFixed(1)}`)
  }
  assert.ok(checked >= 12, `only ${checked} pairs were found`)
})

const colour = (name: string) => colourOf(`var(--${name})`, palette)!
const isCool = (at: number) => at >= 220 && at <= 290

test('the accent is warm and every surface is cool', () => {
  const accent = hue(colour('ion'))!
  assert.ok(accent >= 15 && accent <= 50, `accent hue ${Math.round(accent)}`)
  for (const surface of ['void', 'glass', 'well', 'glass-hi', 'edge']) {
    const at = hue(colour(surface))!
    assert.ok(isCool(at), `${surface} hue ${Math.round(at)}`)
  }
})

test('the colour that asks for you cannot be mistaken for the accent or an error', () => {
  const [accent, asks, error] = ['ion', 'warn', 'bad'].map((name) => hue(colour(name))!)
  assert.ok(hueGap(asks, accent) >= 120, `asks and accent are ${Math.round(hueGap(asks, accent))} apart`)
  assert.ok(hueGap(asks, error) >= 60, `asks and error are ${Math.round(hueGap(asks, error))} apart`)
  assert.ok(hueGap(error, accent) >= 30, `error and accent are ${Math.round(hueGap(error, accent))} apart`)
})

/** The class names a selector mentions: `.voice-control.is-recording .voice-chip` gives all three. */
const classesIn = (selector: string) => [...selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((match) => match[1])

// A signal colour says something: this is Axiom (--ion and its shades), this is fine, this asks
// for you, this is broken. Everything else is built from the surface variables.
const SIGNALS = ['ion', 'ion-deep', 'ion-border', 'flare', 'ok', 'warn', 'bad']
// What may be filled with one. These are whole class names: "inactive" is not "active".
const MARKED = [
  'selected', 'active', 'is-active', // the thing you picked
  'cite', // a citation chip
  'status-badge', 'status-dot', 'connection-notice', // a status, and the notice under it
  'send-button', 'approval-run', // the two buttons that act
  'is-recording', // the live microphone
]
// Accent marks drawn by a pseudo-element: the line on the composer's top edge, the rule beside a
// suggestion, and the sweep over a picture that is being made.
const MARKS = ['.composer::before', '.suggestion-grid button::after', '.suggestion-grid button:nth-child(even)::after', '.scan::after']
// The page itself. The accent may wash over it, at 5% or less.
const PAGE = '.field::before'

/** Whether every element a selector names may be filled with a signal colour. Parts of the core (.orb-…) may. */
const isMarked = (selector: string) =>
  selector.split(',').every((part) => {
    const one = part.trim()
    return MARKS.includes(one) || classesIn(one).some((name) => MARKED.includes(name) || name.startsWith('orb-'))
  })

test('only what is selected, active, cited, a status or an accent mark is filled with a signal colour', () => {
  for (const rule of rules(css)) {
    const where = `${rule.selector} (line ${rule.line})`
    for (const value of backgroundsOf(rule)) {
      // Every colour in the value is read: washes, gradients and the page ground included.
      const { paints, unread } = paintsOf(value, palette)
      assert.equal(unread, '', `${where}: the background "${value}" cannot be read`)
      if (isMarked(rule.selector)) continue
      assert.ok(!/currentColor/i.test(value), `${where} is filled with its text colour`)
      for (const paint of paints) {
        const signal = paint.names.filter((name) => SIGNALS.includes(name))
        if (rule.selector === PAGE && signal.join() === 'ion' && paint.share <= 0.05) continue
        assert.deepEqual(signal, [], `${where} is filled with --${signal[0]}`)
        const at = hue(paint.colour)
        assert.ok(at === null || isCool(at), `${where} has a background of hue ${Math.round(at ?? 0)}`)
      }
    }
  }
})

/** The rule with exactly this selector. */
function ruleFor(selector: string) {
  const found = rules(css).find((candidate) => candidate.selector === selector)
  assert.ok(found, `${selector} is in the stylesheet`)
  return found
}

// Three signals, kept apart: --warn asks for you (an approval, a live microphone), --bad says
// something is broken, and --ion is Axiom itself, including Axiom at work.
test('what is offline or unreachable is drawn in the error colour', () => {
  for (const selector of ['.status-badge.negative', '.connection-notice']) {
    assert.deepEqual(colourOf(ruleFor(selector).declarations.color, palette), colour('bad'), selector)
  }
})

test('in the stylesheet, the colour that asks for you is only on what waits for you or records you', () => {
  const asking = ['presence-waiting', 'phase-waiting', 'approval-run', 'is-recording']
  const pulse = '@keyframes voice-live' // the recording chip's pulse
  const others = rules(css)
    .filter((found) => Object.values(found.declarations).some((value) => value.includes('var(--warn)')))
    .filter((found) => found.inside !== pulse && !classesIn(found.selector).some((name) => asking.includes(name)))
  assert.deepEqual(others.map((found) => `${found.selector} (line ${found.line})`), [])
})

test('in the stylesheet, speaking glows in Axiom’s own colour', () => {
  const glow = ruleFor('.phase-speaking .orb-atmosphere').declarations.background
  assert.ok(glow.includes('var(--ion)'), glow)
  assert.ok(!glow.includes('var(--warn)') && !glow.includes('var(--flare)'), glow)
})

test('the browser chrome is the colour of the page', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.equal(html.match(/name="theme-color" content="(#[0-9a-f]{6})"/)?.[1], palette.void)
})

test("the core is drawn in the stylesheet's colours", () => {
  const drawn = (name: string) => colour(name).join(',')
  assert.equal(CORE_COLOURS.idle, drawn('ion'))
  assert.equal(CORE_COLOURS.thinking, drawn('ion'))
  assert.equal(CORE_COLOURS.working, drawn('ion'))
  assert.equal(CORE_COLOURS.listening, drawn('flare'))
  assert.equal(CORE_COLOURS.speaking, drawn('ion'))
  assert.equal(CORE_COLOURS.waiting, drawn('warn'))
})

test("the core's glass body and its sleeping colour come from the stylesheet too", () => {
  const drawn = (value: string) => colourOf(value, palette)!.join(',')
  assert.deepEqual([...CORE_BODY], [drawn('var(--edge)'), drawn('var(--well)'), drawn('var(--shade)')])
  assert.equal(CORE_COLOURS.offline, drawn('color-mix(in srgb, var(--dim) 67%, var(--edge))'))
})

test('the core is drawn in the colours of its two tables and no others', () => {
  const source = readFileSync(new URL('../src/lib/core/render.ts', import.meta.url), 'utf8')
  const triples = [...source.matchAll(/['"`](\d{1,3},\s?\d{1,3},\s?\d{1,3})['"`]/g)].map((match) => match[1])
  assert.deepEqual(triples.sort(), [...Object.values(CORE_COLOURS), ...CORE_BODY].sort())
  // Every rgba() is built from a table entry, and nothing is written as a hex.
  const loose = /#[0-9a-fA-F]{3,8}\b|\brgba?\((?!\$\{)/
  assert.deepEqual(source.split('\n').flatMap((text, index) => (loose.test(text) ? [`render.ts:${index + 1}`] : [])), [])
})

/** Every TypeScript source under a directory. */
function sources(directory: URL): string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
}

test('no colour is written into a component', () => {
  // The canvas cannot read the stylesheet, so the core's drawing keeps its own copies (test above).
  const literal = /#[0-9a-fA-F]{6}\b|\brgba?\(/
  const found = sources(new URL('../src', import.meta.url))
    .filter((file) => !file.endsWith(join('lib', 'core', 'render.ts')))
    .flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((text, index) => (literal.test(text) ? [`${file.split('/src/').pop()}:${index + 1}`] : [])),
    )
  assert.deepEqual(found, [])
})

test('in components, the colour that asks for you marks an approval, a step waiting for one, and a figure to take care with', () => {
  const uses = sources(new URL('../src', import.meta.url)).flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((text, index) => (/\b[a-z]+-warn\b/.test(text) ? [{ file: file.split('/src/').pop()!, line: index + 1, text }] : [])),
  )
  // The approval card, "waiting for you" on the turn, a tool step, and the tone the model may give a stat.
  const allowed = ['components/ApprovalCard.tsx', 'components/TurnView.tsx', 'components/ToolStep.tsx', 'components/answer/blocks.tsx']
  assert.deepEqual([...new Set(uses.map((use) => use.file))].filter((file) => !allowed.includes(file)), [])
  // A tool step asks for you only while it waits for an approval. While it runs it is Axiom at work.
  for (const use of uses.filter((found) => found.file === 'components/ToolStep.tsx')) {
    assert.match(use.text, /waiting \?/, `ToolStep.tsx:${use.line} uses the asking colour whether or not the step is waiting`)
  }
})

test('in components, only a few small marks are filled with a signal colour', () => {
  const fill = /\b(?:bg|from|via|to)-(?:ion-deep|ion|flare|ok|warn|bad)\b|\b(?:bg|from|via|to)-\[[^\]]*\]|background(?:Color|Image)?\s*:/g
  const fills: Record<string, string[]> = {}
  for (const file of sources(new URL('../src', import.meta.url))) {
    const found = [...readFileSync(file, 'utf8').matchAll(fill)].map((match) => match[0])
    if (found.length > 0) fills[file.split('/src/').pop()!] = found.sort()
  }
  assert.deepEqual(fills, {
    'components/ApprovalCard.tsx': ['bg-warn'], // the dot beside "approval needed"
    'components/MissionLog.tsx': ['bg-bad', 'bg-ion'], // one dot for each tool call
    'components/answer/DataTable.tsx': ['bg-flare', 'bg-ion'], // the bar that marks a range
  })
})

test('the voice replies switch is the microphone chip’s twin: the same rules give both their size and their colours', () => {
  const twins = rules(css).filter((rule) => rule.selector.includes('.replies-control') && rule.selector.includes('.voice-chip'))
  const given = Object.assign({}, ...twins.filter((rule) => !rule.inside && !/:hover|\.off|svg/.test(rule.selector)).map((rule) => rule.declarations))
  assert.deepEqual([given.width, given.height], ['30px', '30px'])
  assert.ok(given.border && given.background && given.color, JSON.stringify(given))
  // On a narrow screen both shrink together, so the row of buttons is no wider for it.
  const narrow = twins.find((rule) => rule.inside.includes('@media') && rule.declarations.width)
  assert.deepEqual([narrow?.declarations.width, narrow?.declarations.height], ['27px', '27px'])
})

// ---------- pictures in the message box and in a message ----------

test('the paperclip is the loudspeaker’s twin too: the same rules size and colour it, here and on a narrow screen', () => {
  const twins = rules(css).filter((rule) => rule.selector.includes('.attach-control') && rule.selector.includes('.voice-chip'))
  const given = Object.assign({}, ...twins.filter((rule) => !rule.inside && !/:hover|\.off|svg/.test(rule.selector)).map((rule) => rule.declarations))
  assert.deepEqual([given.width, given.height], ['30px', '30px'])
  assert.ok(given.border && given.background && given.color, JSON.stringify(given))
  const narrow = twins.find((rule) => rule.inside.includes('@media') && rule.declarations.width)
  assert.deepEqual([narrow?.declarations.width, narrow?.declarations.height], ['27px', '27px'])
})

test('a paperclip that is off is greyed like the loudspeaker that is silent', () => {
  const off = rules(css).find((rule) => rule.selector.includes('.attach-control.is-off') && rule.selector.includes('.replies-control.is-silent'))
  assert.ok(off, 'one rule greys both')
  assert.equal(off.declarations.color, 'var(--dim)')
})

test('pictures waiting in the message box sit in one row that scrolls sideways, so the box grows by one row and no more', () => {
  const strip = ruleFor('.picture-strip').declarations
  assert.equal(strip.display, 'flex')
  assert.equal(strip['overflow-x'], 'auto')
  assert.ok(!('flex-wrap' in strip), 'a second row would push the messages up')
  const picture = ruleFor('.picture-strip img').declarations
  assert.deepEqual([picture.width, picture.height], ['56px', '56px'])
  assert.equal(ruleFor('.picture-strip li').declarations['flex-shrink'], '0')
})

test('the focus ring of a waiting picture’s ✕ stays inside the row, which cuts off whatever reaches past its edge', () => {
  const ring = rules(css).find((rule) => rule.selector === ':focus-visible' && !rule.inside)?.declarations ?? {}
  const own = ruleFor('.picture-strip button:focus-visible').declarations
  const reach = parseFloat(own['outline-offset'] ?? ring['outline-offset']) + parseFloat((own.outline ?? ring.outline).match(/(-?[\d.]+)px/)![1])
  // With the mouse's 20px ✕ and with a fingertip's 28px one: the room the row's padding leaves
  // above and to the right of the ✕, which sits out on its picture's corner.
  for (const inside of ['', ...new Set(rules(css).filter((rule) => rule.selector === '.picture-strip button' && rule.inside).map((rule) => rule.inside))]) {
    const strip = rules(css).filter((rule) => rule.selector === '.picture-strip' && (rule.inside === '' || rule.inside === inside)).reduce((all, rule) => ({ ...all, ...rule.declarations }), {} as Record<string, string>)
    const button = rules(css).filter((rule) => rule.selector === '.picture-strip button' && (rule.inside === '' || rule.inside === inside)).reduce((all, rule) => ({ ...all, ...rule.declarations }), {} as Record<string, string>)
    const [top, right = top] = strip.padding.split(/\s+/).map(parseFloat)
    assert.ok(reach <= top + parseFloat(button.top), `${inside || 'by default'}: the ring reaches ${reach}px above the ✕, the row leaves ${top + parseFloat(button.top)}px`)
    assert.ok(reach <= right + parseFloat(button.right), `${inside || 'by default'}: the ring reaches ${reach}px right of the ✕, the row leaves ${right + parseFloat(button.right)}px`)
  }
})

test('a picture in a message is a square thumbnail of a set size, so nothing moves when it loads, however many there are', () => {
  const picture = ruleFor('.user-picture img').declarations
  assert.deepEqual([picture.width, picture.height], ['120px', '120px'])
  assert.equal(picture['object-fit'], 'cover')
  // A width that waits for the picture (auto, with a least and a most) is what moved the row.
  assert.ok(!('max-width' in picture) && !('min-width' in picture), JSON.stringify(picture))
})

test('the line for a picture that is gone fills the square its thumbnail had', () => {
  const gone = ruleFor('.user-picture.is-gone').declarations
  // 120px and the 1px border on each side.
  assert.deepEqual([gone.width, gone.height], ['122px', '122px'])
})

test('a quote in an answer is set apart from Axiom’s own words, as the note about pictures it could not be shown is', () => {
  const quote = ruleFor('.answer blockquote').declarations
  assert.match(quote['border-left'] ?? '', /^2px solid var\(--/)
  assert.equal(quote.color, 'var(--dim)')
  assert.ok(quote['padding-left'], 'the words stand clear of the rule')
})

test('under its pictures, a message’s words keep their own width at the right edge, however wide the row above', () => {
  const words = ruleFor('.user-pictures + .user-message-body').declarations
  assert.equal(words.width, 'fit-content')
  assert.equal(words['margin-left'], 'auto')
})

test('the End button is a neutral control, never the colour of the live microphone', () => {
  const own = rules(css).filter((rule) => rule.selector.includes('.end-control'))
  const base = own.find((rule) => rule.selector.trim() === '.end-control' && !rule.inside)
  assert.ok(base, 'there is a rule for .end-control')
  assert.equal(base.declarations.height, '30px', 'as tall as the buttons beside it, so the row is no taller for it')
  assert.match(base.declarations.border, /var\(--edge\)/)
  const colours = own.flatMap((rule) => Object.values(rule.declarations)).join(' ')
  assert.equal(colours.includes('--warn'), false, 'ice blue means the microphone is live')
  const pointed = own.find((rule) => /:hover/.test(rule.selector))
  assert.match(pointed?.declarations['border-color'] ?? '', /var\(--ion\)/, 'amber when pointed at')
})

test('on a narrow screen the End button is its icon alone, the size of the buttons beside it', () => {
  const narrow = rules(css).filter((rule) => rule.selector.includes('.end-control') && rule.inside.includes('max-width:620px'))
  const button = narrow.find((rule) => rule.selector.trim() === '.end-control')
  assert.deepEqual([button?.declarations.width, button?.declarations.height], ['27px', '27px'])
  const label = narrow.find((rule) => rule.selector.trim() === '.end-control span')
  assert.equal(label?.declarations.display, 'none')
})
