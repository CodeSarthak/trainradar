import { numbered, type Train } from './catalog.ts'
import { enabled, runId, type Fix, type Fixes } from './motion.ts'
import { limitRoute, type Bulletin } from './serviceChanges.ts'
import { DAY, MIN, start, today, weekday } from './time.ts'

// Date-limited reductions to the regular timetable. These are departure
// dates at the origin in IST. See docs/accuracy.md for sources and scope.
type Boundary = { side: 'first' | 'last'; code: string }
function reduction(
  number: string,
  from: string,
  to: string,
  first: string,
  last: string,
  days: number[],
  boundary?: Boundary,
) {
  return {
    number,
    from,
    to,
    first: Date.parse(first) / DAY,
    last: Date.parse(last) / DAY,
    days,
    boundary,
  }
}
// The arrival leg changed one day before the return working.
const inbound = { side: 'last', code: 'SGUJ' } as const
const outbound = { side: 'first', code: 'SGUJ' } as const
const daily = [0, 1, 2, 3, 4, 5, 6]
const reductions = [
  reduction('15463', 'BLGT', 'HDB', '2026-12-17', '2026-12-22', daily, inbound),
  reduction('15468', 'BXT', 'HDB', '2026-12-17', '2026-12-22', daily, inbound),
  reduction('15464', 'HDB', 'BLGT', '2026-12-18', '2026-12-22', daily, outbound),
  reduction('15467', 'HDB', 'BXT', '2026-12-18', '2026-12-22', daily, outbound),
  reduction('15079', 'PPTA', 'GKP', '2026-12-16', '2027-02-14', [0, 1, 3, 5]),
  reduction('15080', 'GKP', 'PPTA', '2026-12-16', '2027-02-14', [0, 1, 3, 5]),
  reduction('15033', 'PPTA', 'LJN', '2026-12-15', '2027-02-10', [1, 2, 3]),
  reduction('15034', 'LJN', 'PPTA', '2026-12-15', '2027-02-10', [1, 2, 3]),
  reduction('15074', 'TPU', 'SGRL', '2026-12-16', '2027-02-10', [3]),
  reduction('15073', 'SGRL', 'TPU', '2026-12-17', '2027-02-11', [4]),
  reduction('15076', 'TPU', 'SKTN', '2026-12-15', '2027-02-13', [2, 6]),
  reduction('15075', 'SKTN', 'TPU', '2026-12-16', '2027-02-14', [0, 3]),
]

function plannedSection(t: Train, fix: Fix, boundary: Boundary) {
  const i = t.stops.findIndex(([code]) => code === boundary.code)
  if (
    i <= 0 ||
    i >= t.stops.length - 1 ||
    t.stops.findLastIndex(([code]) => code === boundary.code) !== i
  )
    return
  const from = boundary.side === 'first'
  // An actual report beyond the planned boundary overrides this fallback.
  const outside = (j: number) => (from ? j < i : j > i)
  const observed = fix.eventIndex ?? fix.anchor?.index
  if (
    (observed !== undefined && outside(observed)) ||
    (!from && fix.anchor && fix.anchor.index >= i) ||
    fix.calls.some(
      (call, j) =>
        (outside(j) && (call?.arrived || call?.departed)) ||
        (j === i && (from ? call?.arrived : call?.departed)),
    )
  )
    return
  return limitRoute(t, fix, from ? i : undefined, from ? undefined : i)
}

// Apply this last, only on the live map. Never infer a cancellation from
// missing observations, reuse yesterday's notice or mask a reinstatement.
export function applyServiceCalendar(fixes: Fixes, feed: Bulletin | undefined, now: number): Fixes {
  const base = today(now)
  let result = fixes
  for (const plan of reductions) {
    if (plan.last < base - 2 || plan.first > base + 8) continue
    const t = numbered.get(plan.number)
    if (!t || t.external || t.stops[0][0] !== plan.from || t.stops.at(-1)![0] !== plan.to) continue
    // Include overnight runs and the same upcoming dates as the train picker.
    for (let day = Math.max(base - 2, plan.first); day <= Math.min(base + 8, plan.last); day++) {
      // A verified short working can vanish from the weekly mask because
      // the archive has no complete trip for that weekday. Keep the dated
      // operating portion. Full cancellations only suppress scheduled runs.
      if (!plan.days.includes(weekday(day)) || (!plan.boundary && !enabled(t, day))) continue
      const id = runId(t, day)
      const notice = feed && feed.issued <= now + MIN ? feed.entries.get(id) : undefined
      const fix = fixes[id]
      if (
        (notice && notice.until > now) ||
        fix?.cancelled ||
        fix?.completed ||
        fix?.changedRoute ||
        fix?.held ||
        fix?.bulletin ||
        fix?.first !== undefined ||
        fix?.last !== undefined ||
        fix?.revisedDeparture !== undefined
      )
        continue
      const schedule: Fix = {
        number: t.num,
        day,
        station: '',
        stamp: Math.min(start(plan.first), now),
        checked: now,
        cancelled: false,
        eta: false,
        times: t.times,
        calls: [],
      }
      if (plan.boundary) {
        const section = plannedSection(t, fix ?? { ...schedule, plannedRoute: true }, plan.boundary)
        if (!section) continue
        if (result === fixes) result = { ...fixes }
        result[id] = section
      } else {
        if (
          fix?.network ||
          fix?.eventStamp !== undefined ||
          fix?.calls.some((call) => call?.arrived || call?.departed)
        )
          continue
        if (result === fixes) result = { ...fixes }
        result[id] = { ...schedule, cancelled: true, plannedCancellation: true }
      }
    }
  }
  return result
}
