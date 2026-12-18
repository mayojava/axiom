// What Axiom says aloud: the opening of its answer, as plain text. No React and no DOM in
// here, so it can be tested with plain Node (see frontend/tests).
//
// The whole answer is always on screen. Only its first paragraph of ordinary prose is said: at
// most three sentences and 400 characters, without markdown, and without the signs a voice would
// read out by name. Code, tables, lists, headings, quotes, images and rich blocks are for the
// eye, and are passed over.

import type { AgentEvent } from '../types'

/** Said when the answer has no prose to say. */
export const NOTHING_TO_SAY = 'The answer is on screen.'
/** Said when a tool needs your approval during a spoken turn. */
export const APPROVAL_LINE = 'I need your OK on screen to continue.'
/** The most that is said of one answer. */
export const SAY = { sentences: 3, characters: 400 } as const

// ---------- sentences ----------

// A full stop after one of these does not end a sentence.
const ABBREVIATIONS = new Set(['e.g.', 'i.e.', 'etc.', 'vs.', 'dr.', 'mr.', 'mrs.', 'ms.', 'prof.', 'st.', 'a.m.', 'p.m.'])
// Initials, as in "J. K. Rowling" and "the U.S. economy".
const INITIALS = /^(?:[A-Za-z]\.)*[A-Z]\.$/

