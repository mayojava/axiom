// Reads the app's stylesheet for the theme tests: its colour variables, its rules, and the
// colours those rules name. It understands the way index.css is written (one declaration per
// line, or a whole rule on one line), not CSS in general.
import { readFileSync } from 'node:fs'

export type Rgb = [number, number, number]
/** `inside` names the blocks around the rule, outermost first (`@media …`, `@keyframes …`); '' at the top level. */
export type Rule = { selector: string; line: number; inside: string; declarations: Record<string, string> }
/** One colour a background paints with. `share` is how much of it shows: 1 when opaque, 0.04 for a 4% wash. */
export type Paint = { colour: Rgb; share: number; names: string[] }

export function readStylesheet(): string {
  return readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
}

const ROOT = /:root\s*\{([^}]*)\}/

/** The text with every comment blanked out. Every line keeps its number. */
function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
}

/** Everything the block at the top defines: each name without its dashes, and its value as written. */
export function variableBlock(css: string): Record<string, string> {
  const block = withoutComments(css).match(ROOT)?.[1] ?? ''
  const found = [...block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)]
  return Object.fromEntries(found.map((match) => [match[1], match[2].trim()]))
}

/** The colour variables in that block: the ones written as six-digit colours, in lower case. */
export function variables(css: string): Record<string, string> {
  const colours = Object.entries(variableBlock(css)).filter(([, value]) => /^#[0-9a-fA-F]{6}$/.test(value))
  return Object.fromEntries(colours.map(([name, value]) => [name, value.toLowerCase()]))
}

/** The stylesheet with that block blanked out. Every other line keeps its number. */
export function withoutVariables(css: string): string {
  return css.replace(ROOT, (block) => block.replace(/[^\n]/g, ' '))
}

/** Adds a block's declarations. A repeated property moves to the end, the order the browser applies them in. */
function declare(into: Record<string, string>, body: string): void {
  for (const part of body.split(';')) {
    const declaration = part.trim().match(/^([\w-]+)\s*:\s*(.+)$/)
    if (!declaration) continue
    delete into[declaration[1]]
    into[declaration[1]] = declaration[2].trim()
  }
}

/** Every rule that holds declarations, innermost blocks only. `line` is where its selector ends. */
export function rules(css: string): Rule[] {
  const found: Rule[] = []
  const open: Rule[] = []
  let selector = ''
  const around = () => open.map((block) => block.selector).join(' / ')

  withoutComments(css)
    .split('\n')
    .forEach((raw, index) => {
      const text = raw.trim()
      if (!text) return

      const whole = text.match(/^([^{}]+)\{([^{}]*)\}$/)
      if (whole) {
        const rule: Rule = { selector: `${selector}${whole[1].trim()}`, line: index + 1, inside: around(), declarations: {} }
        declare(rule.declarations, whole[2])
        found.push(rule)
        selector = ''
      } else if (text.endsWith('{')) {
        open.push({ selector: `${selector}${text.slice(0, -1).trim()}`, line: index + 1, inside: around(), declarations: {} })
        selector = ''
      } else if (text === '}') {
        const closed = open.pop()
        if (closed && Object.keys(closed.declarations).length > 0) found.push(closed)
      } else if (text.endsWith(',')) {
        selector += `${text} ` // one line of a selector list
      } else {
        const inside = open[open.length - 1]
        if (inside) declare(inside.declarations, text)
      }
    })

  return found.sort((a, b) => a.line - b.line)
}

/** The background a rule ends up with: `background` or `background-color`, whichever it declares later. '' if neither. */
export function groundOf(rule: Rule): string {
  const last = Object.keys(rule.declarations)
    .filter((name) => name === 'background' || name === 'background-color')
    .pop()
  return last ? rule.declarations[last] : ''
}

/** Every background a rule declares, whichever of them the browser ends up showing. */
export function backgroundsOf(rule: Rule): string[] {
  return ['background', 'background-color', 'background-image'].flatMap((name) => rule.declarations[name] ?? [])
}

function plain(value: string, palette: Record<string, string>): Rgb | null {
  const text = value.trim()
  const hex = text.match(/^#([0-9a-fA-F]{6})$/)
  if (hex) return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16)) as Rgb
  const named = text.match(/^var\(--([\w-]+)\)$/)
  const held = named ? palette[named[1]] : undefined
  return held && /^#[0-9a-fA-F]{6}$/.test(held) ? plain(held, palette) : null
}

