import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './data.mjs'
import { numbered, point } from '../src/core/catalog.ts'
import {
  applyChanges,
  currentCancellations,
  lookupCancellation,
  readChanges,
} from '../src/core/serviceChanges.ts'
import { parseSchedule } from '../src/core/reports.ts'
import { stationFixes } from '../src/core/stationFixes.ts'
import {
  active,
  run,
  runId,
  closestDay,
  hiddenPosition,
  nextStopIndex,
  enabled,
} from '../src/core/motion.ts'
import { stationEvents } from '../src/core/board.ts'
import { between, passages } from '../src/core/explore.ts'
import { along, route } from '../src/core/geometry.ts'
import { MIN, today, dayString, start } from '../src/core/time.ts'
load()
const ts = Date.parse('2026-12-18T18:35:00+05:30')
const day = today(ts)
const t = numbered.get('15083')
const id = runId(t, day)
const iso = (ms) => new Date(ms).toISOString()
const notice = (t, day, when, overrides = {}) => ({
  trainNumber: t.num,
  startDate: dayString(day),
  sourceStationCode: t.stops[0][0],
  destinationStationCode: t.stops.at(-1)[0],
  status: 'cancelled',
  primaryType: 'CANCELLED',
  lastUpdatedAt: iso(when),
  ...overrides,
})
const change = notice(t, day, ts)
const payload = (trains = [change], issued = ts) => ({
  success: true,
  data: { summary: { updatedAt: iso(issued) }, trains },
  meta: { page: 1, totalPages: 1, total: trains.length },
})
const bulletin = readChanges(payload(), ts)
function missingDayTrain(d) {
  return [numbered.get('12358'), ...numbered.values()].find(
    (t) => t && !t.regional && t.group !== 7 && !enabled(t, d) && /^\d{5}$/.test(t.num),
  )
}
test('a repeated cancellation survives a missing weekday without inventing another departure', () => {
  const now = Date.parse('2026-12-21T15:35:00+05:30')
  const d = today(now)
  // 12358 lost Mondays after repeated cancellations in the December archive.
  // Keep the test valid if the next timetable restores its Monday service.
  const train = missingDayTrain(d)
  const key = runId(train, d)
  const unlisted = run(train, d, now)
  assert.equal(unlisted.phase, 'unlisted')
  assert(hiddenPosition(unlisted) && !unlisted.speedKnown)
  const row = notice(train, d, now, { sourceStationCode: '', destinationStationCode: '' })
  const feed = readChanges(payload([row], now), now)
  const fx = applyChanges({}, feed, now)
  assert.equal(run(train, d, now, fx[key]).phase, 'cancelled')
  assert(!active(now, fx).some((r) => r.id === key))
  assert(!enabled(train, d))
  assert.notEqual(closestDay(train, now, fx), d)
  const contrary = { ...row, sourceStationCode: 'BAD' }
  assert(!readChanges(payload([contrary], now), now).entries.has(key))
  const delayed = notice(train, d, now, {
    primaryType: 'RESCHEDULED',
    status: 'not-started',
    rescheduled: { station: { code: train.stops[0][0] }, delayMinutes: 60 },
  })
  assert(!readChanges(payload([delayed], now), now).entries.has(key))
  const restore = notice(train, d, now + MIN, { primaryType: 'REINSTATED', status: 'reinstated' })
  const renewed = readChanges(payload([restore], now + MIN), now + MIN, feed)
  assert(!applyChanges({}, renewed, now + MIN)[key])
  assert(!active(now + MIN, {}).some((r) => r.id === key))
})

test('only a matched, reported departure can restore a missing weekday from the station board', () => {
  const t = missingDayTrain(day),
    from = t.stops[0][0],
    to = t.stops.at(-1)[0],
    dep = start(day) + t.stops[0][2] * MIN,
    now = dep + 30 * MIN
  const key = runId(t, day)
  const valid = {
    day,
    num: t.num,
    checked: now,
    dep,
    from,
    to,
    departed: true,
    etd: now - MIN,
  }
  const apply = (overrides) => stationFixes({}, from, [{ ...valid, ...overrides }], now)
  const fixes = apply({})
  assert(fixes[key]?.calls[0].departed)
  assert(!active(now, {}).some((r) => r.id === key))
  assert(active(now, fixes).some((r) => r.id === key))
  assert(!enabled(t, day))
  for (const invalid of [
    { from: '' },
    { to: 'BAD' },
    { day: day - 1 },
    { cancelled: true },
    { dep: dep - 3 * MIN },
    { dep: undefined },
    { departed: false },
    { departed: false, arrived: true, eta: now },
    { etd: now - 31 * MIN },
    { checked: now - 31 * MIN },
  ])
    assert(!Object.keys(apply(invalid)).length)
  const cancelled = readChanges(payload([notice(t, day, now)], now), now)
  const blocked = applyChanges(fixes, cancelled, now)
  assert(blocked[key].cancelled)
  assert(!active(now, blocked).some((r) => r.id === key))
})

