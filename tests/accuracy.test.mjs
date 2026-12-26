import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from './data.mjs'
import {
  numbered,
  point,
  asof,
  stationTrains,
  makeTrain,
  serviceCount,
  inTimetable,
} from '../src/core/catalog.ts'
import { route, km, along, nearestOn } from '../src/core/geometry.ts'
import { applyArrivals, readArrivals } from '../src/core/arrivals.ts'
import { combineReports, readNetwork } from '../src/core/networkReports.ts'
import { readReport, supersedes } from '../src/core/reports.ts'
import { applyChanges, readChanges } from '../src/core/serviceChanges.ts'
import { active, distanceCovered, run, runId, recentEvent, enabled } from '../src/core/motion.ts'
import { applyServiceWindows, snapshotNumber } from '../src/core/serviceWindows.ts'
import { applyServiceCalendar } from '../src/core/serviceCalendar.ts'
import { stationEvents } from '../src/core/board.ts'
import { board, search } from '../src/core/explore.ts'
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

test('an arrival delay cannot backdate departure past the following booked call', () => {
  const t = numbered.get('14813')
  const i = t.stops.findIndex(([code]) => code === 'CKS')
  const tr = route(t)
  const { time, read } = observation(
    t.num,
    1141,
    0,
    15,
    'CKS',
    tr.starts[i],
    'CHNN',
    tr.starts[i + 1],
  )
  const f = read()
  assert.ok(f?.network)
  assert.equal(f.stamp, time)
  assert.equal(f.times[2 * i + 1], 1141)
  assert.equal(f.eventStamp, undefined)
  assert.equal(run(t, day, time, f).index, i)
})

test(
  'a train number changes on the correct origin date in each direction',
  { skip: asof !== '2026-12-20' },
  () => {
    for (const [oldNum, newNum, date] of [
      ['53261', '63261', '2026-12-19'],
      ['53262', '63262', '2026-12-20'],
    ]) {
      const first = today(Date.parse(date)),
        old = numbered.get(oldNum),
        current = numbered.get(newNum)
      assert.equal(old.replacedBy, newNum)
      assert.equal(current.previousNumber, oldNum)
      assert.equal(current.motionClass, 'MEMU')
      assert.equal(current.stops, old.stops)
      assert.notEqual(current.times, old.times)
      assert.equal(snapshotNumber(newNum, asof), oldNum)
      assert.equal(snapshotNumber(newNum, '2026-12-21'), newNum)
      assert.equal(inTimetable(old), false)
      assert.equal(inTimetable(current), true)
      const origin = old.stops[0][0]
      // Buxar was also served by the two limited specials.
      const retired = ['53261', '53262', '09151', '09152']
      assert.equal(
        serviceCount(origin),
        stationTrains.get(origin).filter((t) => !retired.includes(t.num)).length,
      )
      assert.equal(search(oldNum, new Set([newNum]))[0].num, newNum)
      assert.ok(search(oldNum, new Set()).some((t) => t.num === newNum))
      for (const d of [first - 1, first, first + 1]) {
        const ts = start(d) + (old.times[1] + 20) * MIN
        const pins = active(ts, {}).filter((r) => [newNum, oldNum].includes(r.train.num))
        assert.deepEqual(
          pins.map((r) => r.train.num),
          [d < first ? oldNum : newNum],
        )
        assert.equal(enabled(current, d), d >= first)
        assert.equal(enabled(old, d), d < first)
        const boardAtOrigin = stationEvents(old.stops[0][0], ts - 30 * MIN, {}, 'depart').filter(
          (r) => [newNum, oldNum].includes(r.num),
        )
        assert.deepEqual(
          boardAtOrigin.map((r) => r.num),
          [d < first ? oldNum : newNum],
        )
      }
    }
  },
)

test(
  'a limited special can finish an overnight trip without repeating the next week',
  { skip: asof !== '2026-12-20' },
  () => {
    for (const [num, last] of [
      ['09151', '2026-12-11'],
      ['09152', '2026-12-13'],
    ]) {
      const t = numbered.get(num),
        d = today(Date.parse(last))
      assert.ok(enabled(t, d))
      assert.ok(!enabled(t, d + 7))
      assert.equal(run(t, d, start(d + 1)).phase, 'running')
      assert.equal(run(t, d + 7, start(d + 8)).phase, 'unlisted')
    }
  },
)
test('11020 reaches Dadar two days after its origin date during the CSMT block', () => {
  const short = makeTrain([
    '11020',
    'KONARK EXPRESS',
    'MEX',
    127,
    [
      ['BBSN', 880, 880],
      ['DR', 3040, 3040],
    ],
    [],
  ])
  const table = new Map([[short.num, short]])
  applyServiceWindows('2026-12-25', table, makeTrain)
  const last = today(Date.parse('2027-01-13'))
  assert.ok(enabled(short, last))
  assert.ok(!enabled(short, last + 1))
  const full = makeTrain([
    '11020',
    'KONARK EXPRESS',
    'MEX',
    127,
    [
      ['BBSN', 880, 880],
      ['CSMT', 3135, 3135],
    ],
    [],
  ])
  applyServiceWindows('2026-12-25', new Map([[full.num, full]]), makeTrain)
  assert.ok(enabled(full, last + 1))
})

