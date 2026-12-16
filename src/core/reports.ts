import { type Stop, type Train, makeTrain, stations, point, numbered } from './catalog.ts'
import { leg, nearestOn, route, indexAt } from './geometry.ts'
import { minimumMinutes, projectedMinimum, type Fix, type Call, type Anchor } from './motion.ts'
import { dayString, MIN, sinceStart, today, DAY, start } from './time.ts'

// All remote requests originate from a selection or an explicit search. Keep
// the shared provider out of map animation, polling and bulk data generation.
type Obj = Record<string, unknown>
const record = (o: unknown): Obj => (o && typeof o === 'object' ? (o as Obj) : {})
const items = (o: unknown): Obj[] => (Array.isArray(o) ? o.map(record) : [])
const text = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
const numeric = (v: unknown) => (text(v) && Number.isFinite(Number(v)) ? Number(v) : undefined)
const codeOf = (o: Obj) =>
  text(o.station_code ?? o.stationCode ?? o.stn_code ?? o.code).toUpperCase()
const pending = new Map<string, Promise<unknown>>()
const memory = new Map<string, { stamp: number; data: unknown }>()
let lastRequest = 0
export async function request(
  path: 'train/live/status' | 'station/live' | 'train/schedule' | 'search/route',
  body: Obj,
) {
  const key = path + JSON.stringify(body)
  const previous = memory.get(key)
  if (previous && Date.now() - previous.stamp < 60_000) return previous.data
  if (pending.has(key)) return pending.get(key)!
  if (Date.now() - lastRequest < 280) throw Error('Please wait a moment before checking again.')
  lastRequest = Date.now()
  const current = (async () => {
    const response = await fetch('https://lokox.devh.in/api/v1/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
    })
    if (!response.ok) throw Error('No report')
    const data: unknown = await response.json()
    if (memory.size > 18) memory.delete(memory.keys().next().value!)
    memory.set(key, { stamp: Date.now(), data })
    return data
  })()
  pending.set(key, current)
  try {
    return await current
  } finally {
    pending.delete(key)
  }
}
export const statusFor = async (t: Train, day: number) =>
  readReport(
    await request('train/live/status', {
      train_number: t.num,
      date: dayString(day),
      provider: 'wimt',
    }),
    t,
    day,
  )

