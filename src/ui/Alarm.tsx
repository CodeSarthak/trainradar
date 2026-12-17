import { useEffect, useState } from 'react'
import { AlarmClock, ChevronDown, LockKeyhole, TriangleAlert, Volume2 } from 'lucide-react'
import { name, numbered } from '../core/catalog'
import { alarmDays, planAlarm, type Alarm } from '../core/alarm'
import { canReport, eventTime, runId, timesFor } from '../core/motion'
import { clock, dayLabel, duration, MIN, today } from '../core/time'
import { useApp } from './controller'
import { StopPick } from './JourneyForm'

const stopsAway = (n: number) => n + (n === 1 ? ' stop' : ' stops')
const place = (code: string) => name(code) + ' (' + code + ')'

function Times({ alarm }: { alarm: Alarm }) {
  return (
    <div className="passport-estimate alarm-times">
      <span>Rings at</span>
      <strong>
        {clock(alarm.at)} <small>IST · {dayLabel(today(alarm.at), true)}</small>
      </strong>
      <p>
        Near {place(alarm.near)}, {stopsAway(alarm.before)} before {place(alarm.code)}. Your stop is
        expected at {clock(alarm.due)}, about {duration((alarm.due - alarm.at) / MIN)} later.
      </p>
    </div>
  )
}

function Limits({ at }: { at: number }) {
  return (
    <div className="alarm-limits">
      <p>
        <b>Keep this page open with the screen on.</b> Locking the phone, switching apps or playing
        other audio can stop the alarm. Plug in your phone and turn up the media volume.
      </p>
      <p>
        <b>Set a backup for {clock(at)} in your phone’s clock app.</b> A website can’t set that
        alarm for you.
      </p>
    </div>
  )
}

function Problem({ children }: { children: string }) {
  return (
    <p className="notice" role="alert">
      <TriangleAlert size={16} />
      <span>{children}</span>
    </p>
  )
}

