import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from './data.mjs'
import { numbered, point } from '../src/core/catalog.ts'
import { route, km, along, nearestOn } from '../src/core/geometry.ts'
import { applyArrivals, readArrivals } from '../src/core/arrivals.ts'
import { combineReports, readNetwork } from '../src/core/networkReports.ts'
import { readReport, supersedes } from '../src/core/reports.ts'
import { applyChanges, readChanges } from '../src/core/serviceChanges.ts'
import { active, distanceCovered, run, runId, recentEvent } from '../src/core/motion.ts'
import { applyServiceCalendar } from '../src/core/serviceCalendar.ts'
import { stationEvents } from '../src/core/board.ts'
import { board } from '../src/core/explore.ts'
import { dayString, MIN, start, today } from '../src/core/time.ts'

load()
const day = today(Date.parse('2026-12-21'))
const at = (minute) => start(day) + minute * MIN
const iso = (ts) => new Date(ts).toISOString()
function observation(num, minute, offset, delay, code, from, next, to, p = point(code)) {
  const time = at(minute)
  const t = numbered.get(num)
  const id = runId(t, day - offset)
  const row = [num, 1, offset, p[1], p[0], 0, delay, 1, 1, code, from, next, to, 0]
  function read(values = {}, age = 0) {
    const stamp = time + MIN * age
    return readNetwork(
      {
        data: [Object.assign([...row], values)],
        meta: { timestamp: iso(stamp), observedAtMs: [time] },
      },
      stamp,
    ).fixes[id]
  }
  return { t, id, time, read }
}

// Synthetic regressions for pass-through points that use a different
// kilometre origin from the following booked stop.
test('track and two station identities recover large errors even with reversed kilometres', () => {
  for (const data of [
    ['22489', 1074, 0, 56, 'PMR', 542, 'BE', 531.1],
    ['11204', 1073, 1, 146, 'NN', 1205, 'SEG', 1018.1],
    ['12432', 1078, 1, 23, 'MGK', 2861, 'TCR', 2558.5],
    ['17694', 1056, 0, 12, 'PASR', 57, 'GWD', 41.7],
    ['11062', 1039, 1, 198, 'PAL', 1320, 'KNW', 1300],
  ]) {
    const { t, time, read } = observation(...data)
    const fix = read()
    assert.ok(fix?.network, t.num)
    const r = run(t, fix.day, time, fix)
    assert.ok(km(r.position, point(data[4])) < 0.1, t.num)
    assert.ok(!recentEvent(fix, time))
    assert.ok(!read({ 11: t.stops[0][0] }))
    assert.ok(!read({ 9: 'ZZZZZZZ' }))
    assert.ok(!read({ 10: 5900 }))
    assert.ok(!read({ 8: 0 }))
    assert.ok(!read({}, 31))
    if (['22489', '11062'].includes(t.num)) {
      const without = run(t, fix.day, time)
      assert.ok(distanceCovered(without) - distanceCovered(r) > 50, t.num)
    }
  }
})
test('suburban reports need ordered route evidence and the correct time window', () => {
  const { t, read, time } = observation('95132', 1072, 0, 33, 'MLND', 67, 'NHU', 70)
  assert.ok(t.regional)
  const fix = read()
  assert.ok(fix?.network)
  assert.ok(km(run(t, day, time, fix).position, point('MLND')) < 0.1)
  assert.ok(!read({ 11: 'TNA' }))
  assert.ok(!read({ 11: 'NDLS' }))
  assert.ok(!read({ 6: 0 }))
  assert.ok(!read({ 2: 1 }))
  assert.ok(!read({ 3: point('KYN')[1], 4: point('KYN')[0] }))
})
test('a refreshed station coordinate does not pin a departed train to the platform', () => {
  const t = numbered.get('20608')
  const departure = t.stops[1][2] + 20
  const { time, read } = observation(t.num, departure + 15, 0, 20, 'SBC', 138, 'KPD', 367)
  const fix = read()
  assert.equal(fix.times[3], departure)
  assert.equal(fix.stamp, at(departure))
  assert.equal(fix.eventStamp, undefined)
  assert.ok(run(t, day, time, fix).km > 10)
  const p = along(route(t).legs[1], 10)
  assert.ok(km(run(t, day, time, read({ 3: p[1], 4: p[0] })).position, p) < 0.1)
  const halt = read({ 7: 0 }, 27)
  assert.ok(halt.times[3] > departure + 42)
  assert.equal(run(t, day, time + 27 * MIN, halt).phase, 'stopped')
  assert.equal(halt.unresolvedStop, 1)
  assert.ok(!recentEvent(halt, time))
})

