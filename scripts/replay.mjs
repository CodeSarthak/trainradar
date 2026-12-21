// Input is the ordered, dated archive export from replay.py. Run the actual
// browser model offline. A recorded station arrival only tells us where the
// train was at that instant, never its precise path between stations.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { load } from '../tests/data.mjs'
import { asof, numbered, point } from '../src/core/catalog.ts'
import { passages, spottingScore } from '../src/core/explore.ts'
import { route } from '../src/core/geometry.ts'
import {
  canReport,
  distanceCovered,
  enabled,
  inProgress,
  onMap,
  run,
  runId,
} from '../src/core/motion.ts'
import { applyChanges, currentCancellations, readChanges } from '../src/core/serviceChanges.ts'
import { stationFixes } from '../src/core/stationFixes.ts'
import { readNetwork } from '../src/core/networkReports.ts'
import { readReport } from '../src/core/reports.ts'
import { today, start, MIN } from '../src/core/time.ts'

load()
const scheduled = [],
  model = [],
  distances = [],
  pins = []
const uncorrected = [],
  withReport = []
const counts = { eligibleRuns: 0, attempted: 0, unconfirmed: 0, shifted: 0 }
const cancellations = {
  archived: 0,
  missingService: 0,
  recognizedMissingService: 0,
  changedEndpoints: 0,
  outsideCalendar: 0,
  recognizedOutsideCalendar: 0,
  matchedAndProjected: 0,
  suppressedWithSimulatedNotice: 0,
}
// Keep calendar gaps out of the comparable position sample. Separately test
// what a station board showing the recorded origin departure could recover.
const calendarGaps = { completed: 0, originReports: 0, recovered: 0, falseStartsFromForecast: 0 }
function checkExtraRun(t, day, calls) {
  calendarGaps.completed++
  const [, , scheduledDeparture, , reportedDeparture] = calls[0]
  if (!Number.isFinite(scheduledDeparture) || !Number.isFinite(reportedDeparture)) return
  calendarGaps.originReports++
  const at = start(day) + reportedDeparture * MIN
  const now = at + MIN
  const row = {
    day,
    num: t.num,
    from: calls[0][0],
    to: calls.at(-1)[0],
    dep: start(day) + scheduledDeparture * MIN,
    etd: at,
    checked: now,
  }
  const starts = (departed) => {
    const fixes = stationFixes({}, row.from, [{ ...row, departed }], now)
    const fix = fixes[runId(t, day)]
    return fix && inProgress(run(t, day, now, fix))
  }
  if (starts(true)) calendarGaps.recovered++
  if (starts(false)) calendarGaps.falseStartsFromForecast++
}
// Archives contain outcomes, not publication timestamps. This checks the
// suppression path assuming a matching notice is available, never coverage.
function checkCancellation(t, num, calls, day, date) {
  if (!t) {
    cancellations.missingService++
    const now = start(day) + 720 * MIN
    const bulletin = simulatedCancellation(num, calls, date, now)
    if (currentCancellations(bulletin, now).has(num + '@' + day))
      cancellations.recognizedMissingService++
    return
  }
  const minute = t.times[1] + Math.min(5, (t.times.at(-2) - t.times[1]) / 2)
  const now = start(day) + minute * MIN
  const visible = (fixes) => {
    let shown = false
    onMap(t, now, fixes, (_, d) => {
      if (d === day) shown = true
    })
    return shown
  }
  const projected = visible()
  if (projected) cancellations.matchedAndProjected++
  else if (!enabled(t, day)) cancellations.outsideCalendar++
  else return
  const fixes = applyChanges({}, simulatedCancellation(num, calls, date, now), now)
  if (fixes[runId(t, day)]?.cancelled && !visible(fixes)) {
    if (projected) cancellations.suppressedWithSimulatedNotice++
    else cancellations.recognizedOutsideCalendar++
  }
}
function simulatedCancellation(num, calls, date, now) {
  const stamp = new Date(now).toISOString()
  const change = {
    trainNumber: num,
    startDate: date,
    sourceStationCode: calls[0][0],
    destinationStationCode: calls.at(-1)[0],
    lastUpdatedAt: stamp,
    status: 'cancelled',
    primaryType: 'CANCELLED',
  }
  const data = { summary: { updatedAt: stamp }, trains: [change] }
  return readChanges({ data }, now)
}
const through = process.argv[3] || undefined
const measure = () => ({
  checks: 0,
  withEvidence: 0,
  activeWithin10kmAnd15min: 0,
  activeBeyond50km: 0,
  missing: 0,
})
const position = {
  uncorrected: measure(),
  originOnly: measure(),
  departuresAfter15min: measure(),
  snapshotAfter15min: measure(),
}