test('a cancellation for an absent number informs search, lookups and station boards without a pin', () => {
  const num = '99999',
    key = num + '@' + day
  assert(!numbered.has(num))
  const row = {
    ...change,
    trainNumber: num,
    sourceStationCode: 'SBC',
    destinationStationCode: 'MYS',
  }
  const feed = readChanges(payload([row]), ts)
  const list = currentCancellations(feed, ts)
  assert(list.has(key))
  assert.deepEqual(applyChanges({}, feed, ts), {})
  const timetable = parseSchedule(
    {
      train_number: num,
      schedule: [
        { station_code: 'SBC', departure: '18:00' },
        { station_code: 'MYS', arrival: '21:30' },
      ],
    },
    num,
    day,
  )
  const selected = run(timetable, day, ts, lookupCancellation(timetable, day, list))
  assert.equal(selected.phase, 'cancelled')
  assert(hiddenPosition(selected))
  const different = lookupCancellation(timetable, day - 1, list)
  assert.equal(different, undefined)
  const scheduleOnly = run(timetable, day, ts)
  assert(hiddenPosition(scheduleOnly) && !scheduleOnly.speedKnown)
  const board = {
    num,
    day,
    from: 'SBC',
    to: 'MYS',
    checked: ts,
    dep: ts,
    etd: ts + MIN,
    platform: '4',
    trainName: 'Test train',
  }
  const at = (overrides = {}) =>
    stationEvents('SBC', ts, {}, 'all', [{ ...board, ...overrides }], list).find(
      (v) => v.num === num,
    )
  const event = at()
  assert(event.cancelled && !event.actual && !event.platform && !event.delay)
  assert.equal(event.at, ts)
  assert(!at({ to: 'MAS' }).cancelled)
  assert(!currentCancellations(feed, ts + 1440 * MIN).size)
  const conflict = readChanges(payload([row, { ...row, destinationStationCode: 'MAS' }]), ts)
  assert(!currentCancellations(conflict, ts).size)
  const other = readChanges(payload([{ ...row, sourceStation: { code: 'BNC' } }]), ts)
  assert(!currentCancellations(other, ts).size)
  const restored = readChanges(
    payload(
      [{ ...row, primaryType: 'REINSTATED', status: 'reinstated', lastUpdatedAt: iso(ts + MIN) }],
      ts + MIN,
    ),
    ts + MIN,
    feed,
  )
  assert(!currentCancellations(restored, ts + MIN).size)
  assert(!numbered.has(num))
})

