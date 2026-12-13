import { elements, textOf, type HNode } from '../../lib/hast'
import { parseRange } from '../../lib/numbers'

export type TableData = {
  head: string[]
  rows: string[][]
  numeric: boolean[] // per column: every body cell is a number or range
  barCol: number // column drawn with range bars, or -1
  ranges: ([number, number] | null)[][]
}

/** Read a markdown table's syntax tree. Returns null if it has no numeric column worth drawing. */
export function analyseTable(table?: HNode): TableData | null {
  if (!table) return null
  const head = elements(elements(elements(table, 'thead')[0], 'tr')[0], 'th').map(textOf)
  const rows = elements(elements(table, 'tbody')[0], 'tr').map((tr) => elements(tr).map(textOf))
  if (head.length === 0 || rows.length < 2) return null

  const ranges = rows.map((r) => head.map((_, c) => parseRange(r[c] ?? '')))
  const numeric = head.map((_, c) => ranges.every((r) => r[c] !== null))

  // Bars go on the rightmost numeric column whose values actually differ.
  let barCol = -1
  for (let c = head.length - 1; c >= 0; c--) {
    const highs = ranges.map((r) => r[c]?.[1] ?? 0)
    if (numeric[c] && Math.max(...highs) > 0 && new Set(highs).size > 1) {
      barCol = c
      break
    }
  }
  if (!numeric.some(Boolean)) return null
  return { head, rows, numeric, barCol, ranges }
}

/** A numeric markdown table, drawn as a readout: mono digits, and range bars on one column. */
export function DataTable({ data }: { data: TableData }) {
  const { head, rows, numeric, barCol, ranges } = data
  const max = barCol >= 0 ? Math.max(...ranges.map((r) => r[barCol]![1])) : 0

  return (
    <div className="overflow-x-auto rounded-xl border border-edge well">
      <table className="datagrid w-full text-[14px] border-collapse">
        <thead>
          <tr>
            {head.map((h, c) => (
              <th key={c} className={`hud-label font-normal text-left px-3 py-2.5 border-b border-edge ${c === barCol ? 'min-w-[180px]' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-edge last:border-0">
              {head.map((_, c) => {
                const text = row[c] ?? ''
                if (c !== barCol) {
                  return (
                    <td key={c} className={`px-3 py-2.5 align-middle ${numeric[c] ? 'font-mono tabular-nums text-[13px]' : ''}`}>
                      {text}
                    </td>
                  )
                }
                const [lo, hi] = ranges[r][c]!
                const top = hi === max
                return (
                  <td key={c} className="px-3 py-2 align-middle">
                    <div className={`font-mono tabular-nums text-[13px] ${top ? 'text-flare' : 'text-ion'}`}>{text}</div>
                    <div className="relative h-1.5 mt-1.5 rounded-full range-track" aria-hidden="true">
                      <div
                        className={`absolute inset-y-0 rounded-full ${top ? 'bg-flare' : 'bg-ion'}`}
                        style={{ left: `${(lo / max) * 100}%`, width: `${Math.max(((hi - lo) / max) * 100, 2)}%` }}
                      />
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