// Simulate opening a map with a previous departure as its last point. This
// tests row validation and age limits. It cannot measure the live provider's
// latency, coverage or GPS error. No coordinates from the target are used.
function snapshot(train, day, ts, update) {
  if (!update) return
  const { i, at } = update
  const stamp = start(day) + at * MIN
  const [code, , booked] = train.stops[i]
  const [lon, lat] = point(code)
  const { starts } = route(train)
  const row = [
    train.num,
    0,
    today(ts) - day,
    lat,
    lon,
    0,
    at - booked,
    1,
    1,
    code,
    starts[i],
    train.stops[i + 1][0],
    starts[i + 1],
    0,
  ]
  const meta = { timestamp: new Date(ts).toISOString(), observedAtMs: [stamp] }
  const fix = readNetwork({ data: [row], meta }, ts).fixes[runId(train, day)]
  return fix ? { fix } : undefined
}
const valid = (actual, due) =>
  actual !== null && due !== null && actual >= due - 180 && actual <= due + 1440
const similar = (a, b) => a !== null && Math.abs(a - b) <= 10

function evaluateMap(train, day, date, calls) {
  const trip = route(train)
  const id = runId(train, day)
  let index = -1,
    last = -Infinity
  for (const [code, due, , arrival, departure] of calls) {
    const i = train.stops.findIndex(([c], j) => j > index && c === code)
    if (i >= 0) index = i
    const inOrder = arrival >= last
    last = departure ?? arrival ?? last
    if (
      i < 1 ||
      !inOrder ||
      !valid(arrival, due) ||
      arrival < 0 ||
      arrival > 6 * 1440 ||
      !similar(due, train.stops[i][1])
    )
      continue
    scheduled.push(Math.abs(train.stops[i][1] - arrival))
    model.push(Math.abs(train.times[2 * i] - arrival))
    // A position clamped at the destination would reward an early prediction.
    if (i === train.stops.length - 1) continue
    const ts = start(day) + arrival * MIN
    const current = run(train, day, ts)
    distances.push(Math.abs(distanceCovered(current) - trip.starts[i]))
    // Keep the original 17 December audit seed for reproducible samples.
    const key = createHash('sha256')
      .update('pin-17-dec-' + [train.num, date, i, code].join('/'))
      .digest('hex')
    pins.push({ key, code, id, ts })
  }
}

