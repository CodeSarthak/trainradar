import { numbered } from './catalog.ts'
import { enabled, runId, type Fixes } from './motion.ts'
import type { Bulletin } from './serviceChanges.ts'
import { DAY, MIN, start, today, weekday } from './time.ts'

// Date-limited reductions to the regular timetable. These are departure
// dates at the origin in IST. See docs/accuracy.md for sources and scope.
function reduction(
  number: string,
  from: string,
  to: string,
  first: string,
  last: string,
  days: number[],
) {
  return { number, from, to, first: Date.parse(first) / DAY, last: Date.parse(last) / DAY, days }
}
const reductions = [
  reduction('15079', 'PPTA', 'GKP', '2026-12-16', '2027-02-14', [0, 1, 3, 5]),
  reduction('15080', 'GKP', 'PPTA', '2026-12-16', '2027-02-14', [0, 1, 3, 5]),
  reduction('15033', 'PPTA', 'LJN', '2026-12-15', '2027-02-10', [1, 2, 3]),
  reduction('15034', 'LJN', 'PPTA', '2026-12-15', '2027-02-10', [1, 2, 3]),
  reduction('15074', 'TPU', 'SGRL', '2026-12-16', '2027-02-10', [3]),
  reduction('15073', 'SGRL', 'TPU', '2026-12-17', '2027-02-11', [4]),
  reduction('15076', 'TPU', 'SKTN', '2026-12-15', '2027-02-13', [2, 6]),
  reduction('15075', 'SKTN', 'TPU', '2026-12-16', '2027-02-14', [0, 3]),
]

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
      if (!plan.days.includes(weekday(day)) || !enabled(t, day)) continue
      const id = runId(t, day)
      const notice = feed && feed.issued <= now + MIN ? feed.entries.get(id) : undefined
      const fix = fixes[id]
      if (
        (notice && notice.until > now) ||
        fix?.cancelled ||
        fix?.completed ||
        fix?.changedRoute ||
        fix?.held ||
        fix?.network ||
        fix?.bulletin ||
        fix?.eventStamp !== undefined ||
        fix?.calls.some((call) => call?.arrived || call?.departed)
      )
        continue
      if (result === fixes) result = { ...fixes }
      result[id] = {
        number: t.num,
        day,
        station: '',
        stamp: Math.min(start(plan.first), now),
        checked: now,
        cancelled: true,
        plannedCancellation: true,
        eta: false,
        times: t.times,
        calls: [],
      }
    }
  }
  return result
}
