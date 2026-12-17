/** "now", "5m", "2h", "3d" from a Unix timestamp in seconds. */
export function ago(seconds: number) {
  const diff = Date.now() / 1000 - seconds
  if (diff < 60) return 'now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`
  return `${Math.floor(diff / 86400)}d`
}

/** 850ms → "850ms", 94000 → "94s", 130000 → "2m 10s" */
export function duration(ms: number) {
  if (ms < 1000) return `${ms}ms`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

/** A running time as minutes and seconds: 7 → "0:07", 75 → "1:15". Anything unusable shows as "0:00". */
export function clock(seconds: number) {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** One-line summary of tool arguments for a collapsed step card. */
export function argsSummary(args: Record<string, unknown>) {
  return Object.entries(args)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join('  ')
}
