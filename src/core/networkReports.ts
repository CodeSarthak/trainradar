import { numbered, point, stations, type Point, type Train } from './catalog.ts'
import { km as distanceKm, nearestOn, route } from './geometry.ts'
import {
  enabled,
  expectedDwell,
  fresh,
  passingMinute,
  runId,
  type Fix,
  type Fixes,
} from './motion.ts'
import { record, timestamp } from './reportFields.ts'
import { MIN, today, sinceStart } from './time.ts'

export type MapReports = { issued: number; fixes: Fixes; received: number }

type Match = { index: number; km: number; error: number; recovered?: boolean }

// Some pass-through stations use a different kilometre origin from the
// next booked stop. Only override that conflict with two independently
// located stations in the right order on one fitted section.
function stationPair(
  t: Train,
  i: number,
  station: string,
  next: string,
  at: number,
  approach: boolean,
) {
  const leg = route(t).legs[i]
  if (!stations[station] || !stations[next] || station === next) return false
  const from = nearestOn(leg, point(station))
  const to = nearestOn(leg, point(next))
  // A passing station can be reported at its approach signal. Only allow
  // a short longitudinal offset on a long fitted section when the other end
  // is the next booked stop. The lateral and station checks still apply.
  const margin =
    approach && next === t.stops[i + 1][0] && from.at >= 5 && to.at - from.at >= 10 ? 2.5 : 0.65
  return (
    from.distance <= 0.65 &&
    to.distance <= 0.65 &&
    to.at > from.at + 0.25 &&
    at >= from.at - margin &&
    at <= to.at + 0.65
  )
}

// The provider can give an intermediate signal box instead of a booked
// stop. Use the clock and along-route kilometres to disambiguate crossings,
// then project onto the local rail geometry. Never draw raw coordinates.
function locate(
  t: Train,
  p: Point,
  booked: number,
  station: string,
  next: string,
  fromKm: number,
  toKm: number,
  departed: boolean,
) {
  const trip = route(t)
  const named = t.stops.some(([code]) => code === station)
  let best: Match | undefined
  let alternative: Match | undefined
  for (let i = 0; i < trip.legs.length; i++) {
    const leg = trip.legs[i]
    if (!leg.match || !leg.total || booked < t.stops[i][1] - 60) continue
    const late = booked > t.stops[i + 1][2] + 60
    if (late && (station !== t.stops[i][0] || next !== t.stops[i + 1][0])) continue
    if (named && t.stops[i][0] !== station && t.stops[i + 1][0] !== station) continue
    const { at, distance } = nearestOn(leg, p)
    if (distance > 1.2) continue
    const position = trip.starts[i] + at
    const tolerance = Math.max(12, fromKm * 0.06)
    const conflict = fromKm > toKm || position < fromKm - tolerance || position > toKm + tolerance
    if (conflict || t.regional) {
      // Suburban numbers can belong to a different timetable. Require the
      // ordered pair even when its reported kilometre values look reasonable.
      const approach =
        departed &&
        !t.regional &&
        !named &&
        fromKm > toKm &&
        booked >= t.stops[i][2] - 2 &&
        booked <= t.stops[i + 1][1] + 2
      if (late || distance > 0.65 || !stationPair(t, i, station, next, at, approach)) continue
      if (conflict && Math.abs(position - toKm) > leg.total + Math.max(30, position * 0.15))
        continue
      if (conflict && Math.abs(position - fromKm) > Math.max(30, position * 0.25)) {
        // Different kilometre origins can put the current marker well past
        // the next one. Require a position at the named station itself, a
        // consistent booked destination for this leg and a close clock.
        const departure = t.stops[i][2]
        const planned = departure + (t.stops[i + 1][1] - departure) * (at / leg.total)
        if (
          !departed ||
          t.regional ||
          fromKm <= toKm ||
          next !== t.stops[i + 1][0] ||
          Math.abs(trip.starts[i + 1] - toKm) > Math.max(12, toKm * 0.06) ||
          Math.abs(position - fromKm) > Math.max(200, position / 3) ||
          distanceKm(p, point(station)) > 0.65 ||
          Math.abs(booked - planned) > 12
        )
          continue
      }
      if (t.regional && (booked < t.stops[i][1] - 10 || booked > t.stops[i + 1][2] + 10)) continue
      if (alternative) return
      alternative = { index: i, km: at, error: distance, recovered: true }
      continue
    }
    // Delay can describe the previous departure. A long section may take
    // hours more than scheduled. Accept a late point only if both named
    // stops, both rail distances and the fitted travel clock agree.
    if (late) {
      if (
        Math.abs(trip.starts[i] - fromKm) > tolerance ||
        Math.abs(trip.starts[i + 1] - toKm) > Math.max(12, toKm * 0.06)
      )
        continue
      const elapsed = passingMinute(t, i, at, t.times) - t.times[2 * i + 1]
      if (Math.abs(booked - t.stops[i][2] - elapsed) > 10) continue
    }
    // Near a station prefer its outgoing section. Never switch tracks at
    // a nearby parallel line without corroborating route progress.
    const end = t.stops[i + 1][0] === station
    if (end && leg.total - at > 1.2) continue
    const error = distance + (end ? 0.1 : 0) + Math.abs(position - fromKm) * 0.001
    if (!best || error < best.error) best = { index: i, km: at, error }
  }
  return best ?? alternative
}

