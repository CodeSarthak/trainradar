import type { Train } from './catalog.ts'
import { route } from './geometry.ts'
import { enabled, eventTime, maxSpeed, timesFor, type Fix } from './motion.ts'
import { MIN, today } from './time.ts'

// One run and one visit to a station. Keep the codes as well as the index, so
// the alarm can still ring if a newer timetable changes the stops overnight.
export type Alarm = {
  num: string
  day: number
  stop: number
  code: string
  before: number
  near: string
  at: number
  due: number
}
const LEAD = 5,
  STEP = 10
export const CHECK = 2 * MIN
const EXPIRES = 180 * MIN

export function readAlarm(value: unknown): Alarm | undefined {
  const a = value as Alarm | null
  const valid =
    !!a &&
    [a.num, a.code, a.near].every((v) => typeof v === 'string') &&
    [a.day, a.stop, a.before, a.at, a.due].every(Number.isFinite)
  return valid ? a : undefined
}

// A skipped stop does not count. Count back along the run, never by station
// code, because a train can call at the same station twice.
function haltBefore(stop: number, count: number, fix?: Fix) {
  let i = stop
  while (i > 0 && count > 0) {
    i--
    if (!fix?.calls[i]?.skipped) count--
  }
  return i
}

// Waking early costs some sleep. Waking late costs the stop. Use the earlier
// of the timetable and the usual running time. A late report can move the
// alarm back, but never past the soonest this train could reach the stop.
function wakeMinute(t: Train, stop: number, halt: number, fix?: Fix) {
  const usual = Math.min(t.stops[halt][1], t.times[2 * halt])
  if (!fix || fix.cancelled) return usual - LEAD
  const last = fix.calls.findLastIndex((c) => c.arrived || c.departed)
  const { starts } = route(t)
  const soonest =
    last < 0
      ? usual
      : fix.times[2 * last + (fix.calls[last].departed ? 1 : 0)] +
        (60 * (starts[stop] - starts[last])) / maxSpeed(t)
  return Math.min(fix.times[2 * halt], Math.max(usual, soonest)) - LEAD
}

// Close to the stop, or near the start of a route, one halt may be all there is.
export function planAlarm(t: Train, day: number, stop: number, now: number, fix?: Fix) {
  const due = eventTime(day, timesFor(t, fix)[2 * stop])
  if (due <= now || fix?.cancelled || fix?.calls[stop]?.skipped) return
  for (const count of [2, 1]) {
    const halt = haltBefore(stop, count, fix)
    const at = eventTime(day, wakeMinute(t, stop, halt, fix))
    if (at > now) {
      const before = Math.min(count, stop)
      return {
        num: t.num,
        day,
        stop,
        code: t.stops[stop][0],
        before,
        near: t.stops[halt][0],
        at,
        due,
      }
    }
  }
}

// An earlier time always applies, at once if the train is already that close.
// Small delays do not, so each check is at least ten minutes after the last.
export function moveAlarm(alarm: Alarm, t: Train, fix: Fix, now: number): Alarm {
  const { day, stop, before } = alarm
  if (fix.cancelled || t.stops[stop]?.[0] !== alarm.code) return alarm
  const halt = haltBefore(stop, before, fix)
  const next = Math.max(now, eventTime(day, wakeMinute(t, stop, halt, fix)))
  const at = next < alarm.at || next >= alarm.at + STEP * MIN ? next : alarm.at
  return { ...alarm, near: t.stops[halt][0], at, due: eventTime(day, fix.times[2 * stop]) }
}

export const expired = (alarm: Alarm, now: number) => now > Math.max(alarm.at, alarm.due) + EXPIRES

// Someone already on board may have left the origin days ago. Offer each run
// which has yet to reach the stop, up to the next departure.
export function alarmDays(
  t: Train,
  stop: number,
  now: number,
  fixOn: (day: number) => Fix | undefined,
) {
  const days: number[] = []
  for (let day = today(now) - 6; day <= today(now) + 1; day++) {
    const fix = fixOn(day)
    if ((enabled(t, day) || fix) && eventTime(day, timesFor(t, fix)[2 * stop]) > now) days.push(day)
  }
  return days
}