function epochMinute(day: number, stamp: unknown) {
  const n = numeric(stamp)
  if (!n) return undefined
  const m = sinceStart(day, n > 1e12 ? n : n * 1000)
  return m >= -90 && m <= 8 * 1440 ? m : undefined
}
function coachesOf(obj: Obj) {
  const raw =
    obj.rake ??
    obj.coach_position ??
    obj.coachPosition ??
    obj.coach_layout ??
    obj.coach_sequence ??
    obj.coaches
  const parts =
    typeof raw === 'string'
      ? raw.split(/[-, |]+/)
      : Array.isArray(raw)
        ? raw.map((c) => text(record(c).code || record(c).coach_number || c))
        : []
  const codes = parts.map((v) => v.toUpperCase()).filter((v) => /^[A-Z0-9]{1,6}$/.test(v))
  return codes.length >= 3 && codes.length <= 30 ? codes : undefined
}
function readCall(r: Obj, day: number, observed: number, before: boolean, here: boolean): Call {
  const arrival = epochMinute(day, r.actual_arrival_tm)
  const rawDeparture = epochMinute(day, r.actual_departure_tm)
  // A scheduled departure sometimes survives after an actual late arrival.
  // It cannot be a departure if it happened before the train arrived.
  const impossible = arrival !== undefined && rawDeparture !== undefined && rawDeparture < arrival
  const departure = impossible ? undefined : rawDeparture
  const platform = text(r.platform)
  const measured = (v: number | undefined) =>
    v !== undefined &&
    (before || here) &&
    v <= observed + 0.25 &&
    r.source !== 'eta' &&
    r.eta !== true
  return {
    arrival,
    departure,
    arrived: measured(arrival) && r.arrived !== false,
    departed:
      measured(departure) &&
      r.departed !== false &&
      !(
        here &&
        r.stops === true &&
        r.departed !== true &&
        departure === epochMinute(day, r.sch_departure_tm) &&
        arrival !== undefined &&
        arrival > observed - 2
      ),
    scheduledArrival: epochMinute(day, r.sch_arrival_tm),
    scheduledDeparture: epochMinute(day, r.sch_departure_tm),
    platform:
      platform && /^[\w\-/]{1,6}$/.test(platform) && !['0', '-', 'NA'].includes(platform)
        ? platform
        : undefined,
    skipped: r.cancelled === true || r.is_cancelled === true,
  }
}
export function readReport(raw: unknown, t: Train, day: number, now = Date.now()): Fix {
  const data = record(raw)
  const o = record(data.data ?? data)
  const date = dayString(day)
  const d = text(o.start_date)
  const n = text(o.train_number)
  if ((d && d !== date && d !== date.split('-').reverse().join('-')) || (n && n !== t.num))
    throw Error('Different run')
  if (
    (o.source_station && text(o.source_station) !== t.stops[0][0]) ||
    (o.destination_station && text(o.destination_station) !== t.stops.at(-1)![0])
  )
    throw Error('Route changed')
  const stamp = Date.parse(text(o.lastUpdateIsoDate))
  if (!Number.isFinite(stamp) || stamp > now + 2 * MIN || now - stamp > 30 * MIN)
    throw Error('Old report')
  const rows = items(o.days_schedule)
  let cur = rows.findIndex((r) => r.curStn === true)
  if (cur < 0) cur = rows.findIndex((r) => codeOf(r) === text(o.curStn))
  const cancelled = o.cancelled === true || o.is_cancelled === true || o.status === 'CANCELLED'
  if ((cur < 0 || !rows.length) && !cancelled) throw Error('No report')
  const observed = sinceStart(day, stamp)
  const times = t.times.slice(),
    station = codeOf(rows[cur] || {}) || text(o.curStn)
  const eta = o.eta === true
  const calls: Call[] = []
  const positions: number[] = []
  let last = -1
  for (const [code] of t.stops) {
    const ix = rows.findIndex((r, i) => i > last && codeOf(r) === code)
    if (ix >= 0) last = ix
    positions.push(ix)
    calls.push(ix >= 0 ? readCall(rows[ix], day, observed, ix < cur, ix === cur) : {})
  }
  if (!cancelled && positions.filter((i) => i >= 0).length < 2) throw Error('Route mismatch')
  const curr = rows[cur] || {}
  const latest = readCall(curr, day, observed, true, true)
  const delayEvent = latest.departed ? 'departure' : latest.arrived ? 'arrival' : undefined
  const time = latest.departed ? latest.departure : latest.arrived ? latest.arrival : undefined
  const booked = latest.departed
    ? latest.scheduledDeparture
    : latest.arrived
      ? latest.scheduledArrival
      : undefined
  const difference =
    time !== undefined && booked !== undefined ? Math.trunc(time - booked) : undefined
  const value = latest.departed
    ? numeric(curr.delay_in_departure)
    : latest.arrived
      ? numeric(curr.delay_in_arrival)
      : undefined
  const delay =
    difference !== undefined && (value === undefined || Math.abs(value - difference) > 1)
      ? difference
      : value
  const trip = route(t)
  const reportedDistance = numeric(o.distance)
  const totalFromFeed = numeric(rows.at(-1)?.distance)
  const total =
    reportedDistance !== undefined &&
    reportedDistance >= 0 &&
    totalFromFeed &&
    trip.total > 0 &&
    reportedDistance <= totalFromFeed &&
    Math.abs(totalFromFeed - trip.total) / trip.total < 0.12
      ? (reportedDistance * trip.total) / totalFromFeed
      : undefined
  const currentIndex = cur >= 0 ? positions.indexOf(cur) : -1
  const currentAtStation =
    currentIndex >= 0 &&
    currentIndex < trip.legs.length &&
    (total === undefined ||
      Math.abs(total - trip.starts[currentIndex]) <
        Math.min(0.8, trip.legs[currentIndex].total * 0.23))
  const unresolvedStop =
    currentAtStation && latest.arrived && !latest.departed && !cancelled ? currentIndex : undefined
  // Grow only the forecast part of a run. A late position invalidates past
  // ETAs. Use the typical running time rather than racing to the old ETA.
  function travel(i: number, fraction = 1) {
    const length = trip.legs[i].total * fraction
    const typical = (t.times[2 * i + 2] - t.times[2 * i + 1]) * fraction
    const physical = projectedMinimum(t, i, length, fraction === 1, true)
    return Math.max(physical, typical)
  }
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i],
      s = t.stops[i]
    const future = positions[i] > cur && cur >= 0
    const scheduled = c.scheduledArrival ?? s[1]
    const adjusted = delay !== undefined ? scheduled + delay : times[2 * i]
    const prev = times[2 * i - 1]
    if (i && c.arrived && c.arrival! <= prev && calls[i - 1].departed) c.arrived = false
    if (i && c.departed && c.departure! <= prev && calls[i - 1].departed) c.departed = false
    let a = c.arrived ? c.arrival! : future ? (c.arrival ?? adjusted) : times[i * 2]
    const dwell = Math.max(0.3, Math.min(2, s[2] - s[1]))
    if (i && !c.arrived && future) {
      const typical = travel(i - 1)
      const clockMin = projectedMinimum(t, i - 1, trip.legs[i - 1].total)
      const invalid = a <= observed || a - prev < clockMin || a - prev < 0.66 * typical
      a = Math.max(observed, prev + (invalid || unresolvedStop === i - 1 ? typical : clockMin), a)
    }
    let b = c.departed
      ? c.departure!
      : future || c.arrived
        ? (c.departure ?? Math.max(c.scheduledDeparture ?? s[2], a + dwell))
        : times[i * 2 + 1]
    if (!c.departed && (future || c.arrived))
      b = Math.max(b, a + dwell, c.scheduledDeparture ?? s[2])
    if (unresolvedStop === i) b = Math.max(observed + dwell, b)
    times[2 * i] = i === 0 ? b : Math.max(prev + 0.05, a)
    times[2 * i + 1] = i === calls.length - 1 ? times[2 * i] : Math.max(times[2 * i], b)
  }
  let anchor: Anchor | undefined
  if (!cancelled && total !== undefined && total > 0 && unresolvedStop === undefined) {
    const i = indexAt(trip.starts, total)
    if (
      (currentIndex < 0 || i === currentIndex) &&
      observed > times[2 * i + 1] &&
      observed < times[2 * i + 2] + 45 &&
      total - trip.starts[i] > 0.025
    ) {
      anchor = { minute: observed, index: i, km: total - trip.starts[i] }
    }
  }
  // A dated intermediate station can anchor a train even when the provider
  // has no usable distance field. It must be close to this very rail segment.
  if (!anchor && stations[station] && cur >= 0) {
    const i = positions.findLastIndex((v) => v !== -1 && v <= cur)
    if (i >= 0 && i < positions.length - 1 && positions[i] !== cur) {
      const location = nearestOn(trip.legs[i], point(station))
      const minute = latest.departed
        ? latest.departure
        : latest.arrived
          ? latest.arrival
          : undefined
      if (
        location.distance < 0.65 &&
        minute !== undefined &&
        minute > times[2 * i + 1] &&
        minute < times[2 * i + 2]
      ) {
        anchor = { minute, index: i, km: location.at }
      }
    }
  }
  if (anchor) {
    const { minute, index: i, km } = anchor
    const before = minute - times[2 * i + 1]
    if (before < minimumMinutes(t, km, true, false) || km >= trip.legs[i].total) anchor = undefined
    else {
      const remaining = trip.legs[i].total - km
      const planned = times[2 * i + 2] - minute
      const typical = travel(i, remaining / trip.legs[i].total)
      const invalid =
        planned < projectedMinimum(t, i, remaining, false, true) || planned < typical * 0.68
      const soonest = minute + (invalid ? typical : planned)
      const adjust = Math.max(0, soonest - times[2 * i + 2])
      for (let j = 2 * i + 2; j < times.length; j++) times[j] += adjust
    }
  }
  const passed = rows
    .slice(0, cur + 1)
    .filter((r) => r.stops === false && r.source !== 'eta')
    .flatMap((r) => {
      const minute = epochMinute(day, r.actual_departure_tm ?? r.actual_arrival_tm)
      return minute !== undefined && minute <= observed ? [{ code: codeOf(r), minute }] : []
    })
  return {
    stamp,
    station,
    delay,
    delayEvent,
    unresolvedStop,
    checked: now,
    day,
    number: t.num,
    times,
    calls,
    eta,
    cancelled,
    anchor,
    passed,
    coaches: coachesOf(o),
  }
}

