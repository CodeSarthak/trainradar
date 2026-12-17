import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './data.mjs'
import { numbered, trains } from '../src/core/catalog.ts'
import { alarmDays, expired, moveAlarm, planAlarm, readAlarm } from '../src/core/alarm.ts'
import { readReport } from '../src/core/reports.ts'
import { eventTime } from '../src/core/motion.ts'
import { dayString, MIN, start, today } from '../src/core/time.ts'
import { alarmTrack, BELL, LENGTH } from '../src/ui/alarmSound.ts'

load()
const day = today(Date.parse('2026-12-17'))
const train = numbered.get('22691')
const stop = train.stops.findIndex(([code]) => code === 'SC')
const evening = start(day) + 21 * 60 * MIN
const booked = (i) => Math.min(train.stops[i][1], train.times[2 * i])
const minute = (alarm) => (alarm.at - start(alarm.day)) / MIN

// A report seen at one departure, with every earlier stop the same minutes late.
function report(t, last, delay, skipped = []) {
  const epoch = (m) => (start(day) + m * MIN) / 1000
  const now = start(day) + (t.stops[last][2] + delay) * MIN
  return readReport(
    {
      train_number: t.num,
      start_date: dayString(day),
      lastUpdateIsoDate: new Date(now).toISOString(),
      days_schedule: t.stops.map(([station_code, a, d], i) => ({
        station_code,
        sch_arrival_tm: epoch(a),
        sch_departure_tm: epoch(d),
        curStn: i === last,
        ...(skipped.includes(i) ? { skipped: true } : {}),
        ...(i <= last
          ? { actual_arrival_tm: epoch(a + delay), actual_departure_tm: epoch(d + delay) }
          : {}),
      })),
    },
    t,
    day,
    now,
  )
}

test('without a report the alarm rings before the second halt at its earliest usual time', () => {
  const alarm = planAlarm(train, day, stop, evening)
  assert.equal(alarm.near, train.stops[stop - 2][0])
  assert.equal(alarm.before, 2)
  assert.equal(alarm.code, 'SC')
  assert(Math.abs(minute(alarm) - (booked(stop - 2) - 5)) < 0.001)
  assert.equal(alarm.due, eventTime(day, train.times[2 * stop]))
  assert(alarm.at > start(day + 1), 'This halt is after midnight')
})

test('every stop of every passenger train gets a time before the train is due there', () => {
  for (const t of trains) {
    if (t.group === 7) continue
    for (let i = 1; i < t.stops.length; i++) {
      const alarm = planAlarm(t, day, i, start(day) - 1440 * MIN)
      assert(alarm && alarm.at <= alarm.due - 5 * MIN, t.num + ' ' + i)
    }
  }
})

test('a stop near the start uses the origin, and a close stop falls back to one halt', () => {
  const second = planAlarm(train, day, 1, start(day))
  assert.deepEqual([second.before, second.near], [1, 'SBC'])
  const third = planAlarm(train, day, 2, start(day))
  assert.deepEqual([third.before, third.near], [2, 'SBC'])
  const late = planAlarm(train, day, stop, start(day) + booked(stop - 2) * MIN)
  assert.deepEqual([late.before, late.near], [1, train.stops[stop - 1][0]])
  assert.equal(planAlarm(train, day, stop, start(day) + booked(stop - 1) * MIN), undefined)
  assert.equal(planAlarm(train, day, stop, start(day + 2)), undefined)
})

test('a late report moves the alarm back, but never past the soonest possible arrival', () => {
  const alarm = planAlarm(train, day, stop, evening)
  const fix = report(train, stop - 3, 120)
  const moved = moveAlarm(alarm, train, fix, evening)
  assert(moved.at > alarm.at + 60 * MIN)
  assert(minute(moved) <= fix.times[2 * (stop - 2)] - 5 + 0.001)
  assert(moved.due > alarm.due + 60 * MIN)
  // A wrong date in a feed can put one forecast a whole day late.
  const broken = { ...fix, times: fix.times.map((v, i) => (i === 2 * (stop - 2) ? v + 1440 : v)) }
  assert(moveAlarm(alarm, train, broken, evening).at < alarm.due + 120 * MIN)
})

