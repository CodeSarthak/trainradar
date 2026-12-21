import { numbered } from './catalog.ts'
import { type BoardReport } from './boardReports.ts'
import { canReport, enabled, runId, type Fixes } from './motion.ts'
import { readReport, supersedes } from './reports.ts'
import { dayString, MIN, start } from './time.ts'

// Only an explicit, dated event from a station the visitor actually checked
// can influence the map. A cancelled call says nothing about the whole run.
export function stationFixes(previous: Fixes, code: string, rows: BoardReport[], now: number) {
  let result = previous
  for (const row of rows) {
    const t = numbered.get(row.num),
      day = row.day,
      stamp = row.checked
    if (
      !t ||
      day === undefined ||
      stamp === undefined ||
      !canReport(t) ||
      row.cancelled ||
      (!row.departed && !row.arrived) ||
      stamp < now - 30 * MIN ||
      stamp > now + 2 * MIN
    )
      continue
    const at = row.departed ? row.etd : row.eta
    if (at === undefined || at > Math.min(stamp, now) || at < now - 30 * MIN) continue
    // A train can resume on a weekday missing from the historical calendar.
    // Require an observed departure, both endpoints and the matching scheduled
    // call. Neither an arrival nor a fresh forecast can start an extra train.
    if (
      !enabled(t, day) &&
      (!row.departed ||
        row.from !== t.stops[0][0] ||
        row.to !== t.stops.at(-1)![0] ||
        row.dep === undefined ||
        at < row.dep - 5 * MIN ||
        at >= row.dep + 1440 * MIN)
    )
      continue
    const epoch = (m: number) => start(day) + m * MIN
    const matches = t.stops.flatMap(([station, a, d], i) =>
      station === code &&
      (row.arr === undefined || Math.abs(epoch(a) - row.arr) < 2 * MIN) &&
      (row.dep === undefined || Math.abs(epoch(d) - row.dep) < 2 * MIN)
        ? [i]
        : [],
    )
    if (matches.length !== 1 || (row.departed ? row.dep === undefined : row.arr === undefined))
      continue
    const index = matches[0]
    if ((index === 0 && !row.departed) || (index === t.stops.length - 1 && row.departed)) continue
    // A lone arrival does not mean a train sat at that platform until the
    // board was refreshed. Use the actual event clock for the projection.
    const calls = t.stops.map(([station_code, a, d], i) => ({
      station_code,
      stops: true,
      sch_arrival_tm: epoch(a) / 1000,
      sch_departure_tm: epoch(d) / 1000,
      ...(index === i && {
        curStn: true,
        arrived: row.arrived,
        departed: row.departed,
        actual_arrival_tm: row.arrived && row.eta !== undefined ? row.eta / 1000 : undefined,
        actual_departure_tm: row.departed && row.etd !== undefined ? row.etd / 1000 : undefined,
        platform: row.reportedPlatform ? row.platform : undefined,
      }),
    }))
    const id = runId(t, day)
    try {
      const fix = readReport(
        {
          train_number: t.num,
          start_date: dayString(day),
          curStn: code,
          lastUpdateIsoDate: new Date(at).toISOString(),
          days_schedule: calls,
        },
        t,
        day,
        now,
      )
      fix.board = true
      if (fix.eventStamp === undefined || !supersedes(result[id], fix)) continue
      if (result === previous) result = { ...previous }
      result[id] = fix
    } catch {
      // A bad clock must not drop the other trains on a busy board.
    }
  }
  return result
}