function mapFix(row: unknown[], stamp: number, issued: number, now: number): Fix | undefined {
  const [num, , offset, lat, lng, , delay, departed, live, station, fromKm, next, toKm] = row
  if (
    row.length !== 14 ||
    live !== 1 ||
    typeof num !== 'string' ||
    !/^\d{5}[A-Z]?$/.test(num) ||
    typeof offset !== 'number' ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 6 ||
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !(lat >= 6 && lat <= 38 && lng >= 67 && lng <= 99) ||
    typeof delay !== 'number' ||
    !Number.isInteger(delay) ||
    delay < -180 ||
    delay > 2880 ||
    (departed !== 1 && departed !== 0) ||
    typeof station !== 'string' ||
    !/^[A-Z0-9]{1,7}$/.test(station) ||
    typeof next !== 'string' ||
    typeof fromKm !== 'number' ||
    typeof toKm !== 'number' ||
    !(fromKm >= 0 && fromKm <= 6000 && toKm >= 0 && toKm <= 6000) ||
    !Number.isSafeInteger(stamp) ||
    stamp > Math.min(issued, now) + MIN ||
    now - stamp > 90 * MIN
  )
    return
  const t = numbered.get(num)
  const day = today(issued) - offset
  if (!t || t.external || !enabled(t, day)) return
  const minute = sinceStart(day, Math.min(now, stamp))
  const booked = minute - delay
  if (minute < t.stops[0][2] - 2 || booked < t.stops[0][2] - 30) return
  const match = locate(t, [lng, lat], booked, station, next, fromKm, toKm, departed === 1)
  if (!match) return
  const { index: i, km } = match
  const trip = route(t)
  // A plausible coordinate can still be hundreds of kilometres too far
  // along the correct leg. Allow clock and map error above the fastest class.
  const kmPerMinute = 180 / 60
  if (trip.starts[i] + km > 5 + Math.max(0, minute - t.stops[0][2]) * kmPerMinute) return
  const origin = t.stops[i][0] === station && km <= 0.35
  // A long non-stop section can go well over half an hour without a
  // new station report. Use an older point only to project forward from
  // a matching booked departure. An arbitrary stale position cannot qualify.
  if (
    now - stamp > 30 * MIN &&
    (match.recovered ||
      !origin ||
      !departed ||
      Math.abs(booked - t.stops[i][2]) > 2 ||
      next !== t.stops[i + 1][0])
  )
    return
  const held = !departed && origin && i === 0
  const along = origin ? 0 : km
  const at = passingMinute(t, i, along, t.times)
  // A new map timestamp can repeat a station's old departure coordinate.
  // Project from the implied clock only at the exact station, never from
  // a moving point. The delay is still an estimate, not an actual event.
  const departure = t.stops[i][2] + delay
  const elapsed = minute - departure
  // A reused arrival delay can imply a departure so early that the train
  // would already have left the next station. Keep the observed clock in
  // that case, with one minute for the provider's clock precision.
  const toNextDeparture = t.times[2 * i + 3] - t.times[2 * i + 1]
  const useDeparture =
    origin &&
    departed &&
    elapsed >= 0 &&
    elapsed <= Math.min(30, toNextDeparture + 1) &&
    next === t.stops[i + 1][0] &&
    departure >= t.stops[0][2]
  const delta = (useDeparture ? departure : minute) - at
  // The feed's speed and update timestamp do not certify a station event.
  // Fit the expected movement through this point and preserve booked waits.
  const times = t.times.map((v) => v + delta)
  if (!departed && origin) {
    times[2 * i] = Math.min(minute, Math.max(times[2 * i], t.stops[i][1] + delay))
    times[2 * i + 1] = Math.max(
      // A halt is not a departure. Don't backdate movement from this
      // stop just because the timetable says it was due to leave.
      sinceStart(day, Math.min(issued, now)) + 1,
      minute + 1,
      t.stops[i][2] + delay,
      times[2 * i] + expectedDwell(t, i),
    )
  }
  for (let k = i + 1; k < t.stops.length; k++) {
    const a = times[2 * k - 1] + (t.times[2 * k] - t.times[2 * k - 1])
    const wait = expectedDwell(t, k)
    times[2 * k] = a
    times[2 * k + 1] = k === t.stops.length - 1 ? a : Math.max(t.stops[k][2], a + wait)
  }
  return {
    network: true,
    held,
    number: num,
    day,
    checked: now,
    stamp: useDeparture ? Math.min(stamp, now) - elapsed * MIN : stamp,
    station,
    delay,
    eta: true,
    cancelled: false,
    times,
    calls: [],
    eventIndex: i,
    unresolvedStop: !departed && origin ? i : undefined,
    anchor: along > 0 && along < trip.legs[i].total ? { index: i, minute, km: along } : undefined,
  }
}

