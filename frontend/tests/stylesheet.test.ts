import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colourOf, contrast, groundOf, hue, hueGap, paintsOf, rules, variableBlock, variables, withoutVariables } from './stylesheet'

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

test('rules reads a rule written on one line and a selector list spread over several', () => {
  const css = '.a { color: var(--dim); }\n.b,\n.c {\n  color: var(--fg);\n}\n'
  const found = rules(css)
  assert.deepEqual(found.map((rule) => rule.selector), ['.a', '.b, .c'])
  assert.deepEqual(found[0].declarations, { color: 'var(--dim)' })
  assert.equal(found[1].line, 3)
})

test('rules says which blocks a rule sits inside', () => {
  const css = '.a { color: var(--dim); }\n@keyframes pulse {\n  from { opacity: 0; }\n}\n@media (max-width: 620px) {\n  .b {\n    color: var(--fg);\n  }\n}\n'
  assert.deepEqual(
    rules(css).map((rule) => [rule.selector, rule.inside]),
    [['.a', ''], ['from', '@keyframes pulse'], ['.b', '@media (max-width: 620px)']],
  )
})

test('rules is not fooled by a comment that runs over several lines', () => {
  const css = '/* The panel opens when a file is selected,\n   and closes with Escape. */\n.a {\n  color: var(--fg); /* text */\n}\n'
  assert.deepEqual(rules(css).map((rule) => [rule.selector, rule.line]), [['.a', 3]])
  assert.deepEqual(rules(css)[0].declarations, { color: 'var(--fg)' })
})

test('groundOf is the background the browser ends up with: the later declaration wins', () => {
  const css = '.a {\n  background-color: var(--glass);\n  color: var(--fg);\n  background: var(--well);\n}\n.b {\n  background: var(--well);\n  background-color: var(--glass);\n}\n.c { color: var(--fg); }\n'
  const [a, b, c] = rules(css)
  assert.equal(groundOf(a), 'var(--well)')
  assert.equal(groundOf(b), 'var(--glass)')
  assert.equal(groundOf(c), '')
})

test('paintsOf reads every colour in a background: opaque ones, washes, and each stop of a gradient', () => {
  const palette = { a: '#000000', b: '#ffffff', c: '#ff0000' }
  assert.deepEqual(paintsOf('var(--c)', palette), { paints: [{ colour: [255, 0, 0], share: 1, names: ['c'] }], unread: '' })
  assert.deepEqual(paintsOf('color-mix(in srgb, var(--c) 10%, transparent)', palette).paints, [{ colour: [255, 0, 0], share: 0.1, names: ['c'] }])
  assert.deepEqual(paintsOf('color-mix(in srgb, transparent 75%, var(--c))', palette).paints, [{ colour: [255, 0, 0], share: 0.25, names: ['c'] }])
  const page = paintsOf(
    'radial-gradient(ellipse at 48% -15%,color-mix(in srgb, var(--c) 4%, transparent),transparent 58%),linear-gradient(135deg,color-mix(in srgb, var(--b) 20%, var(--a)),var(--a) 70%)',
    palette,
  )
  assert.equal(page.unread, '')
  assert.deepEqual(
    page.paints.map((paint) => [paint.colour, paint.share, paint.names]),
    [[[255, 0, 0], 0.04, ['c']], [[51, 51, 51], 1, ['b', 'a']], [[0, 0, 0], 1, ['a']]],
  )
  for (const empty of ['transparent', 'none', 'currentColor']) assert.deepEqual(paintsOf(empty, palette), { paints: [], unread: '' })
})

test('paintsOf says what it could not read instead of skipping it', () => {
  const palette = { a: '#000000' }
  for (const value of ['var(--missing)', 'goldenrod', 'oklch(60% 0.15 70)', 'linear-gradient(var(--a), url(x.png))', 'color-mix(in oklab, var(--a) 10%, var(--a))']) {
    assert.notEqual(paintsOf(value, palette).unread, '', value)
  }
})

test('variableBlock lists everything the block at the top defines, whatever its value', () => {
  const css = ':root {\n  /* the theme */\n  --void: #0a0811; /* the page */\n  --lit: color-mix(in srgb, var(--ion) 13%, var(--void));\n  color-scheme: dark;\n}\n.a { --orb-size: 72px; }\n'
  assert.deepEqual(variableBlock(css), { void: '#0a0811', lit: 'color-mix(in srgb, var(--ion) 13%, var(--void))' })
})
