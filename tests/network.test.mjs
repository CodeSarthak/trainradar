import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from './data.mjs'
import { numbered } from '../src/core/catalog.ts'
import { along, route, km } from '../src/core/geometry.ts'
import { readNetwork, combineReports } from '../src/core/networkReports.ts'
import { readReport, RouteMismatch } from '../src/core/reports.ts'
import { stationFixes } from '../src/core/stationFixes.ts'
import {
  active,
  fresh,
  run,
  runId,
  distanceCovered,
  hiddenPosition,
  recentEvent,
  passingMinute,
} from '../src/core/motion.ts'
import { today, start, dayString, MIN } from '../src/core/time.ts'

load()
const day = today(Date.parse('2026-12-15'))
const t = numbered.get('20608')
const trip = route(t)
const at = (m) => start(day) + m * MIN
const iso = (ts) => new Date(ts).toISOString()
const now = at(1000)
const id = runId(t, day)
const [lng, lat] = along(trip.legs[1], 50)
const row = [t.num, 1, 0, lat, lng, 22, 75, 1, 1, 'SBC', 138, 'KPD', 367, 270]
const batch = (data = [row], observedAtMs = [now], stamp = now) => ({
  success: true,
  data,
  meta: { total: data.length, timestamp: iso(stamp), observedAtMs },
})
const network = readNetwork(batch(), now)
const good = network.fixes[id]

test('a recent route match is usable without inventing a station event, speed or actual time', () => {
  assert(good.network && good.eta && good.calls.length === 0)
  assert(!recentEvent(good, now))
  assert.equal(good.eventStamp, undefined)
  const r = run(t, day, now, good)
  assert(km(r.position, [lng, lat]) < 0.01)
  assert(Math.abs(distanceCovered(r) - (trip.starts[1] + 50)) < 0.01)
  assert(r.speed < 161)
  assert(Math.abs(passingMinute(t, 1, 50, good.times, good.anchor) - 1000) < 0.01)
  assert(distanceCovered(run(t, day, now + MIN, good)) > distanceCovered(r))
  for (let i = 1; i < good.times.length; i++) assert(good.times[i] >= good.times[i - 1])
})

