import { trains, type Train, type Point } from './catalog.ts'
import { along, bearing, clamp, leg, route, type Route } from './geometry.ts'
import profiles from './profiles.json' with { type: 'json' }
import { MIN, start, today, sinceStart, weekday } from './time.ts'

export type Call = {
  arrival?: number
  departure?: number
  scheduledArrival?: number
  scheduledDeparture?: number
  arrived?: boolean
  departed?: boolean
  platform?: string
  skipped?: boolean
}
export type Anchor = { index: number; minute: number; km: number }
export type Fix = {
  stamp: number
  // The source can refresh without observing a new station event.
  eventStamp?: number
  eventIndex?: number
  network?: boolean
  board?: boolean
  bulletin?: boolean
  plannedCancellation?: boolean
  plannedRoute?: boolean
  revisedDeparture?: number
  // Inclusive limits in the original timetable. Never renumber calls.
  first?: number
  last?: number
  changedRoute?: 'diverted' | 'partial'
  held?: boolean
  disputed?: boolean
  checked: number
  station: string
  delay?: number
  eta: boolean
  completed?: boolean
  cancelled: boolean
  calls: Call[]
  times: Float64Array
  anchor?: Anchor
  day: number
  number: string
  unresolvedStop?: number
  delayEvent?: 'arrival' | 'departure'
  coaches?: string[]
  passed?: { code: string; minute: number }[]
}
export type Fixes = Record<string, Fix>
export type Phase =
  'waiting' | 'running' | 'stopped' | 'arrived' | 'cancelled' | 'changed' | 'unlisted'
export type Run = {
  train: Train
  id: string
  day: number
  mins: number
  index: number
  position: Point
  bearing: number
  halt: boolean
  phase: Phase
  km: number
  match: boolean
  speed: number
  speedKnown: boolean
  times: Float64Array
  fix?: Fix
}
export const speedText = (r: Run) => (!r.speedKnown ? '—' : '≈' + Math.round(r.speed))
export const enabled = (t: Train, day: number) =>
  !!(t.days & (1 << weekday(day))) &&
  (t.firstDay === undefined || day >= t.firstDay) &&
  (t.lastDay === undefined || day <= t.lastDay)
export const runId = (t: Train, day: number) => t.num + '@' + day
// Projection parameters are deliberately conservative. A timetable and a
// station report do not measure instantaneous speed or certify a line limit.
const parameters = (t: Train): number[] =>
  Object.hasOwn(profiles, t.motionClass)
    ? profiles[t.motionClass as keyof typeof profiles]
    : profiles.default
export const maxSpeed = (t: Train) => parameters(t)[0]
export function minimumMinutes(
  t: Train,
  length: number,
  depart = true,
  arrive = true,
  cap = Infinity,
) {
  const [ceiling, accel, brake] = parameters(t)
  const ramps = (depart ? 1 / accel : 0) + (arrive ? 1 / brake : 0)
  const metres = Math.max(0.1, length * 1000)
  const v = Math.min(Math.min(ceiling, cap) / 3.6, Math.sqrt((2 * metres) / ramps))
  return (metres / v + 0.5 * v * ramps) / 60
}
// A new ETA can shorten a historical run. It cannot, by itself, justify
// speeds above the baseline for an ordinary section. The packed timetable
// only crosses 100 where measured running times support it.
export function projectedMinimum(
  t: Train,
  i: number,
  length: number,
  depart = true,
  arrive = true,
) {
  const full = leg(t.stops[i][0], t.stops[i + 1][0]).total
  const duration = t.times[2 * i + 2] - t.times[2 * i + 1]
  const fast = !t.external && full >= 11.99 && duration < minimumMinutes(t, full, true, true, 99.5)
  const cap = fast ? maxSpeed(t) : 95
  return minimumMinutes(t, length, depart, arrive, cap)
}
// A compressed historical halt can imply an unrealistically early departure
// at a busy junction. Keep part of the scheduled wait in the forecast only.
export function expectedDwell(t: Train, i: number) {
  return Math.max(
    0.3,
    t.times[2 * i + 1] - t.times[2 * i],
    Math.min(6, t.stops[i][2] - t.stops[i][1]),
  )
}
export const inProgress = (r: Run) => r.phase === 'running' || r.phase === 'stopped'
export const unavailable = (r: Run) =>
  r.phase === 'cancelled' || r.phase === 'changed' || r.phase === 'unlisted'
export const waitingForDeparture = (r: Run) =>
  r.phase === 'waiting' &&
  (r.fix?.revisedDeparture !== undefined || !!r.fix?.held || r.fix?.first !== undefined)