/** Whether the text, which ends in a full stop, ends in an abbreviation and not in a sentence. */
function endsInAbbreviation(text: string): boolean {
  const word = text.slice(text.lastIndexOf(' ') + 1).replace(/^[("'“‘[]+/, '')
  return ABBREVIATIONS.has(word.toLowerCase()) || INITIALS.test(word)
}

/**
 * Splits prose into its sentences. A sentence ends at a full stop, question mark, exclamation
 * mark or ellipsis that is followed by a space or by the end, and keeps the quotes and brackets
 * that close it. A full stop inside a number ("3.5"), after an abbreviation ("e.g.", "Dr.") or
 * after an initial does not end one.
 */
export function sentences(text: string): string[] {
  const prose = text.replace(/\s+/g, ' ').trim()
  const found: string[] = []
  const ends = /([.!?…]+)["'”’)\]]*(?= |$)/g
  let start = 0
  for (let match = ends.exec(prose); match; match = ends.exec(prose)) {
    if (match[1] === '.' && endsInAbbreviation(prose.slice(start, match.index + 1))) continue
    const end = match.index + match[0].length
    found.push(prose.slice(start, end).trim())
    start = end
  }
  const rest = prose.slice(start).trim()
  if (rest) found.push(rest)
  return found
}

// ---------- the first paragraph of ordinary prose ----------

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/
// A line of equals signs. Right under text, it makes that text a heading. A line of dashes does
// the same on screen, but it is left alone here: far more often it is a rule drawn under the
// answer, and the answer must still be said.
const UNDERLINE = /^ {0,3}=+\s*$/

// Blocks that run on until a blank line: once one starts, nothing is prose until the next gap.
const RUNS_ON = [
  /^\s*[-*+]\s+/, // a bullet
  /^\s*\d+[.)]\s+/, // a numbered step
  /^\s*>/, // a quote
  /^\s*\|/, // a table row
  TABLE_RULE,
]
// Lines that are not prose by themselves.
const NOT_PROSE = [
  /^ {0,3}#{1,6}(?:\s|$)/, // a heading
  /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/, // a rule across the page
  /^\s*!\[[^\]]*\]\([^)]*\)\s*$/, // an image on a line of its own
  /^(?: {4,}|\t)/, // indented code
  /^\s*<\/?[a-zA-Z][^>]*>\s*$/, // a line that is only a tag
]

/** The paragraphs of ordinary prose in an answer, in order, each as one line. */
function paragraphs(markdown: string): string[] {
  const found: string[] = []
  let current: string[] = []
  let fence = '' // the mark that opened the code block we are inside
  let runsOn = false // inside a list, a quote or a table

  const close = () => {
    if (current.length) found.push(current.join(' '))
    current = []
  }
  const lines = markdown.split(/\r?\n/)
  lines.forEach((line, index) => {
    const mark = line.match(FENCE)?.[1] ?? ''
    if (fence) {
      if (mark.startsWith(fence) && line.trim() === mark) fence = ''
      return
    }
    if (mark) {
      close()
      fence = mark
      runsOn = false
    } else if (!line.trim()) {
      close()
      runsOn = false
    } else if (UNDERLINE.test(line)) {
      current = [] // the text above is a heading, and is passed over like any other
    } else if (RUNS_ON.some((shape) => shape.test(line)) || (line.includes('|') && TABLE_RULE.test(lines[index + 1] ?? ''))) {
      close()
      runsOn = true
    } else if (NOT_PROSE.some((shape) => shape.test(line))) {
      close()
    } else if (!runsOn) {
      current.push(line.trim())
    }
  })
  close()
  return found
}

// ---------- markdown to plain words ----------

/** Text without the gaps that dropping things leaves: empty brackets, runs of spaces, a space before a stop. */
function tidy(text: string): string {
  return text
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim()
}

/** Prose without its markdown: a link becomes its text, an address is dropped, marks are removed. */
function plain(markdown: string): string {
  const text = markdown
    .replace(/\\([^\w\s\\])/g, '$1') // a mark kept plain with a backslash, as in "\*": the mark alone
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // an image
    .replace(/\[([^\]]*)\]\([^)]*\)/g, (_, text: string) => (/^\s*\d+\s*$/.test(text) ? '' : text)) // a link: its text
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1') // a reference link: its text
    .replace(/\[\^?\d+\]/g, ' ') // a footnote mark
    .replace(/<(?:https?:\/\/|mailto:)[^>\s]*>/g, ' ') // an address in angle brackets
    // A bare address is dropped. The punctuation after it belongs to the sentence, and stays.
    .replace(/\b(?:https?:\/\/|www\.)[^\s<>]+/g, (address: string) => address.match(/[.,;:!?)\]]+$/)?.[0] ?? ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '') // any other tag
    .replace(/`+([^`]*)`+/g, '$1') // code ticks
    .replace(/(\d)(\s?)\*\*\2(?=\d)/g, '$1 to the power of ') // "2**10" is a power, and its stars are not bold marks
    .replace(/\*\*|__|~~/g, '') // bold, strong, struck out
    .replace(/(^|[^\w*])\*([^*\s](?:[^*]*?[^*\s])?)\*(?![\w*])/g, '$1$2') // slanted, with stars
    .replace(/(^|[^\w])_([^_\s](?:[^_]*?[^_\s])?)_(?!\w)/g, '$1$2') // slanted, with underscores
  return tidy(text)
}

// ---------- signs, in words ----------

// A voice reads out a sign it has no word for by its name: "twelve asterisk twelve", "tilde five
// hours", "go right arrow next", "sure, smiling face with smiling eyes". (That is how Kokoro
// 0.9.4 reads them.) A sign with a plain meaning is given that word, and the rest are left out.

// What the letter after an amount stands for: "₦2.5m", "₦500k".
const SIZES: Record<string, string> = { k: 'thousand', m: 'million', b: 'billion', bn: 'billion', tn: 'trillion', trn: 'trillion' }
// Pictures: emoji, the signs that can be drawn as one (™, ©), flags, and shapes such as ● and ▶,
// with the hidden marks that join, tint and spell emoji. Other signs are not touched: a voice
// has a word for many of them ("°", "%", "§").
const PICTURES = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u25A0-\u25FF\u200D\uFE0E\uFE0F\u20E3\u{E0020}-\u{E007F}]/gu

/**
 * Plain text with its signs in words: "times", "to", "about" and "naira" where that is what a
 * sign means, and nothing where it means nothing.
 */
function inWords(text: string): string {
  const said = text
    .replace(/\\/g, ' ') // a backslash that is left, as in "C:\Users"
    // A star between two things, one of them a number, spaced the same on both sides: "2 * 3", "2*x".
    .replace(/([\p{L}\p{N}%)\]])( ?)\*\2(?=([\p{L}\p{N}(\[$£€₦]))/gu, (found: string, before: string, _gap: string, after: string) =>
      /\d/.test(before + after) ? `${before} times ` : found,
    )
    .replace(/\*/g, ' ') // any other star
    .replace(/([\d%])\s?~\s?(?=[\d$£€₦])/g, '$1 to ') // from one figure to the next: "5~10", "$5 ~ $10"
    .replace(/(^|[\s(])~\s*(?=[\d$£€₦])/g, '$1about ') // "~5", "~$5"
    .replace(/\b(about) about\b/gi, '$1') // "about ~5" had said so already
    .replace(/~/g, ' ') // any other tilde
    .replace(/([\p{L}\p{N}%)\]"'”’])\s*[→➡]\uFE0F?\s*(?=[\p{L}\p{N}(\["'“‘$£€₦])/gu, '$1 to ') // an arrow from one thing to the next
    .replace(/[\u2190-\u21FF]/g, ' ') // any other arrow
    .replace(/₦\s?(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s?(k|m|bn?|tr?n|thousand|million|billion|trillion)\b)?/gi, (_found: string, amount: string, size?: string) =>
      `${amount}${size ? ` ${SIZES[size.toLowerCase()] ?? size.toLowerCase()}` : ''} naira`,
    )
    .replace(/₦/g, ' naira ') // the sign by itself
    .replace(PICTURES, ' ')
  return tidy(said)
}

// ---------- what is said ----------

/** The first sentences of a paragraph that fit, or '' when it has nothing to say. */
function opening(text: string): string {
  if (!/[\p{L}\p{N}]/u.test(text)) return ''
  const all = sentences(text)
  let said = ''
  for (const sentence of all.slice(0, SAY.sentences)) {
    const longer = said ? `${said} ${sentence}` : sentence
    if (longer.length > SAY.characters) break
    said = longer
  }
  if (said) return said
  // The first sentence is too long by itself. It is cut at the last whole word that fits.
  const room = (all[0] ?? '').slice(0, SAY.characters + 1)
  const cut = room.lastIndexOf(' ')
  return cut > 0 ? room.slice(0, cut).replace(/[\s,;:]+$/, '') : ''
}

/**
 * The text to say for an answer: the first sentences of its first paragraph of ordinary prose,
 * without markdown and with its signs in words. At most three sentences and 400 characters,
 * never cut inside a word. An answer with no prose gets the fixed line.
 */
export function openingToSay(markdown: string): string {
  for (const paragraph of paragraphs(markdown)) {
    const said = opening(inWords(plain(paragraph)))
    if (said) return said
  }
  return NOTHING_TO_SAY
}

/**
 * What Axiom says for the events that have just arrived in a turn: the opening of an answer, and
 * its fixed line for each tool that needs your approval. Only a turn that was sent as a spoken
 * message is answered aloud, and nothing is said while the microphone is open.
 */
export function replyAloud(news: readonly AgentEvent[], spokenTurn: boolean, micOpen: boolean): string {
  if (!spokenTurn || micOpen) return ''
  const lines = news.map((event) => (event.type === 'answer' ? openingToSay(event.text) : event.type === 'approval_request' ? APPROVAL_LINE : ''))
  return lines.filter(Boolean).join(' ')
}
