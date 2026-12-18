// Signs, in words: what Axiom says in place of a sign the voice has no word for. No React and no
// DOM in here, so it can be tested with plain Node (see frontend/tests).
//
// A voice reads out a sign it has no word for by its name: "twelve asterisk twelve", "tilde five
// hours", "K M slash H", "sure, smiling face with smiling eyes". Others it passes over without a
// sound, and the meaning goes with them: "-5°C" loses its number, "<5 minutes" is "five minutes",
// "3-5 days" is "three five days". (That is how Kokoro 0.9.4 reads them.) A sign with a plain
// meaning is given that word, and the rest are left out. Where the meaning is not plain the text
// is left as it was: "won 3-1" is a score, and "24/7" is not a part of anything.

// ---------- what the rules are made of ----------

const NUMBER = String.raw`\d+(?:,\d{3})*(?:\.\d+)?` // a figure as it is written: "5", "1,500.50"
const EDGE = String.raw`(?![\p{L}\p{N}])` // where a word ends
const amount = (figure: string) => Number(figure.replace(/,/g, ''))

// The currencies whose sign the voice has no word for, as they are said after an amount.
const CURRENCIES: Record<string, string> = { '₦': 'naira', '¥': 'yen', '₹': 'rupees', '₵': 'cedis', '₩': 'won', '₽': 'roubles' }
// The ones it has a word for, as they are said after "per": "₦1,535/$" is so many naira per dollar.
const PER_ONE: Record<string, string> = { $: 'dollar', '£': 'pound', '€': 'euro' }
const NAMED_SIGN = `[${Object.keys(CURRENCIES).join('')}]`
const MONEY_SIGNS = `$£€${Object.keys(CURRENCIES).join('')}`
const MONEY_SIGN = `[${MONEY_SIGNS}]`
const singular = (name: string) => name.replace(/s$/, '')

