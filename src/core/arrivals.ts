import { numbered, point, type Train } from './catalog.ts'
import { route, km } from './geometry.ts'
import { enabled, runId, type Fix, type Fixes } from './motion.ts'
import { record, timestamp, type Obj } from './reportFields.ts'
import { DAY, MIN, dayString, start, today } from './time.ts'

// A completion is a status, not a measured arrival time. In particular,
// ended_at can be the time the provider closed its record.
export function completion(t: Train, day: number, stamp: number, now: number): Fix | undefined {
  const departure = start(day) + t.stops[0][2] * MIN
  if (stamp > now || stamp < now - DAY || stamp < departure + (route(t).total / 3 - 2) * MIN) return
  return {
    number: t.num,
    day,
    station: t.stops.at(-1)![0],
    stamp,
    checked: now,
    times: t.times,
    calls: [],
    completed: true,
    cancelled: false,
    eta: true,
  }
}

// Some short routes use a different kilometre origin. Allow a bounded
// difference only at the scheduled destination with separate timetable,
// station flag and coordinate checks. An intermediate 'arrived' row may
// be a closed feed record for a train still running.
function terminalMatches(r: Obj, t: Train, day: number, stamp: number) {
  const total = route(t).total
  if (typeof r.km !== 'number' || !Number.isFinite(r.km) || r.km < 0) return false
  const gap = Math.abs(r.km - total)
  if (gap <= Math.max(5, total * 0.12)) return true
  const last = t.stops.at(-1)!
  const scheduled = start(day) + last[1] * MIN
  const arrival = timestamp(r.arrives_at)
  if (
    gap > Math.min(50, total * 0.2) ||
    r.at_station !== true ||
    r.from !== t.stops[0][0] ||
    r.to !== last[0] ||
    arrival === undefined ||
    Math.abs(arrival - scheduled) > 5 * MIN ||
    stamp < scheduled - 30 * MIN ||
    typeof r.lng !== 'number' ||
    typeof r.lat !== 'number' ||
    r.lng < 65 ||
    r.lng > 100 ||
    r.lat < 5 ||
    r.lat > 40
  )
    return false
  return km(point(last[0]), [r.lng, r.lat]) <= 0.35
}

export function readArrivals(raw: unknown, now: number, prior: Fixes = {}): Fixes {
  const response = record(raw)
  const { runs, count } = record(response.data ?? response)
  if (
    response.success === false ||
    !Array.isArray(runs) ||
    runs.length > 20000 ||
    (count !== undefined && count !== runs.length)
  )
    throw Error('Incomplete arrivals')
  const result: Fixes = {}
  for (const [id, fix] of Object.entries(prior)) {
    if (fix.stamp >= now - DAY) result[id] = fix
  }
  for (const row of runs) {
    const r = record(row)
    if (
      r.status !== 'arrived' ||
      typeof r.train_no !== 'string' ||
      typeof r.start_date !== 'string' ||
      !/^\d{4}-\d\d-\d\d$/.test(r.start_date)
    )
      continue
    const t = numbered.get(r.train_no)
    const day = Date.parse(r.start_date) / DAY
    if (
      !t ||
      t.external ||
      !Number.isInteger(day) ||
      day < today(now) - 6 ||
      day > today(now) ||
      dayString(day) !== r.start_date ||
      !enabled(t, day) ||
      (r.from != null && r.from !== t.stops[0][0]) ||
      (r.to != null && r.to !== t.stops.at(-1)![0]) ||
      r.cur_stn !== t.stops.at(-1)![0]
    )
      continue
    const stamp = timestamp(r.source_updated_at)
    const end = timestamp(r.ended_at)
    const departure = timestamp(r.departs_at)
    if (
      stamp === undefined ||
      stamp < now - DAY ||
      end === undefined ||
      end > now ||
      end < stamp - MIN ||
      departure === undefined ||
      Math.abs(departure - (start(day) + t.stops[0][2] * MIN)) > 5 * MIN
    )
      continue
    if (!terminalMatches(r, t, day, stamp)) continue
    const fix = completion(t, day, stamp, now)
    const id = runId(t, day)
    if (fix && (!result[id] || result[id].stamp < stamp)) result[id] = fix
  }
  return result
}

// A cached map refresh or the absence of an entry on a later page cannot
// restart a completed run. Keep notices and more specific station evidence.
export function applyArrivals(fixes: Fixes, arrivals?: Fixes): Fixes {
  if (!arrivals) return fixes
  const result = { ...fixes }
  for (const [id, end] of Object.entries(arrivals)) {
    const prior = result[id]
    if (
      prior &&
      (prior.cancelled ||
        prior.completed ||
        prior.changedRoute ||
        prior.first !== undefined ||
        prior.last !== undefined ||
        (prior.revisedDeparture ?? 0) >= end.stamp ||
        (prior.eventStamp ?? 0) >= end.stamp ||
        (prior.held && prior.stamp >= end.stamp))
    )
      continue
    result[id] = end
  }
  return result
}