export function readNetwork(raw: unknown, now: number, prior?: MapReports): MapReports {
  const wrapper = record(raw),
    meta = record(wrapper.meta)
  const issued = timestamp(meta.timestamp),
    rows = wrapper.data,
    observed = meta.observedAtMs
  // The individual clocks are aligned to rows, not train numbers. Shifting
  // them even by one row could make a stale run look current.
  if (
    wrapper.success === false ||
    issued === undefined ||
    issued > now + MIN ||
    issued < now - 15 * MIN ||
    (prior && issued < prior.issued) ||
    !Array.isArray(rows) ||
    rows.length > 12000 ||
    !Array.isArray(observed) ||
    observed.length !== rows.length ||
    (meta.total !== undefined && meta.total !== rows.length)
  )
    throw Error('Incomplete network report')
  if (prior && issued === prior.issued) return prior
  const fixes: Fixes = {}
  const ambiguous = new Set<string>()
  for (const [index, row] of rows.entries()) {
    if (!Array.isArray(row)) continue
    const fix = mapFix(row, observed[index], issued, now)
    if (!fix) continue
    const id = runId(numbered.get(fix.number)!, fix.day)
    if (ambiguous.has(id)) continue
    const other = fixes[id]
    if (other && other.stamp === fix.stamp) {
      ambiguous.add(id)
      delete fixes[id]
    } else if (!other || other.stamp < fix.stamp) fixes[id] = fix
  }
  // A new batch may omit a service or include an older sample for it.
  // Keep the previous point only within its original freshness window.
  for (const [id, previous] of Object.entries(prior?.fixes ?? {})) {
    if (!fresh(previous, now)) continue
    const next = fixes[id]
    if (
      !next ||
      next.stamp <= previous.stamp ||
      (next.eventIndex ?? -1) < (previous.eventIndex ?? -1) ||
      (next.eventIndex === previous.eventIndex &&
        (next.anchor?.km ?? 0) + 1.2 < (previous.anchor?.km ?? 0))
    ) {
      fixes[id] = previous
    }
  }
  return { issued, fixes, received: rows.length }
}

// Prefer a confirmed event over an aggregate estimate. A cached forecast
// without an event cannot displace a recent, route-matched observation.
export function combineReports(local: Fixes, network: MapReports | undefined): Fixes {
  if (!network) return local
  const result = { ...network.fixes }
  for (const [id, fix] of Object.entries(local)) {
    const mark = result[id]
    if (
      !mark ||
      fix.cancelled ||
      fix.completed ||
      fix.changedRoute ||
      (fix.held && fix.stamp >= mark.stamp) ||
      (fix.eventStamp !== undefined &&
        (fix.eventStamp >= mark.stamp - 10 * MIN ||
          (fix.eventIndex ?? -1) > (mark.eventIndex ?? -1)))
    ) {
      result[id] = fix
      continue
    }
    // Preserve useful call-level evidence without upgrading the position
    // to a confirmed departure. Skip times that contradict the map clock.
    const i = mark.eventIndex ?? 0
    if (fix.calls.length) {
      const calls = fix.calls.map((c, j) =>
        j <= i && (c.departed ? c.departure : c.arrival)! <= mark.times[2 * i + 1]
          ? c
          : { platform: c.platform, skipped: c.skipped },
      )
      result[id] = { ...mark, calls, coaches: fix.coaches }
    }
  }
  return result
}