function evaluateUpdates(train, day, date, calls) {
  if (
    !canReport(train) ||
    train.stops.length !== calls.length ||
    !calls.every(([code], i) => train.stops[i][0] === code)
  )
    return
  const epoch = (m) => (m === null ? undefined : (start(day) + m * MIN) / 1000)
  const rows = calls.map(([station_code, a, b]) => ({
    station_code,
    sch_arrival_tm: epoch(a),
    sch_departure_tm: epoch(b),
    stops: true,
  }))
  const trip = route(train)
  const departures = []
  // For a paired comparison score *before* exposing each target, on
  // identical routes and close scheduled clocks. A missing pin is a miss.
  const comparable = calls.every(
    ([, a, b], j) =>
      (!j || similar(a, train.stops[j][1])) &&
      (j === calls.length - 1 || similar(b, train.stops[j][2])),
  )
  for (let i = 0; i < calls.length - 1; i++) {
    const [code, dueHere, booked, arrival, departure] = calls[i]
    const [, due, , next] = calls[i + 1]
    if (
      comparable &&
      i > 0 &&
      valid(arrival, dueHere) &&
      arrival >= 0 &&
      arrival >= (departures.at(-1)?.at ?? 0) &&
      trip.legs[i - 1].match
    ) {
      const ts = start(day) + arrival * MIN
      const score = (stats, update) => {
        const r = run(train, day, ts, update?.fix)
        stats.checks++
        if (update) stats.withEvidence++
        if (!inProgress(r)) {
          stats.missing++
          return
        }
        const km = Math.abs(distanceCovered(r) - trip.starts[i])
        if (km <= 10 && Math.abs(r.times[i * 2] - arrival) <= 15) stats.activeWithin10kmAnd15min++
        if (km > 50) stats.activeBeyond50km++
      }
      score(position.uncorrected)
      score(
        position.originOnly,
        departures.find((e) => e.i === 0 && e.at < arrival),
      )
      const previous = departures.findLast((e) => e.at <= arrival - 15)
      score(position.departuresAfter15min, previous)
      score(position.snapshotAfter15min, snapshot(train, day, ts, previous))
    }
    // Expose events only through this departure. No later observation or
    // supplied ETA is available to readReport when it predicts the next call.
    Object.assign(rows[i], {
      actual_arrival_tm: epoch(arrival),
      actual_departure_tm: epoch(departure),
      arrived: arrival !== null,
      departed: departure !== null,
      curStn: true,
    })
    if (i) rows[i - 1].curStn = false
    if (
      !valid(departure, booked) ||
      (arrival !== null && arrival > departure) ||
      !trip.legs[i].match ||
      !similar(booked, train.stops[i][2])
    )
      continue
    const now = epoch(departure) * 1000
    const fix = readReport(
      {
        train_number: train.num,
        start_date: date,
        lastUpdateIsoDate: new Date(now).toISOString(),
        curStn: code,
        days_schedule: rows,
      },
      train,
      day,
      now,
    )
    // A missing next observation must not affect which earlier departures
    // were available to the simulated client.
    if (fix.calls[i].departed && Math.abs(fix.times[2 * i + 1] - departure) < 0.001)
      departures.push({ i, at: departure, fix })
    if (!valid(next, due) || next <= departure || !similar(due, train.stops[i + 1][1])) continue
    counts.attempted++
    if (!fix.calls[i].departed) {
      counts.unconfirmed++
      continue
    }
    if (Math.abs(fix.times[2 * i + 1] - departure) > 0.001) counts.shifted++
    uncorrected.push(Math.abs(train.times[2 * i + 2] - next))
    withReport.push(Math.abs(fix.times[2 * i + 2] - next))
  }
}

function metrics(values) {
  if (!values.length) return { count: 0 }
  const sorted = values.sort((a, b) => a - b)
  const quantile = (p) => +sorted[Math.floor((sorted.length - 1) * p)].toFixed(2)
  return {
    count: values.length,
    median: quantile(0.5),
    p90: quantile(0.9),
    within5Percent: +((100 * values.filter((v) => v <= 5).length) / values.length).toFixed(2),
  }
}
function nearby() {
  const sample = pins.sort((a, b) => a.key.localeCompare(b.key)).slice(0, 2000)
  let first = 0,
    topThree = 0
  for (const { ts, id, code } of sample) {
    const matches = passages(point(code), 5, ts, {}, 60, 120).sort(
      (a, b) => spottingScore(a, ts) - spottingScore(b, ts),
    )
    if (matches[0]?.id === id) first++
    if (matches.slice(0, 3).some((v) => v.id === id)) topThree++
  }
  return { count: sample.length, first, topThree }
}

const input = createInterface({ input: createReadStream(process.argv[2]) })
for await (const line of input) {
  const { num, d, calls, status } = JSON.parse(line)
  if (d <= asof || (through && d > through)) continue
  if (status === 'cancelled') cancellations.archived++
  const train = numbered.get(num),
    day = today(Date.parse(d))
  if (train && (train.stops[0][0] !== calls[0][0] || train.stops.at(-1)[0] !== calls.at(-1)[0])) {
    if (status === 'cancelled') cancellations.changedEndpoints++
    continue
  }
  if (status === 'cancelled') {
    checkCancellation(train, num, calls, day, d)
    continue
  }
  if (!train) continue
  if (!enabled(train, day)) {
    checkExtraRun(train, day, calls)
    continue
  }
  counts.eligibleRuns++
  evaluateMap(train, day, d, calls)
  evaluateUpdates(train, day, d, calls)
}
if (!model.length) throw Error('No comparable arrivals after the snapshot dated ' + asof)
console.log(
  JSON.stringify(
    {
      asof,
      through,
      ...counts,
      cancellations,
      calendarGaps,
      simulatedPositions: position,
      arrivalMinutes: { timetable: metrics(scheduled), model: metrics(model) },
      alongRouteKm: metrics(distances),
      nearby: nearby(),
      nextStopMinutes: { withoutReport: metrics(uncorrected), withReport: metrics(withReport) },
    },
    null,
    2,
  ),
)
