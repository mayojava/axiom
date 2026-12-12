// Reading numbers out of table cells like "$30–60", "~210 hrs", "1,250" or "6.88/hr".

const NUM = /(\d+(?:[.,]\d+)*)\s*([kKmMbB](?![a-zA-Z]))?/g
const SCALE: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 }

// Unit words that can sit next to a number without making the cell "text".
const UNITS = /\b(hrs?|hours?|mins?|secs?|ms|tokens?|params?|gb|tb|mb|usd|gpus?|per|hr|day|days|mo|yr|x)\b/gi

function toNumber(digits: string, suffix?: string) {
  const n = Number(digits.replace(/,/g, ''))
  return suffix ? n * SCALE[suffix.toLowerCase()] : n
}

/**
 * A cell's value as [low, high]: a range gives two different numbers, a single value gives [n, n].
 * Returns null for cells that are mostly words, or in scientific notation (3×10²⁰) which can't be
 * drawn on a simple bar.
 */
export function parseRange(text: string): [number, number] | null {
  const t = text.trim()
  if (!t || /×\s*10|\de[+-]?\d|\^/.test(t)) return null
  if (/[a-zA-Z]{3,}/.test(t.replace(UNITS, ''))) return null
  const nums = [...t.matchAll(NUM)].map((m) => toNumber(m[1], m[2]))
  if (nums.length === 0 || nums.length > 2 || nums.some((n) => !Number.isFinite(n))) return null
  return [Math.min(...nums), Math.max(...nums)]
}