const train = numbered.get('63234')
const id = runId(train, day)
const arrival = at(1017),
  checked = at(1048)
const record = {
  train_no: train.num,
  start_date: dayString(day),
  status: 'arrived',
  cur_stn: 'PNBE',
  km: 211,
  source_updated_at: iso(arrival),
  ended_at: iso(checked - MIN),
  departs_at: iso(at(525)),
}
const arrivals = (patch = {}, prior = {}) =>
  readArrivals({ count: 1, runs: [{ ...record, ...patch }] }, checked, prior)
const notice = (primaryType, status, more = {}) =>
  readChanges(
    {
      data: {
        summary: { updatedAt: iso(checked) },
        trains: [
          {
            startDate: record.start_date,
            trainNumber: train.num,
            primaryType,
            status,
            lastUpdatedAt: iso(checked),
            ...more,
          },
        ],
      },
    },
    checked,
  )
test('a dated completion retires a pin even when the historical projection runs late', () => {
  const end = arrivals()
  const fix = end[id]
  assert.equal(run(train, day, checked).phase, 'running')
  const r = run(train, day, checked, fix)
  assert.equal(r.phase, 'arrived')
  assert.ok(km(r.position, point('PNBE')) < 0.1)
  assert.equal(fix.eventStamp, undefined)
  assert.equal(fix.calls.length, 0)
  const precise = arrivals({
    from: 'DDU',
    to: 'PNBE',
    ended_at: '2026-12-21T17:27:00.558675243+05:30',
  })
  assert.equal(precise[id].stamp, arrival)
  assert.ok(!active(checked, end).some((x) => x.id === id))
  assert.ok(!board('PNBE', checked, end).some((x) => x.id === id))
  assert.equal(readArrivals({ runs: [] }, checked + MIN, end)[id], fix)
  const moving = { [id]: { ...fix, completed: false, network: true, stamp: checked } }
  assert.equal(applyArrivals(moving, end)[id], fix)
  assert.equal(applyChanges(end, notice('CANCELLED', 'cancelled'), checked)[id].cancelled, true)
  const cancelled = applyChanges({}, notice('CANCELLED', 'cancelled'), checked)
  assert.equal(applyArrivals(cancelled, end)[id], cancelled[id])
  const observed = { ...moving[id], eventStamp: checked }
  assert.equal(applyArrivals({ [id]: observed }, end)[id], observed)
})
test('a missing, contradictory or future destination record cannot hide a train', () => {
  for (const changes of [
    { train_no: 63234 },
    { start_date: '2026-12-20' },
    { start_date: '2026-12-32' },
    { status: 'scheduled' },
    { status: 'lost' },
    { cur_stn: 'SCY' },
    { from: 'MFP' },
    { to: 'HJP' },
    { km: 90 },
    { km: NaN },
    { departs_at: iso(at(515)) },
    { ended_at: undefined },
    { ended_at: iso(checked + MIN) },
    { source_updated_at: iso(at(530)) },
    { source_updated_at: iso(checked + MIN) },
    { source_updated_at: '2026-12-21T16:57:00' },
  ])
    assert.deepEqual(arrivals(changes), {}, JSON.stringify(changes))
  for (const malformed of [null, { count: 2, runs: [record] }, { success: false, runs: [record] }])
    assert.throws(() => readArrivals(malformed, checked))
})
test('a checked end status beats a newer map estimate without inventing actual times', () => {
  const status = {
    train_number: train.num,
    start_date: dayString(day),
    source_station: 'DDU',
    destination_station: 'PNBE',
    running_status: 'end',
    lastUpdateIsoDate: iso(arrival),
    curStn: 'PNBE',
  }
  const end = readReport(status, train, day, checked)
  assert.ok(end.completed && !end.eventStamp)
  const estimate = { ...end, network: true, completed: undefined, stamp: checked }
  assert.equal(combineReports({ [id]: end }, { fixes: { [id]: estimate } })[id], end)
  assert.ok(!supersedes(end, estimate))
  assert.ok(supersedes(estimate, end))
  for (const patch of [
    { curStn: 'SCY' },
    { start_date: undefined },
    { status: 'running' },
    { cancelled: true },
    { source_station: 'DLI' },
  ])
    assert.throws(() => readReport({ ...status, ...patch }, train, day, checked))
})

