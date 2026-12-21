import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from './data.mjs'
import { stationEvents } from '../src/core/board.ts'
import { numbered, point } from '../src/core/catalog.ts'
import { readReport, supersedes, RouteMismatch, readBoard } from '../src/core/reports.ts'
import { active, run, runId, recentEvent, fresh } from '../src/core/motion.ts'
import { passages, board, between } from '../src/core/explore.ts'
import { MIN, today, start } from '../src/core/time.ts'

load()
const day = today(Date.parse('2026-12-18'))
const at = (m) => start(day) + m * MIN
const iso = (m) => new Date(at(m)).toISOString()
const t = numbered.get('66586')
const service = (minute, atStop = 0, eventMinute = minute - 2) => ({
  train_number: t.num,
  start_date: '2026-12-18',
  lastUpdateIsoDate: iso(minute),
  curStn: t.stops[atStop][0],
  days_schedule: t.stops.map(([station_code, a, b], i) => ({
    station_code,
    stops: true,
    sch_arrival_tm: at(a) / 1000,
    sch_departure_tm: at(b) / 1000,
    ...(i === atStop ? { actual_departure_tm: at(eventMinute) / 1000, departed: true } : {}),
  })),
})
const read = (o, m) => readReport(o, t, day, at(m))

test('source recency and the last confirmed event have separate clocks', () => {
  const f = read(service(1126, 1, 1090), 1126)
  assert.equal(f.stamp, at(1126))
  assert.equal(f.eventStamp, at(1090))
  assert(fresh(f, at(1126)))
  assert(!recentEvent(f, at(1126)))
  assert(recentEvent(read(service(1126, 1, 1101), 1126), at(1126)))
  const forecast = read({ ...service(1126, 1, 1118), eta: true }, 1126)
  assert(!recentEvent(forecast, at(1126)))
  assert.equal(forecast.eventStamp, undefined)
})
test('newer envelopes cannot roll back the observed event or station', () => {
  const old = read(service(1124, 2, 1119), 1124)
  assert.equal(supersedes(old, read(service(1126, 2, 1118), 1126)), false)
  assert.equal(supersedes(old, read(service(1126, 1, 1124), 1126)), false)
  assert.equal(supersedes(old, read({ ...service(1126, 2, 1121), eta: true }, 1126)), false)
  assert(supersedes(old, read(service(1126, 2, 1121), 1126)))
  assert(!supersedes(old, { ...old, day: day + 1 }))
  assert(!supersedes(old, { ...old, number: '12506' }))
})
test('unidentified movements and a next-day origin clock do not become a report', () => {
  assert.throws(() =>
    read({ ...service(1126), start_date: undefined, train_number: undefined }, 1126),
  )
  const other = service(1126)
  other.days_schedule[0].sch_departure_tm += 86400
  assert.throws(() => read(other, 1126), RouteMismatch)
})
test('full cancellation remains date-specific and partial cancellation never hides the whole train', () => {
  const c = numbered.get('15083'),
    minute = 18 * 60 + 35,
    stamp = at(minute)
  const raw = {
    status: ' cancelled ',
    train_number: c.num,
    start_date: '18-12-2026',
    source_station: 'CPR',
    destination_station: 'FBD',
    lastUpdateIsoDate: iso(minute),
  }
  const f = readReport(raw, c, day, stamp)
  assert(f.cancelled)
  const key = runId(c, day),
    fixes = { [key]: f }
  const hit = (r) => r.id === key
  assert(active(stamp, {}).some(hit))
  assert(!active(stamp, fixes).some(hit))
  assert(board('MHT', stamp, {}).some(hit))
  assert(!board('MHT', stamp, fixes).some(hit))
  const listed = stationEvents('MHT', stamp, fixes, 'all').filter(
    (v) => v.num === c.num && v.day === day,
  )
  assert.equal(listed.length, 1)
  assert(listed[0].cancelled)
  assert(!listed[0].actual)
  assert.equal(listed[0].platform, undefined)
  assert(!passages(point('MHT'), 5, stamp, fixes).some(hit))
  assert(!between('MHT', 'SIP', stamp, fixes).some(hit))
  assert.equal(run(c, day, stamp, f).phase, 'cancelled')
  assert.equal(run(c, day, at(1600), f).index, 0)
  assert(!run(c, day, at(1600), f).speedKnown)
  assert(active(stamp + 1440 * MIN, fixes).some((r) => r.id === runId(c, day + 1)))
  assert.throws(
    () => readReport({ ...raw, status: 'partially_cancelled', cancelled: true }, c, day, stamp),
    RouteMismatch,
  )
  assert.throws(() => readReport({ ...raw, start_date: '17-12-2026' }, c, day, stamp))
  assert.throws(() => readReport({ ...raw, train_number: undefined }, c, day, stamp))
  assert.throws(() => readReport({ ...raw, lastUpdateIsoDate: iso(minute - 32) }, c, day, stamp))
})
test('a different train route cannot cancel a matching minute on this station board', () => {
  const [, a, b] = t.stops[2]
  const row = {
    number: t.num,
    from_stop: { stn_code: 'HLE' },
    from_code: 'HSRA',
    to_code: 'YPR',
    live_data: {
      train_no: t.num,
      startDate: '18 Dec 2026',
      scheduled_arrival: iso(a),
      scheduled_departure: iso(b),
      last_update_isodate: iso(a),
      cancelled: true,
    },
  }
  assert(readBoard([row], 'HLE', at(a))[0].cancelled)
  assert.throws(() => readBoard([{ ...row, from_code: 'NDLS' }], 'HLE', at(a)))
  assert.throws(() =>
    readBoard(
      [{ ...row, live_data: { ...row.live_data, destination_station: 'MAO' } }],
      'HLE',
      at(a),
    ),
  )
})