function AlarmForm() {
  const a = useApp()
  const { train, day: viewed } = a.selected!
  const [stop, setStop] = useState(train.stops.length - 1)
  const [chosen, setChosen] = useState(viewed)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [])
  const fixOn = (day: number) => a.reports[runId(train, day)]
  const days = alarmDays(train, stop, now, fixOn)
  const day = days.includes(chosen) ? chosen : days[0]
  const fix = day === undefined ? undefined : fixOn(day)
  const plan = day === undefined ? undefined : planAlarm(train, day, stop, now, fix)
  const sound = (action: () => Promise<void>) => () => {
    setError('')
    action().catch(() =>
      setError('This browser blocked the sound, so the alarm is off. Use your phone’s clock app.'),
    )
  }
  return (
    <form className="passport-form" onSubmit={(e) => e.preventDefault()}>
      <strong>
        {train.num} · {train.name}
      </strong>
      <StopPick
        label="Wake me before"
        train={train}
        value={stop}
        start={1}
        end={train.stops.length}
        change={setStop}
      />
      {days.length > 0 && (
        <label>
          Expected there
          <span className="passport-select">
            <select value={day} onChange={(e) => setChosen(Number(e.target.value))}>
              {days.map((d) => {
                const at = eventTime(d, timesFor(train, fixOn(d))[2 * stop])
                return (
                  <option key={d} value={d}>
                    {dayLabel(today(at), true)}, {clock(at)} · left {train.stops[0][0]}{' '}
                    {dayLabel(d)}
                  </option>
                )
              })}
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
      )}
      {plan ? (
        <>
          <Times alarm={plan} />
          <p className="note">
            If the train is late, this may wake you early.{' '}
            {canReport(train)
              ? 'We check for a newer report just before ringing.'
              : 'This service has no running reports.'}
          </p>
          <Limits at={plan.at} />
        </>
      ) : (
        <Problem>
          {fix?.cancelled
            ? 'This run was reported cancelled. Check NTES before you travel.'
            : fix?.calls[stop]?.skipped
              ? 'This train is reported to skip this stop. Check NTES.'
              : days.length
                ? 'It’s too late to set an alarm for this stop. The train should be there soon.'
                : 'No run reaches this stop soon. Set the alarm on the day you travel.'}
        </Problem>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="passport-actions">
        <button type="button" className="secondary" onClick={sound(a.alarm.test)}>
          <Volume2 size={16} /> Test sound
        </button>
        <button
          type="button"
          className="primary"
          disabled={!plan}
          onClick={sound(() => a.alarm.turnOn(plan!))}
        >
          <AlarmClock size={16} /> Turn on
        </button>
      </div>
      <p className="passport-privacy">
        <LockKeyhole size={13} /> Your stop stays in this browser.
      </p>
    </form>
  )
}

function ActiveAlarm({ alarm }: { alarm: Alarm }) {
  const { alarm: control, show, notify } = useApp()
  const { state, fix, late, awake } = control
  const train = numbered.get(alarm.num)
  const reported = !train || canReport(train)
  const [error, setError] = useState(false)
  function finish(message: string) {
    control.cancel()
    show(undefined)
    notify(message)
  }
  if (state === 'ringing')
    return (
      <div className="alarm-ringing" role="alert">
        <AlarmClock size={42} />
        <h2>Wake up for {name(alarm.code)}</h2>
        <p>
          You may be {stopsAway(alarm.before)} away. The train is expected there at{' '}
          {clock(alarm.due)}. Check where you are before you get off.
        </p>
        {late > 0 && (
          <p>
            This alarm is {duration(late)} late. It was due at {clock(alarm.at)}, but this page was
            closed or paused.
          </p>
        )}
        <button className="primary wide" onClick={() => finish('Alarm stopped')}>
          Stop alarm
        </button>
      </div>
    )
  if (state === 'missed')
    return (
      <div className="passport-form">
        <Problem>
          {'This alarm was due at ' +
            clock(alarm.at) +
            ' on ' +
            dayLabel(today(alarm.at)) +
            '. This page was closed or paused, so it may not have rung.'}
        </Problem>
        <button className="primary wide" onClick={() => finish('Alarm cleared')}>
          Clear alarm
        </button>
      </div>
    )
  return (
    <div className="passport-form">
      <strong role="status">
        {state === 'on' ? 'Alarm on' : 'Alarm paused'} · {alarm.num}
      </strong>
      {state === 'paused' && (
        <>
          <Problem>This browser stopped the sound. Resume the alarm or it may not ring.</Problem>
          <button
            className="primary wide"
            onClick={() => {
              setError(false)
              control.resume().catch(() => setError(true))
            }}
          >
            Resume alarm
          </button>
        </>
      )}
      {error && <p role="alert">The sound is still blocked. Use your phone’s clock app.</p>}
      {!awake && (
        <Problem>
          This browser can’t keep the screen on. Change your phone’s screen timeout, or rely on the
          backup alarm.
        </Problem>
      )}
      {fix?.cancelled && (
        <Problem>This run was reported cancelled. Check NTES. The alarm is still on.</Problem>
      )}
      {fix?.calls[alarm.stop]?.skipped && (
        <Problem>This train is reported to skip your stop. Check NTES.</Problem>
      )}
      <Times alarm={alarm} />
      <p className="note">
        {fix && 'Last train report ' + clock(fix.stamp) + ' IST. '}
        {reported
          ? 'We check for a newer report just before ringing. A late train may move the alarm.'
          : 'This service has no running reports, so the alarm won’t move.'}
      </p>
      <Limits at={alarm.at} />
      <div className="passport-actions">
        <button className="secondary" onClick={() => control.test().catch(() => setError(true))}>
          <Volume2 size={16} /> Test sound
        </button>
        <button className="secondary" onClick={() => finish('Alarm cancelled')}>
          Cancel alarm
        </button>
      </div>
    </div>
  )
}

export function AlarmPanel() {
  const { alarm, selected } = useApp()
  return alarm.alarm ? (
    <ActiveAlarm alarm={alarm.alarm} />
  ) : selected ? (
    <AlarmForm key={selected.train.num} />
  ) : null
}

// Stays in view on every screen, so a paused alarm cannot go unnoticed.
export function AlarmBar() {
  const { alarm, show } = useApp()
  if (!alarm.alarm) return null
  const { state } = alarm
  return (
    <div className={'alarm-bar ' + state} role={state === 'on' ? 'status' : 'alert'}>
      <button className="surface" onClick={() => show('alarm')}>
        <AlarmClock size={16} />
        <b>{clock(alarm.alarm.at)}</b>
        <span>
          {state === 'on'
            ? 'Alarm on · ' + dayLabel(today(alarm.alarm.at))
            : state === 'paused'
              ? 'Alarm paused. Tap to resume'
              : state === 'ringing'
                ? 'Ringing. Tap to stop'
                : 'Missed alarm'}
        </span>
      </button>
    </div>
  )
}