// What the letter after an amount stands for: "₦2.5m", "$500k".
const SIZES: Record<string, string> = { k: 'thousand', m: 'million', mn: 'million', b: 'billion', bn: 'billion', tn: 'trillion', trn: 'trillion' }
const WORTH: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 }
const SIZE_LETTERS = 'k|mn?|bn?|tr?n'
const SIZE = `${SIZE_LETTERS}|thousand|million|billion|trillion`
// The letters in small or in capitals, as they are written right after a figure: "5m", "5M".
const SIZE_LETTERS_ANY = SIZE_LETTERS.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`)
const size = (written: string) => SIZES[written.trim().toLowerCase()] ?? written.trim().toLowerCase()
const worth = (written: string) => WORTH[size(written)] ?? 1

// What a short unit stands for: one of it, and more than one.
const UNITS: Record<string, [one: string, more: string]> = {
  km: ['kilometre', 'kilometres'],
  m: ['metre', 'metres'],
  cm: ['centimetre', 'centimetres'],
  mm: ['millimetre', 'millimetres'],
  kg: ['kilogram', 'kilograms'],
  g: ['gram', 'grams'],
  mg: ['milligram', 'milligrams'],
  l: ['litre', 'litres'],
  ml: ['millilitre', 'millilitres'],
  h: ['hour', 'hours'],
  hr: ['hour', 'hours'],
  hrs: ['hour', 'hours'],
  s: ['second', 'seconds'],
  sec: ['second', 'seconds'],
  min: ['minute', 'minutes'],
  wk: ['week', 'weeks'],
  wks: ['week', 'weeks'],
  mo: ['month', 'months'],
  mos: ['month', 'months'],
  yr: ['year', 'years'],
  yrs: ['year', 'years'],
  lb: ['pound', 'pounds'],
  lbs: ['pound', 'pounds'],
  oz: ['ounce', 'ounces'],
  ft: ['foot', 'feet'],
  mi: ['mile', 'miles'],
}
const unit = (short: string) => UNITS[short.toLowerCase()]
const SHORT = `${Object.keys(UNITS).join('|')}|L|mL`
// The short units that are nothing else after a figure. A lone letter may be: "5 m" is five
// metres or five million, and "5 min" is said well enough as it is.
const SURE = 'km|cm|mm|kg|mg|ml|mL|hrs?|wks?|mos?|yrs?|lbs?|oz|ft|mi'
// "m" is metres where nothing else fits: squared, cubed, or by the second.
const METRES = 'm(?=[²³23]| per second)'
const POWER = '[²³23]'
const squared = (power: string) => /[²2]/.test(power)
// What a figure counts or measures, as it follows a slash or a range: "10/day", "3-5 days".
const MEASURE = `(?:${SHORT}|seconds?|minutes?|hours?|days?|weeks?|months?|years?|kilomet(?:re|er)s?|met(?:re|er)s?|miles?|kilos?|kilograms?|grams?|lit(?:re|er)s?|person|people)`

// ---------- money, as it is sometimes typed ----------

const US_DOLLARS = /US(?=\$\d)/g
// The code for naira, before a figure.
const NAIRA_CODE = /NGN ?(?=\d)/g
// A plain N for naira. The comma or the size shows it is money, as "N95" is not.
const TYPED_NAIRA = new RegExp(String.raw`\bN(?=\d{1,3}(?:,\d{3})+|${NUMBER}(?:(?:${SIZE_LETTERS_ANY})| ?(?:${SIZE}))${EDGE})`, 'gu')

/** "US$5" is "$5", and "NGN 5,000", "N5,000" and "N2.5bn" are naira. */
function typedMoney(text: string): string {
  return text.replace(US_DOLLARS, '').replace(NAIRA_CODE, '₦').replace(TYPED_NAIRA, '₦')
}

// ---------- sums ----------

const TERM = String.raw`\(?${MONEY_SIGN}?${NUMBER}%?\)?`
// Figures and signs that come to a figure. The longer dash is a sign here only with spaces round
// it: "2019–2024" is a range.
const SUM = new RegExp(String.raw`${TERM}(?:(?: ?[-+*/×÷] ?| – )${TERM})+(?= ?= ?[-–−]?${MONEY_SIGN}?\d)`, 'gu')

/** In a sum a slash is "divided by" and a dash is "minus". */
function sums(text: string): string {
  return text.replace(SUM, (sum) => sum.replace(/ ?\/ ?/g, ' divided by ').replace(/ ?- ?| – /g, ' minus '))
}

// ---------- stars, carets, tildes and arrows ----------

function marks(text: string): string {
  return text
    .replace(/\\/g, ' ') // a backslash that is left, as in "C:\Users"
    // A star between two things, one of them a number, spaced the same on both sides: "2 * 3", "2*x".
    .replace(/([\p{L}\p{N}%)\]])( ?)\*\2(?=([\p{L}\p{N}(\[$£€₦]))/gu, (found: string, before: string, _gap: string, after: string) =>
      /\d/.test(before + after) ? `${before} times ` : found,
    )
    .replace(/\*/g, ' ') // any other star
    // A caret between two things: "2^10", "x^2", "10^-3".
    .replace(/([\p{L}\p{N})])\^(-?)(?=[\p{L}\p{N}(])/gu, (_found: string, before: string, below: string) => `${before} to the power of ${below ? 'minus ' : ''}`)
    .replace(/([\d%])\s?~\s?(?=[\d$£€₦])/g, '$1 to ') // from one figure to the next: "5~10", "$5 ~ $10"
    .replace(/(^|[\s(])~\s*(?=[\d$£€₦])/g, '$1about ') // "~5", "~$5"
    .replace(/\b(about) about\b/gi, '$1') // "about ~5" had said so already
    .replace(/~/g, ' ') // any other tilde
    .replace(/([\p{L}\p{N}%)\]"'”’])\s*[→➡]\uFE0F?\s*(?=[\p{L}\p{N}(\["'“‘$£€₦])/gu, '$1 to ') // an arrow from one thing to the next
    .replace(/[\u2190-\u21FF]/g, ' ') // any other arrow
}

// ---------- ranges ----------

// What shows that two figures with a dash between them are a range: what they count, right after.
// (Not "sets" or "points": "1-2 sets down" is a score.)
const COUNTS =
  'mins|secs|nights|adults|children|glasses|cups|spoons|tablespoons|teaspoons|tbsp|tsp|servings|slices|pieces|tablets|pills|capsules|drops|doses|reps|laps|steps|items|pages|words|sentences|paragraphs|lines'
const COUNTED = String.raw`(?: ?[%°]| ?(?:(?:business|working) days|${MEASURE}|${COUNTS}|degrees?|percent|times|dollars?|pounds?|euros?|naira)${EDGE})`
// The size after the second figure: "10m", "10M", "10 million".
const SIZED = String.raw`(?:(?:${SIZE_LETTERS_ANY})| (?:${SIZE}))${EDGE}`
// Two figures with a dash between them: each with its money sign, its size and its percent sign,
// if it has one, then what the second is followed by.
const RANGE = new RegExp(
  String.raw`(^|[^\p{L}\p{N}])(${MONEY_SIGN}?)(${NUMBER})((?:${SIZE_LETTERS_ANY})?)(%?)( ?)[-–] ?(${MONEY_SIGN}?)(${NUMBER})((?:${SIZED})?)(?=(${COUNTED})?)`,
  'gu',
)
const YEAR = /^(?:1[5-9]|20)\d\d$/

/**
 * A dash between two figures is "to" when they are plainly a range: the second is the greater,
 * and they are money, percentages or years, or what they count comes right after ("3-5 days").
 * Anything else is left alone, since "won 3-1" and "lost 1-2 at home" are scores. So is a dash
 * with a space before it that only has what follows to go by: "Step 2 – 5 minutes" is a pause.
 */
function ranges(text: string): string {
  return text.replace(RANGE, (found: string, before: string, signA: string, a: string, sizeA: string, percent: string, ...rest: (string | undefined)[]) => {
    const [gap, signB, b = '', sizeB = '', counted] = rest
    const sign = signB || signA
    const years = YEAR.test(a) && YEAR.test(b)
    const follows = gap ? '' : sizeB || counted
    // The size counts: 500 thousand is less than 1 million.
    const rises = sizeA && sizeB ? amount(a) * worth(sizeA) < amount(b) * worth(sizeB) : amount(a) < amount(b)
    if (!rises || !(sign || percent || years || follows)) return found
    // "$5–10 million" is five million dollars to ten million: the size is said after both.
    const shared = sign && !sizeA ? sizeB : ''
    return `${before}${signA}${a}${sizeA}${percent}${shared} to ${sign}${b}${sizeB}`
  })
}

// ---------- less than, more than, below nothing ----------

const COMPARED = new RegExp(`([\\d%] ?|^|[\\s(])([<>])( ?)(?=[-–−]?${MONEY_SIGN}?\\d)`, 'g')

/**
 * "<" and ">" before a figure are "less than" and "more than". Set apart from the figure, ">" is
 * "greater than", as in "x > 5". Between two figures the sign compares them: "5 is greater than 3".
 */
function comparisons(text: string): string {
  return text.replace(COMPARED, (_found: string, before: string, sign: string, gap: string) => {
    const figure = /[\d%]/.test(before)
    const than = `${sign === '<' ? 'less' : gap || figure ? 'greater' : 'more'} than `
    return figure ? `${before.trim()} is ${than}` : `${before}${than}`
  })
}

const MINUS = new RegExp(`(^|[\\s(=–])[-–−](?=${MONEY_SIGN}?\\d)`, 'g')

/**
 * A hyphen right before a figure, with nothing before it to take the figure from, is "minus":
 * "-5°C" is "minus 5°C". So is one after a dash, as in "-5–-3".
 */
function minus(text: string): string {
  return text.replace(MINUS, '$1minus ')
}

// ---------- slashes ----------

// After an amount of money a slash is "per", whatever comes next: "$5/month", "₦200/sachet",
// "₦1,535/$". So is a second one: "$5/user/month".
const PRICE = new RegExp(String.raw`(${MONEY_SIGN}${NUMBER}(?: ?(?:${SIZE}))?)\/(?:(\p{L}+)\/|(?=\p{L}|${MONEY_SIGN}))`, 'giu')
// So it is before a measure, after a figure with or without a word ("10/day", "3 requests/second",
// "60 km/h") and inside a unit that stands by itself ("km/h"). Not where a third choice follows:
// "s/m/l".
const RATE = new RegExp(String.raw`((?:^|[^\p{L}\p{N}])(?:${NUMBER}%?(?: ?\p{L}+)?|${SURE}|m(?=\/s)))\/(?=${MEASURE}${POWER}?(?![\p{L}\p{N}/]))`, 'gu')
// Two numbers with a slash between them, with the word before them and the word after, which
// help to tell what they are. Not part of a date ("12/18/2026"), of an address ("10.0.0.0/8") or
// of three choices ("2 / 5 / 10"), not an amount of money, not a time in music ("3/4 time"), and
// never the first figures of a longer one ("1/2.5x").
const SHARE = new RegExp(
  String.raw`(^|[^\p{L}\p{N}./${MONEY_SIGNS}]|\/ )((?:\p{L}+[ -])?)(?:(\d{1,2}) )?(${NUMBER}) ?\/ ?(${NUMBER})(?![\p{L}\p{N}]|[.,]\d| ?\/| time${EDGE})(?=(?: (\p{L}+))?)`,
  'gu',
)
const PARTS: Record<string, string> = { '1/2': 'one half', '1/3': 'one third', '2/3': 'two thirds', '1/4': 'one quarter', '3/4': 'three quarters' }
// The words a part of something comes after, and the words it comes before: "about 1/3", "1/2 cup".
const BEFORE_A_PART = /^(?:an?|the|about|around|roughly|approximately|nearly|almost|over|under|only|just|another|by|to|of|is|are|was|than|and|or|with|in|at|for|plus|minus|times) $/i
const AFTER_A_PART = new RegExp(`^(?:of|an?|the|cups?|teaspoons?|tablespoons?|tsp|tbsp|inch(?:es)?|${MEASURE})$`)
// The words that number things. What follows one is not a part of anything: "Page 1/2 of the report".
const NUMBERS_THINGS = /^(?:part|page|step|phase|stage|chapter|section|volume|episode|season|round|question|slide|lesson|module|unit|item|day|week)s? $/i
// What marks are given out of: "4/5", "8/10", "85/100".
const OUT_OF = new Set(['5', '10', '100'])
// The words a mark comes after, besides those a part does, and the words it comes before:
// "rated 8/10", "4/5 stars". After any other word the two are versions, years or choices:
// "Windows 8/10", "Year 9/10", "option 4/5".
const BEFORE_A_MARK = /^(?:rate[ds]?|rating|score[ds]?|scoring|gets?|got|gave|gives?|it|them|then|from) $/i
const AFTER_A_MARK = /^(?:stars?|points?|marks?)$/
// A unit written short. Two numbers before one are two sizes, not a mark: "2.4/5 GHz".
const A_SHORT_UNIT = new RegExp(`^(?:${SHORT}|[kMGT]?(?:Hz|bps|B))$`)

/** What two numbers with a slash between them are said as, or the same text when that is not plain ("24/7", "9/11"). */
function share(found: string, before: string, word: string, whole: string | undefined, top: string, bottom: string, next = ''): string {
  if (before === '/ ') return found // the last two of three
  const part = PARTS[`${top}/${bottom}`]
  // A part of something, where that is plain: after a whole number ("1 1/2"), where a clause
  // starts, after a word such as "about", or before what it is a part of. "Part 1/2" is not.
  const partOf = AFTER_A_PART.test(next) && !NUMBERS_THINGS.test(word)
  if (part && (whole || !word || BEFORE_A_PART.test(word) || partOf)) return `${before}${word}${whole ? `${whole} and ` : ''}${part}`
  if (A_SHORT_UNIT.test(next)) return found
  // A mark, where that is plain. With a decimal point it is, out of anything ("4.5/5", "3.8/4"),
  // unless both have one: "3.11/3.12" is two versions. Without one it is where a clause starts,
  // after a word such as "rated" or "about", or before "stars". After "on" it is a date.
  const decimal = /\./.test(top) && !/\./.test(bottom)
  const shown = OUT_OF.has(bottom) && (!word || BEFORE_A_PART.test(word) || BEFORE_A_MARK.test(word) || AFTER_A_MARK.test(next))
  if (amount(top) <= amount(bottom) && (decimal || shown)) return `${before}${word}${whole ? `${whole} ` : ''}${top} out of ${bottom}`
  return found
}

/** A slash is "per" after an amount or a measure, and between two numbers it is said for what it means. Any other is left out. */
function slashes(text: string): string {
  return text
    .replace(PRICE, (_found: string, sum: string, each?: string) => (each ? `${sum} per ${each} per ` : `${sum} per `))
    .replace(RATE, '$1 per ')
    .replace(SHARE, share)
    .replace(/\//g, ' ')
}

// ---------- money ----------

const SIZED_AMOUNT = new RegExp(String.raw`([$£€]${NUMBER}) ?(${SIZE_LETTERS})\b`, 'gi') // "$5m", "£2.5 bn"
const NAMED_AMOUNT = new RegExp(String.raw`(${NAMED_SIGN})\s?(${NUMBER})(?:\s?(${SIZE})\b)?`, 'gi') // "₦5,000", "¥500", "₦2.5m"
const NAMED_ALONE = new RegExp(NAMED_SIGN, 'g')
const PER_SIGN = / per ([$£€])(?!\d)/g // what is left of "₦1,535/$"

/** The size after an amount is said in full, and a currency the voice has no word for is said by name, after the amount. */
function money(text: string): string {
  return text
    .replace(SIZED_AMOUNT, (_found: string, sum: string, written: string) => `${sum} ${size(written)}`)
    .replace(NAMED_AMOUNT, (_found: string, sign: string, sum: string, written?: string) => {
      const name = CURRENCIES[sign]
      return `${sum}${written ? ` ${size(written)}` : ''} ${sum === '1' && !written ? singular(name) : name}`
    })
    .replace(NAMED_ALONE, (sign) => ` ${singular(CURRENCIES[sign])} `)
    .replace(PER_SIGN, (_found: string, sign: string) => ` per ${PER_ONE[sign]}`)
}

// ---------- units ----------

const PER_UNIT = new RegExp(String.raw` per (${SHORT})(${POWER}?)${EDGE}`, 'gu') // "per h", "per s²"
// A figure and its unit, with "a" or "an" before it and a hyphen between them, if they are there.
const MEASURED = new RegExp(String.raw`(^|[^\p{L}\p{N}])((?:[Aa]n? )?)(${NUMBER})([ -]?)(${SURE}|${METRES})(${POWER}?)${EDGE}`, 'gu')
const UNIT_ALONE = new RegExp(`(^|[\\s(])(${SURE}|${METRES})(?= per )`, 'g') // "km per hour"

/**
 * A short unit is said as its word: after "per", after a figure, and before "per" when it stands
 * alone. One of it, where it describes a thing: "a 5 km run", "a 35-mm lens".
 */
function units(text: string): string {
  return text
    .replace(PER_UNIT, (found: string, short: string, power: string) =>
      // "per m" may be per metre or per month, and is left as it is
      short === 'm' && !power ? found : ` per ${unit(short)[0]}${power ? (squared(power) ? ' squared' : ' cubed') : ''}`,
    )
    .replace(MEASURED, (_found: string, before: string, article: string, figure: string, joint: string, short: string, power: string) => {
      const [one, more] = unit(short)
      const area = power ? (squared(power) ? 'square ' : 'cubic ') : ''
      return `${before}${article}${figure} ${area}${figure === '1' || article || joint === '-' ? one : more}`
    })
    .replace(UNIT_ALONE, (_found: string, before: string, short: string) => `${before}${unit(short)[1]}`)
}

// ---------- pictures ----------

// Pictures: emoji, the signs that can be drawn as one (™, ©), flags, and shapes such as ● and ▶,
// with the hidden marks that join, tint and spell emoji. Other signs are not touched: a voice
// has a word for many of them ("°", "%", "§").
const PICTURES = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u25A0-\u25FF\u200D\uFE0E\uFE0F\u20E3\u{E0020}-\u{E007F}]/gu

// ---------- all of it ----------

// The order matters. A sum is read before its star becomes "times". A range is read before a
// dash can be "minus", and "less than" is said before "minus" and before a part ("< -5", "<1/2").
// A range and a price are read while the money in them still has its sign.
const STEPS = [typedMoney, sums, marks, ranges, comparisons, minus, slashes, money, units]

/**
 * Plain text with its signs in words: "times", "to", "per", "minus", "naira" and the like where
 * that is what a sign means, and nothing where it means nothing. A sign that is left out leaves
 * a gap behind, which is the caller's to close.
 */
export function inWords(text: string): string {
  return STEPS.reduce((said, step) => step(said), text).replace(PICTURES, ' ')
}