test('row-specific clocks, service dates, map identity and geometry are all mandatory', () => {
  for (const packet of [
    null,
    {},
    batch([row], []),
    batch([row], [now], now - 16 * MIN),
    batch([row], [now], now + 2 * MIN),
    { ...batch(), success: false },
    { ...batch(), meta: { ...batch().meta, total: 2 } },
  ])
    assert.throws(() => readNetwork(packet, now))
  assert.throws(() => readNetwork(batch([row], [now - MIN], now - MIN), now, network))
  for (const values of [
    { 0: 20608 },
    { 0: '99999' },
    { 2: 1 },
    { 2: 9 },
    { 2: 0.2 },
    { 3: Infinity },
    { 3: 20.55 },
    { 4: 66 },
    { 6: 2000 },
    { 6: null },
    { 7: '1' },
    { 8: 0 },
    { 9: 'MYS' },
    { 10: 995 },
    { 10: -4 },
    { 11: undefined },
    { 12: NaN },
  ]) {
    const raw = Object.assign([...row], values)
    assert.equal(
      Object.keys(readNetwork(batch([raw]), now).fixes).length,
      0,
      JSON.stringify(values),
    )
  }
  for (const stamp of [now - 31 * MIN, now + 2 * MIN, null, undefined, now / 1000, NaN])
    assert.deepEqual(readNetwork(batch([row], [stamp]), now).fixes, {})
  assert.deepEqual(readNetwork(batch([row, row], [now, now]), now).fixes, {})
  assert.equal(readNetwork(batch([row, row], [now - MIN, now]), now).fixes[id].stamp, now)
})
test('an overnight position is keyed to the booked date even across the IST date boundary', () => {
  const train = numbered.get('12627')
  const track = route(train)
  const i = train.stops.findIndex(([, a]) => a >= 1480)
  const [x, y] = along(track.legs[i], track.legs[i].total / 2)
  const time = at(Math.ceil((train.stops[i][2] + train.stops[i + 1][1]) / 2) + 120)
  const live = [
    train.num,
    3,
    1,
    y,
    x,
    80,
    120,
    1,
    1,
    train.stops[i][0],
    track.starts[i],
    train.stops[i + 1][0],
    track.starts[i + 1],
    0,
  ]
  const snap = readNetwork(batch([live], [time], time), time)
  assert(snap.fixes[runId(train, day)])
  assert(!snap.fixes[runId(train, day + 1)])
  assert(
    !Object.keys(
      readNetwork(batch([[...live.slice(0, 2), 0, ...live.slice(3)]], [time], time), time).fixes,
    ).length,
  )
})
test('a map halt is not a departure, and false late trains can reappear on fresh evidence', () => {
  const [x, y] = along(trip.legs[1], 0)
  const stamp = at(1190)
  const halted = Object.assign([...row], { 3: y, 4: x, 6: 304, 7: 0 })
  const snap = readNetwork(batch([halted], [stamp], stamp), stamp)
  const fix = snap.fixes[id]
  assert(fix && !fix.eventStamp && fix.unresolvedStop === 1)
  const r = run(t, day, stamp, fix)
  assert.equal(r.phase, 'stopped')
  assert(!r.speedKnown)
  const hit = (r) => r.id === id
  assert(!active(stamp, {}).some(hit))
  assert(active(stamp, snap.fixes).some(hit))
})
test('a current cancellation or newer confirmed stop outranks the shared estimate', () => {
  for (const changes of [
    { cancelled: true },
    { eventStamp: now - MIN },
    { held: true, stamp: now + 1 },
  ]) {
    const local = { ...good, network: false, ...changes }
    assert.equal(combineReports({ [id]: local }, network)[id], local)
  }
  const stale = { ...good, network: false, eventStamp: now - 44 * MIN, eventIndex: 0 }
  assert.equal(combineReports({ [id]: stale }, network)[id], good)
  assert.equal(combineReports({ [id]: { ...stale, eventIndex: 2 } }, network)[id].network, false)
})
test('a dated station-board departure can correct the map without re-querying the train', () => {
  const b = {
    num: t.num,
    day,
    checked: now,
    arr: at(t.stops[1][1]),
    dep: at(t.stops[1][2]),
    eta: at(991),
    etd: at(996),
    arrived: true,
    departed: true,
    platform: '7',
    reportedPlatform: true,
  }
  const base = {}
  const apply = (overrides, prior = base) =>
    stationFixes(prior, 'SBC', [{ ...b, ...overrides }], now)
  const fix = apply({})[id]
  assert(fix.board && fix.calls[1].departed && fix.calls[1].arrived)
  assert.equal(fix.station, 'SBC')
  assert.equal(fix.times[3], 996)
  assert.equal(fix.calls[1].platform, '7')
  assert(!base[id])
  assert.equal(run(t, day, now, fix).index, 1)
  for (const values of [
    { cancelled: true },
    { day: day - 1 },
    { dep: at(200) },
    { arrived: false, departed: false },
    { checked: now - 31 * MIN },
    { etd: at(1001) },
    { etd: undefined },
  ])
    assert.equal(apply(values), base)
  const cancelled = { [id]: { ...fix, cancelled: true } }
  assert.equal(apply({}, cancelled), cancelled)
})
test('running_status on an identified train distinguishes a hold, a cancellation and a changed route', () => {
  const fields = { train_number: t.num, start_date: dayString(day), lastUpdateIsoDate: iso(now) }
  const read = (extra) => readReport({ ...fields, ...extra }, t, day, now)
  assert(read({ running_status: 'cancelled' }).cancelled)
  const held = read({ running_status: 'not_started' })
  assert(held.held && !held.cancelled)
  assert(hiddenPosition(run(t, day, now, held)))
  assert(!active(now, { [id]: held }).some((r) => r.id === id))
  const changed = read({ running_status: 'diverted' })
  assert.equal(changed.changedRoute, 'diverted')
  assert(!changed.cancelled && hiddenPosition(run(t, day, now, changed)))
  assert.equal(combineReports({ [id]: changed }, network)[id], changed)
  assert.throws(() => read({ running_status: 'diverted', start_date: undefined }), RouteMismatch)
  const partial = read({ running_status: 'partially cancelled' })
  assert(!partial.cancelled && partial.changedRoute === 'partial')
  assert.throws(() => read({ running_status: 'running', status: 'cancelled' }), RouteMismatch)
  assert.throws(() => read({ running_status: 'not_started', start_date: undefined }))
})
test('a major origin delay survives across multiple stops without a supplied ETA', () => {
  const delay = 175
  const departure = t.stops[0][2] + delay
  const data = {
    train_number: t.num,
    start_date: dayString(day),
    lastUpdateIsoDate: iso(at(departure)),
    curStn: t.stops[0][0],
    days_schedule: t.stops.map(([station_code, a, b], i) => ({
      station_code,
      sch_arrival_tm: at(a) / 1000,
      sch_departure_tm: at(b) / 1000,
      ...(i ? {} : { departed: true, actual_departure_tm: at(departure) / 1000 }),
    })),
  }
  const f = readReport(data, t, day, at(departure))
  assert.equal(f.eventStamp, at(departure))
  for (let i = 1; i < t.stops.length; i++) {
    assert(
      Math.abs(f.times[2 * i] - f.times[2 * i - 1] - (t.times[2 * i] - t.times[2 * i - 1])) < 0.01,
    )
    assert(!f.calls[i].arrived)
  }
})

test('a fresh map batch cannot roll an individual train back or make an old sample fresh', () => {
  for (const [data, stamps] of [
    [[], []],
    [[row], [now - MIN]],
  ]) {
    const updated = readNetwork(batch(data, stamps, now + MIN), now + MIN, network)
    assert.equal(updated.fixes[id], good)
  }
  const later = now + 31 * MIN
  assert.equal(readNetwork(batch([], [], later), later, network).fixes[id], undefined)
  const reversed = Object.assign([...row], { 12: 80 })
  assert.equal(readNetwork(batch([reversed]), now).fixes[id], undefined)
})