export const hiddenPosition = (r: Run) => unavailable(r) || waitingForDeparture(r)
export function nextStopIndex(r: Run) {
  let i = r.phase === 'waiting' ? (r.fix?.first ?? 0) : r.index + 1
  while (i < (r.fix?.last ?? r.train.stops.length - 1) && r.fix?.calls[i]?.skipped) i++
  return i
}
export const canReport = (t: Train) =>
  /^\d{5}$/.test(t.num) && t.group !== 7 && !t.regional && !t.external
export const fresh = (fix: Fix | undefined, ts: number) =>
  !!fix && ts >= fix.stamp - 2 * MIN && ts - fix.stamp <= 30 * MIN
export const recentEvent = (fix: Fix | undefined, ts: number) =>
  fresh(fix, ts) &&
  fix?.eventStamp !== undefined &&
  ts >= fix.eventStamp &&
  ts - fix.eventStamp <= 30 * MIN

export const timesFor = (t: Train, f?: Fix) => f?.times ?? t.times
export function serving(fix: Fix | undefined, index: number, segment = false) {
  if (!fix) return true
  if (fix.cancelled || fix.changedRoute || fix.held) return false
  if (fix.completed && !fix.calls.at(-1)?.arrived) return false
  if (fix.first !== undefined && index < fix.first) return false
  if (fix.last !== undefined && (segment ? index >= fix.last : index > fix.last)) return false
  return segment || !fix.calls[index]?.skipped
}
export function distanceCovered(r: Run) {
  return route(r.train).starts[r.index] + r.km
}