test('a filled time is not an observation if the supplier explicitly marks it unreported', () => {
  for (const flag of [false, 0, '0', 'false', ' FALSE ']) {
    const raw = service(1126, 2, 1121)
    const row = raw.days_schedule[2]
    row.reported = flag
    row.arrived = true
    row.actual_arrival_tm = at(1120) / 1000
    const f = read(raw, 1126)
    assert.equal(f.calls[2].arrived, false)
    assert.equal(f.calls[2].departed, false)
    assert.equal(f.eventStamp, undefined)
    assert.equal(f.eta, true)
    assert.equal(f.delay, undefined)
    assert.equal(f.anchor, undefined)
  }
})
test('an arrival can be confirmed while a filled departure remains a forecast', () => {
  for (const flag of [false, 0, 'false', '0']) {
    const raw = service(1126, 2, 1121)
    Object.assign(raw.days_schedule[2], {
      actual_arrival_tm: at(1120) / 1000,
      reported: true,
      departed: flag,
    })
    const f = read(raw, 1126)
    assert.equal(f.calls[2].arrived, true)
    assert.equal(f.calls[2].departed, false)
    assert.equal(f.eventStamp, at(1120))
    assert.equal(f.delayEvent, 'arrival')
  }
  const raw = service(1126, 2, 1121)
  raw.days_schedule[2].arrival_reported = false
  raw.days_schedule[2].actual_arrival_tm = at(1120) / 1000
  assert.equal(read(raw, 1126).calls[2].arrived, false)
  assert.equal(read(raw, 1126).calls[2].departed, true)
  raw.days_schedule[2].departure_reported = false
  assert.equal(read(raw, 1126).eventStamp, undefined)
})
test('a board with an explicitly unreported arrival cannot confirm a train at a station', () => {
  const [code, a] = t.stops[2]
  const data = {
    train_no: t.num,
    startDate: '18 Dec 2026',
    scheduled_arrival: iso(a),
    last_update_isodate: iso(a + 2),
    arrived: true,
    actArr:
      new Date(at(a)).toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
      }) + ', 18 Dec',
  }
  function row(extra) {
    return readBoard(
      [{ number: t.num, from_stop: { stn_code: code }, live_data: { ...data, ...extra } }],
      code,
      at(a + 2),
    )[0]
  }
  assert(row({}).arrived)
  assert.equal(row({ reported: false }).arrived, false)
  assert.equal(row({ arrival_reported: 0 }).arrived, false)
  assert(row({ departure_reported: 0 }).arrived)
})

test('a conflicting signal-box position can preserve a clock-matched earlier departure only', () => {
  const train = numbered.get('22691')
  const index = train.stops.findIndex(([code]) => code === 'BPQ')
  const stamp = 1440 + 15 * 60 + 7
  const departure = 1440 + 13 * 60 + 26
  const input = {
    start_date: '18-12-2026',
    lastUpdateIsoDate: iso(stamp),
    curStn: 'VADR',
    running_status: 'running',
    distance: 1334,
    days_schedule: train.stops.map(([station_code, a, b], i) => ({
      station_code,
      stops: true,
      sch_arrival_tm: at(a) / 1000,
      sch_departure_tm: at(b) / 1000,
      ...(i === index && { actual_departure_tm: at(departure) / 1000, departed: true }),
      ...(i === index + 1 && { actual_arrival_tm: at(stamp + 3) / 1000, source: 'eta' }),
    })),
  }
  input.days_schedule.splice(index + 1, 0, {
    station_code: 'BPK',
    stops: false,
    curStn: true,
    actual_departure_tm: at(stamp - 15) / 1000,
  })
  const check = (report) => readReport(report, train, day, at(stamp))
  const f = check(input)
  assert.equal(f.station, 'BPQ')
  assert.equal(f.eventStamp, at(departure))
  assert.equal(f.delay, 71)
  assert(!recentEvent(f, at(stamp)))
  assert.equal(f.anchor, undefined)
  assert.equal(f.calls[index + 1].arrival, undefined)
  assert.equal(f.passed.length, 0)
  assert.equal(check({ ...input, train_no: '22691' }).eventStamp, at(departure))
  assert.throws(() => check({ ...input, train_number: '22691', train_no: '22692' }))
  assert.throws(
    () => check({ ...input, days_schedule: input.days_schedule.slice(1) }),
    RouteMismatch,
  )
  assert.throws(() => check({ ...input, curStn: train.stops[0][0] }), RouteMismatch)
  input.days_schedule[index].sch_departure_tm -= 600
  assert.throws(() => check(input), RouteMismatch)
})