const blend = (first: Rgb, second: Rgb, share: number) =>
  first.map((channel, at) => Math.round(channel * share + second[at] * (1 - share))) as Rgb

/**
 * The opaque colour a value stands for: a hex, a variable, or a mix of two of those in sRGB.
 * Anything else (a gradient, a mix with `transparent`, a variable that is not defined) is null.
 */
export function colourOf(value: string, palette: Record<string, string>): Rgb | null {
  const direct = plain(value, palette)
  if (direct) return direct
  const mix = value.trim().match(/^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+?)\)$/)
  if (!mix) return null
  const first = plain(mix[1], palette)
  const second = plain(mix[3], palette)
  if (!first || !second) return null
  return blend(first, second, Number(mix[2]) / 100)
}

const TERM = String.raw`(var\(--[\w-]+\)|#[0-9a-fA-F]{6}|transparent)`
const MIX = new RegExp(String.raw`color-mix\(in srgb,\s*${TERM}\s+([\d.]+)%\s*,\s*${TERM}\s*\)`, 'g')
// What is left of a background once its colours are taken out: a gradient's shape, direction and stops.
const SCAFFOLD =
  /(?:radial|linear|conic)-gradient|\b(?:ellipse|circle|at|to|from|left|right|top|bottom|center)\b|-?(?:\d+\.?\d*|\.\d+)(?:%|deg|px)?|[(),\s]/g

/**
 * Every colour a background paints with: a plain colour, a wash (a mix with `transparent`), and
 * each stop of a gradient. `unread` is whatever it could not make sense of, '' when it read it all.
 */
export function paintsOf(value: string, palette: Record<string, string>): { paints: Paint[]; unread: string } {
  const paints: Paint[] = []
  const names = (...terms: string[]) => terms.flatMap((term) => term.match(/^var\(--([\w-]+)\)$/)?.[1] ?? [])

  const afterMixes = value.replace(MIX, (whole: string, first: string, percent: string, second: string) => {
    const share = Number(percent) / 100
    if (first === 'transparent' && second === 'transparent') return ''
    const [a, b] = [plain(first, palette), plain(second, palette)]
    if (second === 'transparent' && a) paints.push({ colour: a, share, names: names(first) })
    else if (first === 'transparent' && b) paints.push({ colour: b, share: 1 - share, names: names(second) })
    else if (a && b) paints.push({ colour: blend(a, b, share), share: 1, names: names(first, second) })
    else return whole
    return ''
  })

  const afterColours = afterMixes.replace(/var\(--[\w-]+\)|#[0-9a-fA-F]{6}\b/g, (term) => {
    const colour = plain(term, palette)
    if (!colour) return term
    paints.push({ colour, share: 1, names: names(term) })
    return ''
  })

  const unread = afterColours.replace(/\b(?:transparent|none|currentColor)\b/gi, '').replace(SCAFFOLD, '')
  return { paints, unread }
}

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((channel) => {
    const part = channel / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The WCAG 2 contrast ratio of two colours, from 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Where a colour sits on the colour wheel, in degrees. A grey sits nowhere. */
export function hue([r, g, b]: Rgb): number | null {
  const max = Math.max(r, g, b)
  const span = max - Math.min(r, g, b)
  if (span <= 2) return null
  const sector = max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4
  return (sector * 60 + 360) % 360
}

/** The smaller angle between two hues, 0 to 180. */
export function hueGap(a: number, b: number): number {
  const gap = Math.abs(a - b) % 360
  return gap > 180 ? 360 - gap : gap
}
