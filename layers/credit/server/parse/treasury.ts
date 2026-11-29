// The US Treasury's daily par yield curve CSV (home.treasury.gov, one file a year):
// "Date","1 Mo","1.5 Month","2 Mo",…,"30 Yr", dates as MM/DD/YYYY, yields in percent.
// The 1.5-month column (from 2025) has no whole-month tenor and is left out.

export interface ParPoint {
  date: string
  tenor_months: number
  yield: number
}

const TENOR = /^(\d+)\s*(Mo|Month|Yr|Year)s?$/i

function tenorMonths(header: string): number | null {
  const m = TENOR.exec(header.replace(/"/g, '').trim())
  if (!m) return null
  return /^y/i.test(m[2]!) ? Number(m[1]) * 12 : Number(m[1])
}

export function parseParCurve(csv: string): ParPoint[] {
  const lines = csv.trim().split(/\r?\n/)
  const header = lines[0]?.split(',') ?? []
  if (!/date/i.test(header[0] ?? '')) throw new Error('not a Treasury par yield curve CSV')
  const tenors = header.map((h, i) => (i === 0 ? null : tenorMonths(h)))
  if (!tenors.includes(120)) throw new Error('Treasury par yield curve CSV has no 10-year column')
  const out: ParPoint[] = []
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0]?.replace(/"/g, '').trim() ?? '')
    if (!d) continue
    const date = `${d[3]}-${d[1]}-${d[2]}`
    cells.forEach((c, i) => {
      const tenor = tenors[i]
      const v = Number(c.replace(/"/g, ''))
      if (tenor && c.trim() !== '' && Number.isFinite(v)) {
        out.push({ date, tenor_months: tenor, yield: v })
      }
    })
  }
  return out
}

/** The par yield at a tenor, linear between the two tenors around it; null outside the curve. */
export function parYieldAt(
  curve: readonly { tenor_months: number; yield: number }[],
  years: number,
): number | null {
  const months = years * 12
  const pts = [...curve].sort((a, b) => a.tenor_months - b.tenor_months)
  if (pts.length === 0) return null
  if (months < pts[0]!.tenor_months || months > pts.at(-1)!.tenor_months) return null
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!
    if (p.tenor_months === months) return p.yield
    const q = pts[i + 1]
    if (q && months > p.tenor_months && months < q.tenor_months) {
      const w = (months - p.tenor_months) / (q.tenor_months - p.tenor_months)
      return Math.round((p.yield + w * (q.yield - p.yield)) * 1000) / 1000
    }
  }
  return null
}
