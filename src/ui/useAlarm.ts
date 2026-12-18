import { useEffect, useRef, useState } from 'react'
import { numbered, type Train } from '../core/catalog'
import { CHECK, expired, moveAlarm, readAlarm, type Alarm } from '../core/alarm'
import { runId, type Fixes } from '../core/motion'
import { MIN } from '../core/time'
import { keepSound, startSound, stopSound, testSound } from './alarmSound'
import { useStored } from './preferences'

export type AlarmState = 'on' | 'paused' | 'ringing' | 'missed'

// The alarm follows the real clock, even while the map shows another time.
export function useAlarm(
  fixes: Fixes,
  check: (t: Train, day: number) => Promise<void>,
  open: () => void,
) {
  const [stored, save] = useStored<Alarm | null>('alarm', null, true)
  const alarm = readAlarm(stored)
  const [state, setState] = useState<AlarmState>('paused')
  const [late, setLate] = useState(0)
  const [awake, setAwake] = useState(true)
  const checkedFor = useRef(0)
  const active = !!alarm
  const train = alarm && numbered.get(alarm.num)
  const fix = train && fixes[runId(train, alarm.day)]

  function update() {
    if (!alarm) {
      stopSound()
      return
    }
    const now = Date.now()
    if (expired(alarm, now)) {
      stopSound()
      setState('missed')
      return
    }
    const ringing = now >= alarm.at
    const playing = keepSound(ringing)
    if (ringing) {
      navigator.vibrate?.([700, 200])
      if (state !== 'ringing') {
        setLate(Math.floor((now - alarm.at) / MIN))
        open()
      }
    }
    setState(ringing ? 'ringing' : playing ? 'on' : 'paused')
    // Ask once, just before ringing, whether a late train allows more sleep.
    // With no reply the alarm rings as planned. Never poll through the night.
    if (!ringing && now >= alarm.at - CHECK && checkedFor.current !== alarm.at && train) {
      checkedFor.current = alarm.at
      void check(train, alarm.day)
    }
  }
  const latest = useRef(update)
  useEffect(() => {
    latest.current = update
  })
  useEffect(() => {
    const now = Date.now()
    if (alarm && train && fix && now < alarm.at) save(moveAlarm(alarm, train, fix, now))
  }, [fix])
  useEffect(() => {
    if (!active) return
    let lock: WakeLockSentinel | undefined,
      ended = false
    // A reload loses the sound. Most browsers need another tap to allow it.
    startSound().catch(() => {})
    const timer = window.setInterval(() => latest.current(), 1000)
    async function stayAwake() {
      if (document.hidden) return
      try {
        lock = await navigator.wakeLock.request('screen')
        if (ended) void lock.release()
        else setAwake(true)
        lock.addEventListener('release', () => {
          if (!ended && !document.hidden) setAwake(false)
        })
      } catch {
        setAwake(false)
      }
    }
    void stayAwake()
    document.addEventListener('visibilitychange', stayAwake)
    return () => {
      ended = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', stayAwake)
      void lock?.release()
      stopSound()
      navigator.vibrate?.(0)
    }
  }, [active])

  // Call from a tap. A browser that blocks the sound cannot wake anyone.
  async function turnOn(next: Alarm) {
    await startSound()
    setState('on')
    save(next)
  }
  async function resume() {
    await startSound()
    setState('on')
  }
  async function test() {
    await testSound(3)
    window.setTimeout(() => latest.current(), 3000)
  }
  return { alarm, fix, state, late, awake, turnOn, resume, test, cancel: () => save(null) }
}