test('a new snapshot, different route or native replacement cannot inherit old service windows', () => {
  const scheduled = () =>
    makeTrain([
      '53261',
      'FUT-BXR PASSENGER',
      'PAS',
      127,
      [
        ['FUT', 1020, 1020],
        ...Array.from({ length: 31 }, (_, k) => ['BKG', 1030 + k * 10, 1031 + k * 10]),
        ['BXR', 1435, 1435],
      ],
      [],
    ])
  const source = scheduled()
  const table = new Map([[source.num, source]])
  const data = '2026-12-20'
  assert.deepEqual(applyServiceWindows('2026-12-21', table, makeTrain), [])
  assert.equal(source.lastDay, undefined)
  table.set('63261', { ...source, num: '63261', cat: 'MEMU' })
  assert.deepEqual(applyServiceWindows(data, table, makeTrain), [])
  assert.equal(source.replacedBy, undefined)
  table.delete('63261')
  source.stops[0][0] = 'PNBE'
  assert.deepEqual(applyServiceWindows(data, table, makeTrain), [])
  assert.equal(source.lastDay, undefined)
  source.stops[0][0] = 'FUT'
  const [current] = applyServiceWindows(data, table, makeTrain)
  assert.equal(current.num, '63261')
  assert.equal(current.firstDay, source.lastDay + 1)
  assert.ok(enabled(source, source.lastDay) && !enabled(current, source.lastDay))
  assert.ok(enabled(current, current.firstDay) && !enabled(source, current.firstDay))
})

test('a bounded terminal mileage conflict needs the actual terminal and full route evidence', () => {
  const t = numbered.get('75263'),
    id = runId(t, day)
  const [lng, lat] = point('SHC')
  const ts = at(1205)
  const row = {
    train_no: t.num,
    start_date: dayString(day),
    status: 'arrived',
    from: 'BHGJ',
    to: 'SHC',
    cur_stn: 'SHC',
    at_station: true,
    lat,
    lng,
    departs_at: iso(at(990)),
    arrives_at: iso(at(1200)),
    source_updated_at: iso(at(1183)),
    ended_at: iso(at(1187)),
    km: 79,
  }
  const check = (patch) => readArrivals({ runs: [{ ...row, ...patch }] }, ts)
  const end = check({})
  assert.equal(run(t, day, ts).phase, 'running')
  assert.ok(end[id]?.completed)
  assert.equal(end[id]?.eventStamp, undefined)
  assert.equal(run(t, day, ts, end[id]).phase, 'arrived')
  for (const bad of [
    { from: undefined },
    { to: undefined },
    { lat: undefined },
    { lng: 'bad' },
    { lat: lat + 0.02 },
    { at_station: false },
    { at_station: 1 },
    { km: 70 },
    { km: -1 },
    { cur_stn: 'KKNH' },
    { arrives_at: undefined },
    { arrives_at: iso(at(1300)) },
    { source_updated_at: iso(at(1168)) },
  ])
    assert.deepEqual(check(bad), {})
})

test('an ended feed row at an intermediate stop cannot retire a running train', () => {
  for (const [number, code] of [
    ['77605', 'BMO'],
    ['63275', 'MKA'],
    ['15468', 'SGUJ'],
  ]) {
    const t = numbered.get(number),
      [lng, lat] = point(code)
    const now = at(t.stops.at(-1)[1] - 10)
    const row = {
      train_no: t.num,
      start_date: dayString(day),
      status: 'arrived',
      from: t.stops[0][0],
      to: t.stops.at(-1)[0],
      cur_stn: code,
      at_station: true,
      lat,
      lng,
      departs_at: iso(at(t.stops[0][2])),
      arrives_at: iso(at(t.stops.at(-1)[1])),
      source_updated_at: iso(now - MIN),
      ended_at: iso(now),
      km: route(t).total,
    }
    assert.deepEqual(readArrivals({ runs: [row] }, now), {})
  }
})