test('only a dated suburban cancellation with matching endpoints hides a local', () => {
  const local = numbered.get('95132')
  const key = runId(local, day)
  const time = at(1030)
  const item = {
    trainNumber: local.num,
    status: 'cancelled',
    primaryType: 'CANCELLED',
    sourceStationCode: local.stops[0][0],
    destinationStationCode: local.stops.at(-1)[0],
    startDate: dayString(day),
    lastUpdatedAt: iso(time),
  }
  const read = (patch) =>
    applyChanges(
      {},
      readChanges(
        { data: { summary: { updatedAt: iso(time) }, trains: [{ ...item, ...patch }] } },
        time,
      ),
      time,
    )
  assert.equal(run(local, day, time, read({})[key]).phase, 'cancelled')
  for (const patch of [
    { sourceStationCode: '' },
    { destinationStationCode: '' },
    { destinationStationCode: 'BVI' },
    { status: 'running' },
    { startDate: dayString(day - 1) },
  ])
    assert.ok(!read(patch)[key])
})

test('an actual terminal arrival remains distinct from the status clock', () => {
  const raw = {
    train_number: train.num,
    start_date: dayString(day),
    source_station: 'DDU',
    destination_station: 'PNBE',
    running_status: 'end',
    lastUpdateIsoDate: iso(arrival + MIN),
    curStn: 'PNBE',
    days_schedule: train.stops.map(([station_code, a, d], index) => ({
      station_code,
      sch_arrival_tm: at(a) / 1000,
      sch_departure_tm: at(d) / 1000,
      ...(index === train.stops.length - 1
        ? { curStn: true, arrived: true, actual_arrival_tm: arrival / 1000 }
        : {}),
    })),
  }
  const fix = readReport(raw, train, day, checked + 10 * MIN)
  assert.ok(fix.completed && fix.calls.at(-1).arrived)
  assert.equal(fix.eventStamp, arrival)
  assert.equal(fix.times.at(-2), 1017)
  assert.equal(applyArrivals({ [id]: fix }, arrivals())[id], fix)
  assert.throws(() =>
    readReport({ ...raw, partiallyCancelled: true }, train, day, checked + 10 * MIN),
  )
})

test('a late overnight train can be just short of its reported passing station on the same track', () => {
  const train = numbered.get('19306')
  const i = train.stops.findIndex(([s]) => s === 'CNB')
  const leg = route(train).legs[i]
  const from = nearestOn(leg, point('BNAR')).at
  const atSignal = along(leg, from - 1.9)
  const { time, read } = observation(
    train.num,
    1142,
    1,
    223,
    'BNAR',
    1577,
    'ORAI',
    1528.1,
    atSignal,
  )
  const fix = read()
  assert.equal(fix?.eventIndex, i)
  assert.equal(fix.day, day - 1)
  assert.equal(fix.eventStamp, undefined)
  const pin = run(train, day - 1, time, fix)
  assert.ok(km(pin.position, atSignal) < 0.1)
  assert.ok(distanceCovered(run(train, day - 1, time)) - distanceCovered(pin) > 200)
  const [x, y] = along(leg, from - 3)
  for (const patch of [
    { 3: y, 4: x },
    { 3: atSignal[1] + 0.05 },
    { 7: 0 },
    { 8: 0 },
    { 11: 'VGLJ' },
    { 6: 110 },
    { 2: 0 },
  ])
    assert.equal(read(patch), undefined, JSON.stringify(patch))
  assert.equal(read({}, 31), undefined)
})