test('an earlier report always applies and a small delay never does', () => {
  const alarm = planAlarm(train, day, stop, evening)
  const onTime = report(train, stop - 3, 0)
  assert(onTime.times[2 * (stop - 2)] > booked(stop - 2) + 5, 'Usually a little late here')
  assert.equal(moveAlarm(alarm, train, onTime, evening).at, alarm.at)
  const postponed = { ...alarm, at: alarm.at + 90 * MIN }
  assert(moveAlarm(postponed, train, onTime, evening).at < postponed.at)
  // The train is already past the second halt, so ring now and not in the past.
  const now = alarm.at - MIN
  assert.equal(moveAlarm(alarm, train, report(train, stop - 1, -60), now).at, now)
})

test('skipped stops do not count towards the two, and a cancelled run keeps its alarm', () => {
  const alarm = planAlarm(train, day, stop, evening)
  const moved = moveAlarm(alarm, train, report(train, stop - 4, 0, [stop - 1]), evening)
  assert.equal(moved.near, train.stops[stop - 3][0])
  assert(moved.at < alarm.at)
  const cancelled = { ...report(train, 1, 0), cancelled: true }
  assert.equal(moveAlarm(alarm, train, cancelled, evening), alarm)
  assert.equal(planAlarm(train, day, stop, evening, cancelled), undefined)
  const skipped = report(train, 1, 0, [stop])
  assert.equal(planAlarm(train, day, stop, evening, skipped), undefined)
})

test('a repeated station code keeps each visit separate', () => {
  const t = trains.find(
    (t) =>
      t.group !== 7 &&
      t.stops.some(([code], i) => i > 2 && t.stops.findIndex(([c]) => c === code) < i - 2),
  )
  const last = t.stops.findLastIndex(([code], i) => t.stops.findIndex(([c]) => c === code) < i - 2)
  const first = t.stops.findIndex(([code]) => code === t.stops[last][0])
  const before = start(day) - 1440 * MIN
  const alarm = planAlarm(t, day, last, before)
  assert.equal(alarm.near, t.stops[last - 2][0])
  assert(alarm.at > planAlarm(t, day, Math.max(1, first), before).at)
})

test('someone boarding on day two can pick a run which left its origin yesterday', () => {
  const far = train.stops.length - 1
  const noon = start(day + 1) + 720 * MIN
  const days = alarmDays(train, far, noon, () => undefined)
  assert(days.includes(day) && days.includes(day + 1))
  assert(days.every((d) => eventTime(d, train.times[2 * far]) > noon))
})

test('stored alarms are checked, survive a new timetable and expire long after the stop', () => {
  const alarm = planAlarm(train, day, stop, evening)
  assert.deepEqual(readAlarm(JSON.parse(JSON.stringify(alarm))), alarm)
  for (const value of [null, 'on', {}, { ...alarm, at: null }, { ...alarm, code: 4 }])
    assert.equal(readAlarm(value), undefined)
  const changed = { ...train, stops: train.stops.slice(1) }
  assert.equal(moveAlarm(alarm, changed, report(train, stop - 3, 120), evening), alarm)
  assert(!expired(alarm, alarm.due + 170 * MIN))
  assert(expired(alarm, alarm.due + 190 * MIN))
})

test('the track hums above the silence threshold, then rings, and the site may play it', () => {
  const view = new DataView(alarmTrack())
  const peak = (from, to) => {
    let top = 0
    for (let i = from * 8000; i < to * 8000; i++)
      top = Math.max(top, Math.abs(view.getInt16(44 + i * 2, true)) / 32768)
    return 20 * Math.log10(top)
  }
  assert.equal(view.byteLength, 44 + LENGTH * 16000)
  assert(peak(0, BELL) > -60 && peak(0, BELL) < -50)
  assert(peak(BELL, LENGTH) > -2)
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  assert.match(headers, /media-src [^;]*blob:/)
})