function readClock(v: unknown) {
  const match = /^(\d{1,2}):(\d{2})(?::\d\d)?$/.exec(text(v))
  return match && +match[1] < 48 && +match[2] < 60 ? +match[1] * 60 + +match[2] : undefined
}
export function parseSchedule(raw: unknown, num: string, forDay: number): Train {
  const envelope = record(raw)
  const res = envelope.data ?? raw
  const o = record(res)
  if (o.train_number && text(o.train_number) !== num) throw Error('Different service')
  const rows = items(
    Array.isArray(res)
      ? res
      : (o.schedule ?? o.days_schedule ?? o.stations ?? o.route ?? o.train_schedule),
  )
  const stops: Stop[] = []
  for (const r of rows) {
    if (r.stops === false || r.is_stop === false || r.halt === false) continue
    const c = codeOf(r)
    if (!stations[c]) continue
    const a = readClock(
      r.arr_time ?? r.sch_arrival_time ?? r.arrival_time ?? r.arrival ?? r.arr ?? r.sta,
    )
    const b = readClock(
      r.dep_time ?? r.sch_departure_time ?? r.departure_time ?? r.departure ?? r.dep ?? r.std,
    )
    if (a === undefined && b === undefined) continue
    const offset = 1440 * Math.max(0, (numeric(r.day) ?? 1) - 1)
    let arr = (a ?? b!) + offset,
      dep = (b ?? a!) + offset
    const prev = stops.at(-1)
    if (prev && prev[0] === c) continue
    if (prev) {
      while (arr < prev[2]) arr += 1440
    }
    while (dep < arr) dep += 1440
    if (arr > 6 * 1440 || dep - arr > 480) throw Error('Invalid schedule')
    stops.push([c, arr, dep])
  }
  if (
    stops.length < 2 ||
    stops[0][0] !== codeOf(rows[0]) ||
    stops.at(-1)![0] !== codeOf(rows.at(-1)!)
  )
    throw Error('No complete route')
  const base = numbered.get(num)
  const cat = base?.cat || text(o.train_type) || 'MEX'
  const rawName = text(o.train_name ?? o.name) || base?.raw || 'Train ' + num
  const mask = o.running_days === '1111111' ? 127 : (base?.days ?? 1 << ((forDay + 4) % 7))
  const train = makeTrain([num, rawName, cat, mask, stops, []])
  let prior = 0
  for (let i = 0; i < stops.length; i++) {
    const [code, a, d] = stops[i]
    const min = i ? minimumMinutes(train, leg(stops[i - 1][0], code).total, true, true, 95) : 0
    const at = Math.max(a, prior + min)
    prior = Math.max(d, at)
    train.times[2 * i] = at
    train.times[2 * i + 1] = prior
  }
  return { ...train, external: true }
}
export async function fetchSchedule(n: string, day: number) {
  if (!/^\d{5}$/.test(n)) throw Error('Invalid train number')
  return parseSchedule(await request('train/schedule', { train: n }), n, day)
}
export type BoardReport = {
  num: string
  platform?: string
  listed?: string
  coaches?: string[]
  day?: number
  trainName: string
  from: string
  to: string
  arr?: number
  dep?: number
  eta?: number
  etd?: number
  arrived: boolean
  departed: boolean
  cancelled: boolean
  checked?: number
  delay?: number
}
function validPlatform(value: unknown) {
  const p = text(value).toUpperCase()
  return /^[A-Z0-9/-]{1,5}$/.test(p) && !['-', '0', 'NA', 'TBA', 'N/A', 'NULL'].includes(p)
    ? p
    : undefined
}
function scheduledTime(value: unknown) {
  const iso = text(value)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:[+-]\d\d:\d\d|Z)$/.test(iso)) return
  const stamp = Date.parse(iso)
  if (Number.isFinite(stamp)) return stamp
}
function stationDelay(raw: unknown) {
  const value = text(raw)
  const pair = /^(-?)(\d{1,2}):([0-5]\d)$/.exec(value)
  if (pair) return (pair[1] ? -1 : 1) * (+pair[2] * 60 + +pair[3])
  if (/^(right time|on time)$/i.test(value)) return 0
  const v = numeric(raw)
  if (v !== undefined && Math.abs(v) < 2880) return v
}
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
function serviceDay(value: unknown) {
  const m = /^(\d{1,2}) ([a-z]{3}) (\d{4})$/i.exec(text(value))
  if (!m || !months.includes(m[2].toLowerCase())) return
  return Date.UTC(+m[3], months.indexOf(m[2].toLowerCase()), +m[1]) / DAY
}
function boardClock(value: unknown, scheduled: number | undefined, delay: unknown) {
  if (scheduled === undefined) return
  const m = /^([01]?\d|2[0-3]):([0-5]\d),\s*(\d{1,2}) ([a-z]{3})$/i.exec(text(value))
  if (m) {
    const year = new Date(scheduled).getUTCFullYear()
    for (const candidate of [year, year + 1, year - 1]) {
      const d = serviceDay(m[3] + ' ' + m[4] + ' ' + candidate)
      if (d === undefined) continue
      const at = start(d) + (+m[1] * 60 + +m[2]) * MIN
      if (at >= scheduled - 3 * 60 * MIN && at <= scheduled + 2 * DAY) return at
    }
    return
  }
  const diff = stationDelay(delay)
  if (diff !== undefined) return scheduled + diff * MIN
}
export function readBoard(raw: unknown, code: string, now = Date.now()): BoardReport[] {
  const json = record(raw)
  const data = json.data ?? raw
  const o = record(data)
  if (codeOf(record(o.station)) && codeOf(record(o.station)) !== code) throw Error('Wrong station')
  const rows = items(
    Array.isArray(data) ? data : (o.trains ?? o.trains_list ?? o.departures ?? o.results),
  )
  const result = new Map<string, BoardReport>()
  for (const r of rows) {
    const num = text(r.number ?? r.train_number ?? r.train_no ?? r.trainNumber)
    if (!/^\d{5}[A-Z]?$/.test(num)) continue
    const t = numbered.get(num)
    if (t && !t.stops.some((s) => s[0] === code)) continue
    const matches = [r, record(r.from_stop), record(r.to_stop)].filter((c) => codeOf(c) === code)
    if ((r.from_stop || r.to_stop || codeOf(r)) && !matches.length) continue
    const stop = matches[0] || r
    const live = record(r.live_data)
    if (live.train_no && text(live.train_no) !== num) continue
    const stamp = scheduledTime(live.last_update_isodate)
    const fresh = stamp !== undefined && stamp >= now - 45 * MIN && stamp <= now + 2 * MIN
    const arr = fresh ? scheduledTime(live.scheduled_arrival) : undefined
    const dep = fresh ? scheduledTime(live.scheduled_departure) : undefined
    const day = serviceDay(live.startDate)
    const listed = validPlatform(stop.platform ?? stop.platform_number)
    const delay = stationDelay(stop.delay_in_departure ?? stop.delay_in_arrival ?? stop.delay)
    const coaches = coachesOf(r)
    const from = text(r.from_code ?? live.source_station),
      to = text(r.to_code ?? live.destination_station)
    const at = dep ?? arr
    // Nearby stations often appear alongside this one, sometimes under the
    // same train number. Verify dated fields against this stop's local clock.
    const atStop = numeric(dep === undefined ? stop.arr_time : stop.dep_time)
    const delta =
      at !== undefined && atStop !== undefined
        ? Math.abs(sinceStart(today(at), at) - (atStop % 1440))
        : 0
    const sameTime = t?.stops.some(
      ([station, a, d]) =>
        station === code &&
        day !== undefined &&
        at !== undefined &&
        Math.abs(at - start(day) - (dep === undefined ? a : d) * MIN) < 2 * MIN,
    )
    const dated = at !== undefined && (sameTime || Math.min(delta, 1440 - delta) <= 10)
    if (!t && (!dated || !matches.length || !from || !to)) continue
    if (!dated && delay === undefined && !listed && !coaches) continue
    const eta = dated ? boardClock(live.actArr, arr, live.delay_in_arrival) : undefined
    const etd = dated ? boardClock(live.actDep, dep, live.delay_in_departure) : undefined
    const key = num + '@' + (day ?? '')
    const entry: BoardReport = {
      num,
      platform: dated ? (validPlatform(live.platform) ?? listed) : listed,
      listed,
      delay,
      coaches,
      from,
      to,
      day,
      trainName: text(r.name ?? live.train_name) || num,
      arr: dated ? arr : undefined,
      dep: dated ? dep : undefined,
      eta,
      etd: etd !== undefined && eta !== undefined && etd < eta ? undefined : etd,
      arrived: dated && live.arrived === true,
      departed: dated && live.departed === true,
      cancelled: dated && live.cancelled === true,
      checked: dated ? stamp : undefined,
    }
    const previous = result.get(key)
    if (!previous || (entry.checked ?? 0) > (previous.checked ?? 0)) result.set(key, entry)
  }
  if (!result.size) throw Error('No station report')
  return [...result.values()]
}

export function parseFormation(raw: unknown, t: Train) {
  const o = record(record(raw).data ?? raw)
  const match = items(o.trains).find(
    (r) =>
      text(r.number ?? r.train_number) === t.num &&
      (!r.from_code || r.from_code === t.stops[0][0]) &&
      (!r.to_code || r.to_code === t.stops.at(-1)![0]),
  )
  const coaches = match && coachesOf(match)
  if (!coaches) throw Error('No formation')
  return coaches
}
export async function checkFormation(t: Train, day: number) {
  const body = { from: t.stops[0][0], to: t.stops.at(-1)![0], date: dayString(day) }
  return parseFormation(await request('search/route', body), t)
}