test('temporary terminals preserve the operating section, respect later evidence and expire', () => {
  for (const [num, reverse] of [
    ['15463', false],
    ['15468', false],
    ['15464', true],
    ['15467', true],
  ]) {
    const t = numbered.get(num),
      id = runId(t, day),
      i = t.stops.findIndex(([s]) => s === 'SGUJ')
    const now = at(reverse ? t.times[1] + 5 : t.times[2 * i] + 5)
    const fixes = applyServiceCalendar({}, undefined, now),
      fix = fixes[id]
    assert.ok(fix.plannedRoute && !fix.cancelled && !fix.bulletin)
    assert.equal(reverse ? fix.first : fix.last, i)
    const hdb = reverse ? 0 : t.stops.length - 1
    assert.ok(fix.calls[hdb].skipped)
    assert.ok(!fix.calls[i].skipped)
    assert.ok(
      stationEvents('HDB', at(t.stops[hdb][1] - 5), fixes, 'all').some(
        (e) => e.num === num && e.cancelled,
      ),
    )
    assert.equal(run(t, day, now, fix).phase, reverse ? 'waiting' : 'arrived')
    assert.ok(!active(now, fixes).some((r) => r.id === id))
    const operating = at(reverse ? t.times[2 * i + 1] + 5 : t.times[1] + 5)
    assert.ok(active(operating, fixes).some((r) => r.id === id))
    const observed = {
      ...fix,
      first: undefined,
      last: undefined,
      calls: [],
      plannedRoute: undefined,
      network: true,
      eventIndex: reverse ? 0 : i + 1,
      times: t.times,
    }
    assert.equal(applyServiceCalendar({ [id]: observed }, undefined, now)[id], observed)
    const continued = {
      ...observed,
      eventIndex: i,
      calls: t.stops.map((_, j) =>
        j === i ? (reverse ? { arrived: true } : { departed: true }) : {},
      ),
    }
    assert.equal(applyServiceCalendar({ [id]: continued }, undefined, now)[id], continued)
    const inside = { ...observed, eventIndex: reverse ? i + 1 : i - 1 }
    const limited = applyServiceCalendar({ [id]: inside }, undefined, now)[id]
    assert.ok(limited.network && limited.calls[hdb].skipped && !limited.plannedRoute)
    assert.equal(inside.calls.length, 0)
    const reinstated = {
      issued: now,
      entries: new Map([[id, { until: now + MIN, status: 'REINSTATED' }]]),
    }
    assert.equal(applyServiceCalendar({}, reinstated, now)[id], undefined)
    const first = today(Date.parse(reverse ? '2026-12-18' : '2026-12-17'))
    assert.equal(
      applyServiceCalendar({}, undefined, start(first - 1))[runId(t, first - 1)],
      undefined,
    )
    const firstRun = applyServiceCalendar({}, undefined, start(first))
    assert.ok(firstRun[runId(t, first)]?.plannedRoute)
    assert.ok(
      active(operating - (day - first) * 1440 * MIN, firstRun).some(
        (r) => r.id === runId(t, first),
      ),
    )
    assert.ok(fixes[runId(t, day + 1)]?.plannedRoute)
    assert.equal(fixes[runId(t, day + 2)], undefined)
  }
})

test('a large reversed kilometre offset needs a station, following stop, fitted clock and matching distance', () => {
  const cases = [
    ['22230', 1230, 0, 267, 'KUDL', 150, 'KKW', 124.8],
    ['12779', 1228, 0, 56, 'DUR', 197, 'BGM', 168.6],
    ['59050', 1206, 0, 104, 'GTX', 288, 'KSE', 133.9],
    ['12977', 1227, 1, 117, 'KOL', 1458, 'PNVL', 1174.4],
    ['10104', 1217, 0, 8, 'DTVL', 721, 'TNA', 549.5],
    ['16586', 1226, 0, 11, 'KNYR', 298, 'SBHR', 257.3],
  ]
  for (const row of cases) {
    const { read, t, time } = observation(...row)
    const f = read()
    assert.ok(f?.network, t.num)
    assert.equal(f.eventStamp, undefined)
    assert.equal(f.station, row[4])
    const trip = route(t),
      i = f.eventIndex
    assert.equal(t.stops[i + 1][0], row[6])
    assert.ok(f.stamp <= time && time - f.stamp <= 12 * MIN, t.num)
    assert.ok(km(run(t, f.day, f.stamp, f).position, point(row[4])) < 0.65, t.num)
    assert.ok(!read({ 6: row[3] + 40 }), t.num + ' conflicting clock')
    assert.ok(!read({ 7: 0 }), t.num + ' not departed')
    assert.ok(!read({ 8: 0 }), t.num + ' timetable point')
    assert.ok(!read({ 9: 'ZZZZZZZ' }), t.num + ' unknown station')
    assert.ok(!read({ 10: 5900 }), t.num + ' impossible distance')
    assert.ok(!read({ 11: t.stops[0][0] }), t.num + ' wrong direction')
    assert.ok(!read({ 12: 0 }), t.num + ' wrong next distance')
    assert.ok(!read({}, 31), t.num + ' stale observation')
    const p = nearestOn(trip.legs[i], point(row[4]))
    const ahead = along(trip.legs[i], p.at + 1)
    assert.ok(!read({ 3: ahead[1], 4: ahead[0] }), t.num + ' away from station')
  }
})
