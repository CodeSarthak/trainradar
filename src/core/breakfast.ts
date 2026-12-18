import { name, stations, stationTrains, type Train } from './catalog.ts'
import { enabled } from './motion.ts'
import { dayString, pad } from './time.ts'

// "By breakfast": which stations can one direct train reach overnight from
// a chosen origin? Every minute here counts from midnight IST of the
// boarding day, so 07:00 the next morning is 1860. Only scheduled calls are
// used, never reported positions, so a shared link gives the same answer.
export type Window = [from: number, to: number]
export type WakeQuery = { origin: string; day: number; board: Window; arrive: Window }
export type Wake = {
  code: string
  t: Train
  runDay: number
  depart: number
  arrive: number
  others: number
}

// Suburban (5), Special and Tourist (6) and Parcel (7) services are not
// overnight trips a visitor would plan; EMU locals are caught by motion class.
const excluded = (t: Train) =>
  t.external || t.group === 5 || t.group === 6 || t.group === 7 || t.motionClass === 'EMU'

export function wakeUp({ origin, day, board, arrive }: WakeQuery): Wake[] {
  const best = new Map<string, Wake>()
  const callers = new Map<string, Set<string>>()
  for (const t of stationTrains.get(origin) || []) {
    if (excluded(t)) continue
    const { stops } = t
    for (let i = 0; i < stops.length; i++) {
      if (stops[i][0] !== origin) continue
      const dep = stops[i][2]
      // A board window may run past midnight (22:00 to 02:00 is [1320, 1560)),
      // so the same call can match on the boarding day or the morning after.
      for (let after = 0; after < 2; after++) {
        const runDay = day - Math.floor(dep / 1440) + after
        const local = dep - (day - runDay) * 1440
        if (local < board[0] || local >= board[1] || !enabled(t, runDay)) continue
        for (let j = i + 1; j < stops.length; j++) {
          const [code, arr] = stops[j]
          if (code === origin) continue
          const minute = (runDay - day) * 1440 + arr
          if (minute < arrive[0] || minute >= arrive[1]) continue
          let trains = callers.get(code)
          if (!trains) callers.set(code, (trains = new Set()))
          trains.add(t.num)
          const prev = best.get(code)
          if (!prev || minute < prev.arrive || (minute === prev.arrive && t.num < prev.t.num))
            best.set(code, { code, t, runDay, depart: local, arrive: minute, others: 0 })
        }
      }
    }
  }
  const results = [...best.values()]
  for (const r of results) r.others = callers.get(r.code)!.size - 1
  // Plain code-unit comparison, so every device lists ties in the same order.
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return results.sort(
    (a, b) => a.arrive - b.arrive || order(name(a.code), name(b.code)) || order(a.code, b.code),
  )
}

// Shared links: ?wake=SBC&date=2026-12-18&board=20-24&by=0900
// board is a pair of whole hours. An end at or before the start runs past
// midnight (board=22-2 is 22:00 to 02:00), and boarding must end by 04:00.
// by is the next morning's HHMM; the arrival window always opens at 05:00
// next day, so a link carries only its end.
export const wakeDefaults = { board: [20 * 60, 24 * 60] as Window, by: 9 * 60 }
export const arriveFrom = 1440 + 5 * 60
const boardEnd = 1440 + 4 * 60
const byRange: Window = [6 * 60, 24 * 60]
const clamp = (v: number, [lo, hi]: Window) => Math.min(hi, Math.max(lo, v))

// Days since 1970-01-01 for a proleptic Gregorian date, without Date objects.
function civilDay(y: number, m: number, d: number) {
  y -= m <= 2 ? 1 : 0
  const era = Math.floor(y / 400),
    yoe = y - era * 400,
    doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1,
    doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}
function parseDay(text: string | null) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '')
  if (!m) return null
  const day = civilDay(+m[1], +m[2], +m[3])
  return dayString(day) === text ? day : null
}

// The only windows a link can carry: whole boarding hours, widened rather
// than narrowed, and an arrival window from 05:00 to a whole minute.
function boardWindow(from: number, to: number): Window {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return wakeDefaults.board
  from = clamp(Math.floor(from / 60), [0, 23]) * 60
  to = Math.ceil(to / 60) * 60
  if (to <= from) to += 1440
  to = clamp(to, [from + 60, Math.min(from + 1440, boardEnd)])
  return [from, to]
}
function arriveBy(by: number) {
  return Number.isFinite(by) ? clamp(Math.round(by), byRange) : wakeDefaults.by
}

// Normalises the query to what parseWake would read back from its link.
export function wakeParams(query: WakeQuery) {
  const board = boardWindow(query.board[0], query.board[1])
  const by = arriveBy(query.arrive[1] - 1440)
  const params = new URLSearchParams()
  params.set('wake', query.origin)
  params.set('date', dayString(query.day))
  if (board[0] !== wakeDefaults.board[0] || board[1] !== wakeDefaults.board[1])
    params.set('board', board[0] / 60 + '-' + (board[1] > 1440 ? board[1] - 1440 : board[1]) / 60)
  if (by !== wakeDefaults.by) params.set('by', pad(Math.floor(by / 60)) + pad(by % 60))
  return params
}

// Returns null when there is no wake origin or it is not a known station.
// A missing or invalid date falls back to `today`; other bad values fall
// back to the defaults, and out-of-range numbers are clamped.
export function parseWake(params: URLSearchParams, today: number): WakeQuery | null {
  const origin = (params.get('wake') || '').trim().toUpperCase()
  if (!origin || !Object.hasOwn(stations, origin)) return null
  const day = parseDay(params.get('date')) ?? today

  const b = /^(\d{1,2})-(\d{1,2})$/.exec(params.get('board') || '')
  const board = b && +b[1] !== +b[2] ? boardWindow(+b[1] * 60, +b[2] * 60) : wakeDefaults.board

  const t = /^(\d{2})(\d{2})$/.exec(params.get('by') || '')
  const by = t && +t[2] < 60 ? arriveBy(+t[1] * 60 + +t[2]) : wakeDefaults.by

  return { origin, day, board, arrive: [arriveFrom, 1440 + by] }
}