// Solve distance = cruise speed × time minus both speed ramps. Corrections
// to the clock happen before interpolation. If reported history or an external
// schedule is physically inconsistent, retain the positions but hide the dial.
function profile(
  p: number,
  length: number,
  minutes: number,
  t: Train,
  depart: boolean,
  arrive: boolean,
) {
  const [, accel, brake] = parameters(t)
  const seconds = minutes * 60,
    metres = length * 1000
  const invA = depart ? 1 / accel : 0,
    invB = arrive ? 1 / brake : 0
  const peak =
    (2 * metres) / (seconds + Math.sqrt(Math.max(0, seconds ** 2 - 2 * metres * (invA + invB))))
  const a = (peak * invA) / seconds,
    b = (peak * invB) / seconds
  const credible = minutes + 0.00001 >= minimumMinutes(t, length, depart, arrive)
  if (!credible) return { d: clamp(p) * length, v: 0, credible: false }
  const v = peak * 3.6
  if (p <= 0) return { d: 0, v: depart ? 0 : v, credible }
  if (p >= 1) return { d: length, v: arrive ? 0 : v, credible }
  if (p < a) return { d: (peak * seconds * p * p) / (2 * a * 1000), v: (v * p) / a, credible }
  if (p > 1 - b)
    return {
      d: length - (peak * seconds * (1 - p) ** 2) / (2 * b * 1000),
      v: (v * (1 - p)) / b,
      credible,
    }
  return { d: (peak * seconds * (p - a / 2)) / 1000, v, credible }
}
export function traverse(
  t: Train,
  i: number,
  minute: number,
  kms: number,
  times: Float64Array,
  anchor?: Anchor,
  calls?: Call[],
) {
  let from = times[i * 2 + 1],
    to = times[i * 2 + 2],
    a = 0,
    b = kms
  let departing = !calls?.[i]?.skipped,
    arriving = !calls?.[i + 1]?.skipped
  if (
    anchor?.index === i &&
    anchor.minute > from &&
    anchor.minute < to &&
    anchor.km > 0 &&
    anchor.km < kms
  ) {
    if (minute >= anchor.minute) {
      a = anchor.km
      from = anchor.minute
      departing = false
    } else {
      b = anchor.km
      to = anchor.minute
      arriving = false
    }
  }
  const duration = to - from
  const result = profile(
    duration > 0 ? (minute - from) / duration : 1,
    b - a,
    Math.max(0.01, duration),
    t,
    departing,
    arriving,
  )
  const supported =
    times === t.times ||
    result.v < 99.5 ||
    duration + 0.00001 >= projectedMinimum(t, i, b - a, departing, arriving)
  return { d: a + result.d, v: result.v, credible: result.credible && supported }
}
export function passingMinute(
  t: Train,
  index: number,
  distance: number,
  times: Float64Array,
  anchor?: Anchor,
  calls?: Call[],
) {
  let a = times[index * 2 + 1],
    b = times[index * 2 + 2]
  const len = leg(t.stops[index][0], t.stops[index + 1][0]).total
  if (distance <= 0) return a
  if (distance >= len) return b
  for (let k = 0; k < 17; k++) {
    const m = (a + b) / 2
    if (traverse(t, index, m, len, times, anchor, calls).d < distance) a = m
    else b = m
  }
  return (a + b) / 2
}
export function run(t: Train, day: number, ts: number, fix?: Fix): Run {
  const mins = sinceStart(day, ts),
    s = t.stops
  const times = timesFor(t, fix)
  const first = fix?.first ?? 0,
    last = fix?.last ?? s.length - 1
  let lo = first,
    hi = last
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1
    if (mins >= times[mid * 2]) lo = mid
    else hi = mid
  }
  // A shared date can fall outside the inferred calendar. Keep the itinerary
  // at the origin for framing without inventing a position or cancellation.
  const unlisted = !fix && (t.external || !enabled(t, day))
  const i =
      unlisted || fix?.cancelled || fix?.changedRoute || fix?.held
        ? first
        : fix?.completed
          ? last - 1
          : lo,
    l = leg(s[i][0], s[i + 1][0])
  let phase: Phase
  if (unlisted) phase = 'unlisted'
  else if (fix?.cancelled) phase = 'cancelled'
  else if (fix?.changedRoute) phase = 'changed'
  else if (fix?.completed) phase = 'arrived'
  else if (fix?.held || mins < times[first * 2 + 1]) phase = 'waiting'
  else if (mins >= times[last * 2]) phase = 'arrived'
  else phase = mins < times[2 * i + 1] ? 'stopped' : 'running'
  const { d, v, credible } =
    phase === 'running'
      ? traverse(t, i, mins, l.total, times, fix?.anchor, fix?.calls)
      : { d: phase === 'arrived' ? l.total : 0, v: 0, credible: true }
  const speedKnown =
    !unlisted &&
    phase !== 'cancelled' &&
    phase !== 'changed' &&
    !fix?.held &&
    credible &&
    (l.match || phase !== 'running') &&
    fix?.unresolvedStop !== i
  const before = along(l, d - 0.06),
    after = along(l, d + 0.06)
  return {
    train: t,
    id: runId(t, day),
    day,
    mins,
    index: i,
    position: along(l, d),
    km: d,
    bearing: bearing(before, after),
    speed: v,
    phase,
    halt: phase !== 'running',
    match: l.match,
    speedKnown,
    times,
    fix,
  }
}
export function onMap(
  t: Train,
  ts: number,
  fixes: Fixes | undefined,
  callback: (t: Train, day: number, fix: Fix | undefined) => void,
) {
  const d = today(ts)
  let m = sinceStart(d, ts)
  const last = t.times.length - 2
  for (let day = d; day >= d - 6; day--, m += 1440) {
    if (!fixes && m >= t.times[last]) break
    const f = fixes?.[runId(t, day)]
    if (!enabled(t, day) && !f) continue
    const times = timesFor(t, f)
    if (f?.cancelled || f?.completed || f?.changedRoute || f?.held) continue
    if (m >= times[(f?.first ?? 0) * 2 + 1] && m < times[f?.last === undefined ? last : f.last * 2])
      callback(t, day, f)
  }
}
export function active(ts: number, fixes: Fixes) {
  const list: Run[] = []
  const add = (t: Train, d: number, f?: Fix) => list.push(run(t, d, ts, f))
  // Skip allocating a run key for unaffected trains and days on each tick.
  const checked = new Set(Object.values(fixes).map((f) => f.number))
  for (const t of trains) onMap(t, ts, checked.has(t.num) ? fixes : undefined, add)
  return list
}
export function closestDay(t: Train, ts: number, fixes: Fixes = {}) {
  const base = today(ts)
  let found: number | undefined
  onMap(t, ts, fixes, (_, d) => {
    found ??= d
  })
  if (found !== undefined) return found
  for (let delta = 0; delta <= 8; delta++) {
    const day = base + delta,
      f = fixes[runId(t, day)]
    if (
      enabled(t, day) &&
      !f?.cancelled &&
      !f?.completed &&
      start(day) + timesFor(t, f)[1] * MIN >= ts
    )
      return day
  }
  return base
}
export function progress(r: Run, trip: Route = route(r.train)) {
  return clamp((trip.starts[r.index] + r.km) / (trip.total || 1))
}
export const eventTime = (day: number, minute: number) => start(day) + minute * MIN
export function dayForStop(t: Train, index: number, ts: number, offset = 0) {
  return today(ts + offset * MIN - t.times[2 * index] * MIN)
}
export const durationOf = (t: Train) => t.stops.at(-1)![1] - t.stops[0][2]