test('dated cancellation removes only this departure across map, pin and route search', () => {
  const local = {}
  const fx = applyChanges(local, bulletin, ts)
  assert(!local[id])
  assert(fx[id].cancelled)
  const hit = (v) => v.id === id
  assert(active(ts, {}).some(hit))
  assert(!active(ts, fx).some(hit))
  assert(passages(point('MHT'), 5, ts, {}).some(hit))
  assert(!passages(point('MHT'), 5, ts, fx).some(hit))
  assert(between('MHT', 'SIP', ts, {}).some(hit))
  assert(!between('MHT', 'SIP', ts, fx).some(hit))
  assert.equal(closestDay(t, ts, fx), day + 1)
  const cancelled = run(t, day, ts, fx[id])
  assert.equal(cancelled.phase, 'cancelled')
  assert(hiddenPosition(cancelled))
  const row = stationEvents('MHT', ts, fx, 'all').find((r) => r.num === t.num && r.day === day)
  assert(row?.cancelled && !row.actual && !row.platform)
})
test('multi-day trains, simultaneous departures and leading zeros stay independent', () => {
  const runs = active(ts, {})
  const r = runs.find((r) => r.day < day && runs.some((o) => o.train === r.train && o.day === day))
  function build(row) {
    const data = readChanges(payload([notice(row.train, row.day, ts)]), ts)
    return applyChanges({}, data, ts)
  }
  assert(r)
  const fx = build(r)
  assert(fx[r.id])
  assert(active(ts, fx).some((v) => v.id === runId(r.train, day)))
  const zero = runs.find((r) => !r.train.regional && r.train.num.startsWith('0'))
  assert(zero && build(zero)[zero.id])
})
test('malformed, stale, changed-route and conflicting evidence cannot cancel a train', () => {
  for (const field of [
    { trainNumber: 15083 },
    { startDate: '2026-12-32' },
    { startDate: '2026-10-10' },
    { startDate: '2026-12-23' },
    { trainNumber: '00000' },
    { sourceStationCode: 'DEL' },
    { destinationStation: { code: 'DEL' } },
    { lastUpdatedAt: iso(ts + 2 * MIN) },
    { lastUpdatedAt: iso(ts - 4 * 24 * 60 * MIN) },
    { lastUpdatedAt: undefined },
    { primaryType: 'UNKNOWN' },
    { status: 'running' },
    { partiallyCancelled: { shortTerminated: true } },
  ]) {
    const feed = readChanges(payload([{ ...change, ...field }]), ts)
    assert.equal(feed.rejected, 1)
    assert(!applyChanges({}, feed, ts)[id])
  }
  for (const p of [
    null,
    {},
    { ...payload(), success: false },
    payload([], ts + 2 * MIN),
    payload([], ts - 16 * MIN),
  ])
    assert.throws(() => readChanges(p, ts))
  const valid = readChanges(
    payload([{ ...change, sourceStationCode: '', destinationStationCode: '' }]),
    ts,
  )
  assert(valid.entries.has(id))
  const mixed = readChanges(
    payload([
      change,
      { ...change, primaryType: 'DIVERTED' },
      notice(numbered.get('11701'), day, ts),
    ]),
    ts,
  )
  assert(!mixed.entries.has(id))
  assert.equal(mixed.entries.size, 1)
})
test('an omitted or paginated result cannot restore service but an explicit newer reinstatement can', () => {
  const empty = readChanges(
    { ...payload([], ts + MIN), meta: { totalPages: 2 } },
    ts + MIN,
    bulletin,
  )
  assert(empty.incomplete)
  assert(applyChanges({}, empty, ts + MIN)[id])
  const restore = notice(t, day, ts + MIN * 2, { primaryType: 'REINSTATED', status: 'reinstated' })
  const restored = readChanges(payload([restore], ts + MIN * 2), ts + MIN * 2, empty)
  assert(!applyChanges({}, restored, ts + MIN * 2)[id])
  assert.throws(() => readChanges(payload(), ts + MIN * 3, restored))
  assert(!applyChanges({}, bulletin, ts + 24 * 60 * MIN)[id])
  assert(!applyChanges({}, undefined, ts)[id])
  const andOlder = readChanges(payload([change], ts + MIN * 3), ts + MIN * 3, restored)
  assert(!applyChanges({}, andOlder, ts + MIN * 3)[id])
})
test('contradictory later observation is surfaced instead of passing as normal movement', () => {
  const local = { [id]: { eventStamp: ts + 120000, stamp: ts + 120000, number: t.num, day } }
  const fx = applyChanges(local, bulletin, ts + 120000)
  assert(fx[id].disputed)
  assert(fx[id].cancelled)
  assert(!local[id].cancelled)
})
const moved = numbered.get('11701')
const movedId = runId(moved, day)
const revised = start(day) + (moved.stops[0][2] + 420) * MIN
const revision = notice(moved, day, ts, {
  primaryType: 'RESCHEDULED',
  status: 'not-started',
  rescheduled: { station: { code: moved.stops[0][0] }, delayMinutes: 420 },
})
test('a revised origin time shifts the forecast once, and never confirms a departure', () => {
  const state = readChanges(payload([revision]), ts)
  const fx = applyChanges({}, state, ts)
  const fix = fx[movedId]
  assert(fix.eta && !fix.cancelled && fix.eventStamp === undefined && fix.calls.length === 0)
  assert.equal(fix.revisedDeparture, revised)
  const visible = (when, fixes) => active(when, fixes).some((x) => x.id === movedId)
  assert(visible(ts, {}))
  assert(!visible(ts, fx))
  assert(!visible(revised - 1, fx))
  assert(visible(revised, fx))
  assert.equal(run(moved, day, ts, fix).phase, 'waiting')
  assert.equal(fix.times[1], 21 * 60 + 35)
  const prior = stationEvents('R', ts, fx, 'depart').find((x) => x.num === '11701' && x.day === day)
  assert.equal(prior.at, revised)
  assert(!prior.actual && !prior.cancelled)
  assert.equal(applyChanges(fx, state, ts)[movedId].times[1], fix.times[1])
  const held = { ...revision, lastUpdatedAt: iso(revised + MIN) }
  const late = applyChanges(
    {},
    readChanges(payload([held], revised + MIN), revised + MIN),
    revised + MIN,
  )
  assert(!visible(revised + MIN, late))
  assert(hiddenPosition(run(moved, day, revised + MIN, late[movedId])))
})
test('a reschedule after midnight keeps the booked day and later evidence prevails', () => {
  const r = readChanges(
    payload([{ ...revision, rescheduled: { ...revision.rescheduled, delayMinutes: 630 } }]),
    ts,
  )
  assert.equal(applyChanges({}, r, ts)[movedId].times[1], 1505)
  for (const actual of [
    { eventStamp: ts },
    { calls: [{ departed: true }] },
    { cancelled: true },
    { network: true, stamp: ts + 24 * 60 * MIN },
  ]) {
    const local = { [movedId]: { calls: [], ...actual } }
    assert.equal(applyChanges(local, r, ts), local)
  }
  const cancelled = readChanges(payload([notice(moved, day, ts)]), ts)
  const underReview = readChanges(
    payload([{ ...revision, lastUpdatedAt: iso(ts + MIN) }], ts + MIN),
    ts + MIN,
    cancelled,
  )
  assert(applyChanges({}, underReview, ts + MIN)[movedId].cancelled)
  for (const patch of [
    { delayMinutes: -5 },
    { delayMinutes: 0 },
    { delayMinutes: 1441 },
    { delayMinutes: '4' },
    { station: { code: 'NDLS' } },
  ])
    assert.equal(
      readChanges(
        payload([{ ...revision, rescheduled: { ...revision.rescheduled, ...patch } }]),
        ts,
      ).rejected,
      1,
    )
})
test('shortened journeys retain their operating portion and never cross a cancelled segment', () => {
  const i = 2
  const newStation = { code: t.stops[i][0] }
  const check = (source) => {
    const row = {
      ...change,
      status: 'running',
      primaryType: 'PARTIALLY_CANCELLED',
      partiallyCancelled: {
        changeType: source ? 'SOURCE' : 'DESTINATION',
        newStation,
        shortOriginated: source,
        shortTerminated: !source,
      },
    }
    return applyChanges({}, readChanges(payload([row]), ts), ts)
  }
  assert(enabled(t, day))
  const match = (r) => r.id === id
  const leg = route(t).legs[0]
  const p = along(leg, leg.total / 2)
  for (const source of [true, false]) {
    const fixes = check(source),
      fix = fixes[id]
    assert(!fix.cancelled && !fix.changedRoute)
    assert.equal(fix.calls[0].skipped === true, source)
    const before = start(day) + t.times[1] * MIN + 1
    const later = start(day) + t.times[2 * i + 1] * MIN + 1
    assert.equal(active(before, fixes).some(match), !source)
    assert.equal(active(later, fixes).some(match), source)
    assert.equal(passages(p, 0.1, before, fixes).some(match), !source)
    if (source) {
      assert.equal(nextStopIndex(run(t, day, before, fix)), i)
      assert(
        stationEvents(t.stops[0][0], before, fixes, 'all').find((v) => v.num === t.num)?.cancelled,
      )
    } else {
      assert.equal(run(t, day, later, fix).phase, 'arrived')
      assert.equal(nextStopIndex(run(t, day, later, fix)), i)
    }
  }
})
test('unknown changed routes get no invented pin or full cancellation', () => {
  for (const primaryType of ['PARTIALLY_CANCELLED', 'DIVERTED']) {
    const fx = applyChanges(
      {},
      readChanges(payload([{ ...change, status: 'running', primaryType }]), ts),
      ts,
    )
    assert(!fx[id].cancelled)
    assert(hiddenPosition(run(t, day, ts, fx[id])))
    assert(!active(ts, fx).some((r) => r.id === id))
    const station = stationEvents('MHT', ts, fx, 'all').find((r) => r.num === t.num)
    assert(station.advisory && !station.cancelled)
  }
})

test('an explicit next page must match the size, order and timestamp of the first', () => {
  const meta = { total: 1001, page: 1, totalPages: 2, limit: 1000 }
  const full = payload([change, ...Array.from({ length: 999 }, () => ({}))])
  const first = readChanges({ ...full, meta }, ts)
  assert.equal(first.nextPage, 2)
  const other = notice(numbered.get('11701'), day, ts)
  const second = { ...payload([other]), meta: { ...meta, page: 2 } }
  for (const packet of [
    { ...second, meta },
    { ...second, meta: { ...second.meta, total: 999 } },
    { ...second, meta: { ...second.meta, limit: 20 } },
    { ...second, ...payload([other], ts + MIN) },
  ])
    assert.throws(() => readChanges(packet, ts + MIN, first, 2))
  const complete = readChanges(second, ts + MIN, first, 2)
  assert.equal(complete.entries.size, 2)
  assert.equal(complete.incomplete, false)
  assert.equal(complete.nextPage, undefined)
  assert(first.entries.has(id))
  assert.equal(first.entries.size, 1)
  assert.throws(() => readChanges(second, ts + MIN, complete, 2))
})
