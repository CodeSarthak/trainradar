import type { Service, Train } from './catalog.ts'
import { DAY } from './time.ts'

// Verified against the dated NTES schedules. See docs/accuracy.md. Scope
// these exceptions to this snapshot so a new timetable can replace them.
const snapshot = '2026-12-20'
const changes = [
  {
    old: '53261',
    num: '63261',
    from: 'FUT',
    to: 'BXR',
    first: '2026-12-19',
    calls: 33,
    start: 1020,
    end: 1435,
  },
  {
    old: '53262',
    num: '63262',
    from: 'BXR',
    to: 'FUT',
    first: '2026-12-20',
    calls: 30,
    start: 285,
    end: 615,
  },
]
const specials = [
  { num: '09151', from: 'UDN', to: 'MBI', last: '2026-12-11' },
  { num: '09152', from: 'MBI', to: 'UDN', last: '2026-12-13' },
]

// A deep link can load its small track extract before the full timetable.
export function snapshotNumber(num: string, asof: string) {
  if (asof !== snapshot) return num
  return changes.find((entry) => entry.num === num)?.old ?? num
}

export function applyServiceWindows(
  asof: string,
  numbered: Map<string, Train>,
  make: (service: Service) => Train,
) {
  const additions: Train[] = []
  // Konark reaches Dadar two days after leaving Bhubaneswar New.
  const konark = numbered.get('11020')
  if (
    asof >= '2026-11-16' &&
    asof <= '2027-01-15' &&
    konark?.stops[0][0] === 'BBSN' &&
    konark.stops.at(-1)?.[0] === 'DR'
  ) {
    konark.firstDay = Date.parse('2026-11-14') / DAY
    konark.lastDay = Date.parse('2027-01-13') / DAY
  }
  if (asof !== snapshot) return additions
  for (const entry of changes) {
    const { num, from, to } = entry
    const old = numbered.get(entry.old)
    if (
      !old ||
      numbered.has(num) ||
      old.cat !== 'PAS' ||
      old.days !== 127 ||
      old.stops.length !== entry.calls ||
      old.stops[0][0] !== from ||
      old.stops.at(-1)?.[0] !== to ||
      old.stops[0][2] !== entry.start ||
      old.stops.at(-1)?.[1] !== entry.end
    )
      continue
    // The new MEMUs kept all booked calls. Borrow only the route and
    // time profile. Reports, performance history and equipment stay separate.
    const current = make([
      num,
      from + '-' + to + ' MEMU PASSENGER',
      'MEMU',
      old.days,
      old.stops,
      [],
    ])
    current.times = old.times.slice()
    current.firstDay = Date.parse(entry.first) / DAY
    current.previousNumber = old.num
    old.lastDay = current.firstDay - 1
    old.replacedBy = num
    additions.push(current)
  }
  for (const { num, from, to, last } of specials) {
    const t = numbered.get(num)
    if (t?.cat === 'TOD' && t.stops[0][0] === from && t.stops.at(-1)?.[0] === to)
      t.lastDay = Date.parse(last) / DAY
  }
  return additions
}