test('winter service reductions use the IST origin day and expire on the stated end date', () => {
  const get = (num, date) => {
    const d = today(Date.parse(date))
    return applyServiceCalendar({}, undefined, start(d))[num + '@' + d]
  }
  for (const [n, dates, normal] of [
    [
      '15079',
      ['2026-12-16', '2026-12-18', '2026-12-20', '2026-12-21', '2027-02-14'],
      ['2026-12-14', '2026-12-22', '2027-02-15'],
    ],
    ['15080', ['2026-12-21'], ['2026-12-19']],
    ['15033', ['2026-12-15', '2027-02-10'], ['2026-12-14', '2027-02-15']],
    ['15034', ['2026-12-21'], ['2026-12-18']],
    ['15073', ['2026-12-17'], ['2026-12-22']],
    ['15074', ['2026-12-16'], ['2026-12-18']],
    ['15075', ['2026-12-20'], ['2026-12-21']],
    ['15076', ['2026-12-15', '2027-02-13'], ['2026-12-17']],
  ]) {
    for (const date of dates) {
      const fix = get(n, date)
      assert.ok(fix?.cancelled && fix.plannedCancellation, n + ' ' + date)
      assert.equal(fix.eventStamp, undefined)
    }
    for (const date of normal) assert.equal(get(n, date), undefined, n + ' ' + date)
  }
  const original = {}
  assert.equal(applyServiceCalendar(original, undefined, Date.parse('2027-12-21')), original)
  assert.equal(applyServiceCalendar(original, undefined, Date.parse('2025-12-21')), original)
})
test('planned cancellations leave a board entry, while dated reports take precedence', () => {
  const t = numbered.get('15079'),
    id = runId(t, day),
    now = at(1136)
  const plans = applyServiceCalendar({}, undefined, now)
  assert.ok(active(now, {}).some((r) => r.id === id))
  assert.ok(!active(now, plans).some((r) => r.id === id))
  assert.equal(run(t, day, now, plans[id]).phase, 'cancelled')
  assert.equal(
    stationEvents('PPTA', at(910), plans, 'depart').find((r) => r.num === t.num)
      ?.plannedCancellation,
    true,
  )
  const feed = (status) =>
    readChanges(
      {
        data: {
          summary: { updatedAt: iso(now) },
          trains: [
            {
              trainNumber: t.num,
              startDate: dayString(day),
              sourceStationCode: 'PPTA',
              destinationStationCode: 'GKP',
              lastUpdatedAt: iso(now - MIN),
              status,
              primaryType: status.toUpperCase(),
            },
          ],
        },
      },
      now,
    )
  assert.equal(applyServiceCalendar({}, feed('reinstated'), now)[id], undefined)
  const canceled = feed('cancelled')
  const entry = applyServiceCalendar(applyChanges({}, canceled, now), canceled, now)[id]
  assert.ok(entry.cancelled && !entry.plannedCancellation)
  const estimate = {
    number: t.num,
    day,
    times: t.times,
    eta: true,
    calls: [],
    cancelled: false,
    stamp: now,
    checked: now,
    station: '',
  }
  assert.ok(applyServiceCalendar({ [id]: estimate }, undefined, now)[id].plannedCancellation)
  for (const extra of [
    { network: true },
    { eventStamp: now },
    { completed: true },
    { calls: [{ departed: true }] },
  ]) {
    const live = { ...estimate, ...extra }
    assert.equal(applyServiceCalendar({ [id]: live }, undefined, now)[id], live)
  }
})