test('a map point at the origin with no departure is held, then released on movement', () => {
  const [x, y] = along(trip.legs[0], 0)
  const origin = Object.assign([...row], {
    3: y,
    4: x,
    6: 215,
    7: 0,
    9: 'MYS',
    10: 0,
    11: 'SBC',
    12: 138,
  })
  const snapshot = readNetwork(batch([origin]), now)
  assert(snapshot.fixes[id]?.held)
  assert(hiddenPosition(run(t, day, now, snapshot.fixes[id])))
  assert(!active(now, snapshot.fixes).some((r) => r.id === id))
  const [lx, ly] = along(trip.legs[0], 1)
  const moving = Object.assign([...origin], { 3: ly, 4: lx, 7: 1 })
  const later = now + 2 * MIN
  const fix = readNetwork(batch([moving], [later], later), later, snapshot).fixes[id]
  assert(!fix.held)
  assert.equal(run(t, day, later, fix).phase, 'running')
})

test('a recently checked halt at Bengaluru cannot be turned into an earlier departure', () => {
  const [x, y] = along(trip.legs[1], 0)
  const station = Object.assign([...row], { 3: y, 4: x, 6: 8, 7: 0 })
  const seen = at(893),
    fetched = at(904)
  const fix = readNetwork(batch([station], [seen], fetched), fetched).fixes[id]
  assert.equal(fix.stamp, seen)
  assert.equal(run(t, day, fetched, fix).phase, 'stopped')
  assert(fix.times[3] > 904)
  assert.equal(fix.eventStamp, undefined)
})

test('a newer board event cannot be overwritten by another row from the same board', () => {
  const departure = {
    num: t.num,
    day,
    dep: at(t.stops[1][2]),
    checked: now,
    etd: at(996),
    departed: true,
  }
  const older = { ...departure, etd: at(985) }
  for (const rows of [
    [departure, older],
    [older, departure],
  ])
    assert.equal(stationFixes({}, 'SBC', rows, now)[id].eventStamp, at(996))
})

test('a point on the right railway is rejected if reaching it would be physically impossible', () => {
  const [x, y] = along(trip.legs[0], 95)
  const time = at(t.stops[0][2] + 3)
  const tooFar = Object.assign([...row], { 3: y, 4: x, 6: 0, 9: 'MYS', 10: 0, 11: 'SBC', 12: 138 })
  assert(!readNetwork(batch([tooFar], [time], time), time).fixes[id])
  const [bx, by] = along(trip.legs[1], 30)
  const back = Object.assign([...row], { 3: by, 4: bx })
  assert.equal(
    readNetwork(batch([back], [now + MIN], now + MIN), now + MIN, network).fixes[id],
    good,
  )
})

test('only an aligned earlier departure can inform a long section beyond the fresh window', () => {
  const [x, y] = along(trip.legs[1], 0)
  const departure = t.stops[1][2] + 120
  const stamp = at(departure)
  const r = Object.assign([...row], { 3: y, 4: x, 6: 120 })
  const report = (age, override = {}) => {
    const when = stamp + age * MIN
    const event = Object.assign([...r], override)
    return readNetwork(batch([event], [stamp], when), when).fixes[id]
  }
  const fix = report(90)
  assert.equal(fix.stamp, stamp)
  assert(!fresh(fix, stamp + 90 * MIN))
  assert(!fix.eventStamp && fix.eta && fix.network)
  assert.equal(fix.times[3], departure)
  assert.equal(run(t, day, stamp + 90 * MIN, fix).index, 1)
  assert(!report(91))
  for (const values of [{ 7: 0 }, { 8: 0 }, { 6: 130 }, { 11: 'MAS' }, { 3: lat, 4: lng }])
    assert(!report(45, values))
})

test('a delayed long section needs a matching stop pair, rail distances and fitted clock', () => {
  for (const [number, time] of [
    ['12261', '19:33'],
    ['12201', '23:59'],
  ]) {
    const train = numbered.get(number)
    const when = Date.parse('2026-12-18T' + time + ':00+05:30')
    const day = today(when) - (number === '12261' ? 1 : 0)
    const expected = run(train, day, when)
    const {
      index: i,
      position: [lon, lat],
    } = expected
    const { starts } = route(train)
    const delay = Math.round(train.times[2 * i + 1] - train.stops[i][2])
    const message = [
      number,
      1,
      today(when) - day,
      lat,
      lon,
      0,
      delay,
      1,
      1,
      train.stops[i][0],
      starts[i],
      train.stops[i + 1][0],
      starts[i + 1],
      0,
    ]
    const read = (extra = {}) =>
      readNetwork(batch([Object.assign([...message], extra)], [when], when), when).fixes[
        expected.id
      ]
    const f = read()
    assert(f?.network && f.eventIndex === i)
    assert(km(expected.position, run(train, day, when, f).position) < 0.01)
    if (expected.mins - delay > train.stops[i + 1][2] + 60) {
      assert(!read({ 11: 'NDLS' }))
      assert(!read({ 12: starts[i + 1] + 500 }))
      assert(!read({ 6: delay - 45 }))
    }
  }
})
