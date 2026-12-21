import { useEffect, useMemo, useRef, useState } from 'react'
import {
  applyChanges,
  currentCancellations,
  readChanges,
  type Bulletin,
} from '../core/serviceChanges'
import { readArrivals, applyArrivals } from '../core/arrivals'
import { combineReports, readNetwork, type MapReports } from '../core/networkReports'
import { applyServiceCalendar } from '../core/serviceCalendar'
import { request } from '../core/reports'
import type { Fixes } from '../core/motion'
import { MIN } from '../core/time'

// One visible map open, then explicit refreshes only. A clock tick may age a
// notice or a label. It must never cause another provider request.
export function useServiceChanges(
  local: Fixes,
  now: number,
  live: boolean,
  complete: boolean,
  tracks: boolean,
) {
  const [bulletin, setBulletin] = useState<Bulletin>()
  const [network, setNetwork] = useState<MapReports>()
  const [arrivals, setArrivals] = useState<Fixes>()
  const [failure, setFailure] = useState({ changes: false, map: false, arrivals: false })
  const [loading, setLoading] = useState(0)
  const [checked, setChecked] = useState(0)
  const started = useRef({ changes: false, map: false })
  function load(changes: boolean, map: boolean, page = 1) {
    if (!live || !complete || document.hidden) return
    const done = () => {
      setLoading((n) => n - 1)
      if (page === 1) setChecked(Date.now())
    }
    if (changes) {
      started.current.changes = true
      setLoading((n) => n + 1)
      void request(
        page === 1 ? 'live/exceptions?limit=1000' : `live/exceptions?limit=1000&page=${page}`,
      )
        .then((raw) => {
          setBulletin(readChanges(raw, Date.now(), bulletin, page))
          setFailure((prev) => ({ ...prev, changes: false }))
        })
        .catch(() => setFailure((prev) => ({ ...prev, changes: true })))
        .finally(done)
    }
    if (map && tracks) {
      started.current.map = true
      setLoading((n) => n + 1)
      void request('live/map')
        .then((raw) => {
          setNetwork(readNetwork(raw, Date.now(), network))
          setFailure((prev) => ({ ...prev, map: false }))
        })
        .catch(() => setFailure((prev) => ({ ...prev, map: true })))
        .finally(done)
      setLoading((n) => n + 1)
      void request('live/trains?status=arrived')
        .then((raw) => {
          setArrivals(readArrivals(raw, Date.now(), arrivals))
          setFailure((prev) => ({ ...prev, arrivals: false }))
        })
        .catch(() => setFailure((prev) => ({ ...prev, arrivals: true })))
        .finally(done)
    }
  }
  useEffect(() => {
    if (!live || !complete) return
    const open = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', open)
      load(!started.current.changes, !started.current.map)
    }
    if (document.hidden) document.addEventListener('visibilitychange', open)
    else open()
    return () => document.removeEventListener('visibilitychange', open)
  }, [live, complete, tracks])
  const canRefresh = live && complete && !loading && now - checked >= MIN
  function refresh() {
    if (canRefresh) load(true, true)
  }
  const moreChanges =
    live && bulletin?.nextPage && now - bulletin.issued <= 15 * MIN && !failure.changes
      ? () => {
          if (!loading) load(true, false, bulletin.nextPage)
        }
      : undefined
  const matched = useMemo(() => combineReports(local, network), [local, network])
  const minute = Math.floor(now / MIN)
  const cancellations = useMemo(
    () => currentCancellations(live ? bulletin : undefined, now),
    [live, bulletin, minute],
  )
  const fixes = useMemo(() => {
    if (!live) return local
    const fixes = applyArrivals(applyChanges(matched, bulletin, now), arrivals)
    return complete ? applyServiceCalendar(fixes, bulletin, now) : fixes
  }, [live, complete, matched, bulletin, minute, local, arrivals])
  return {
    fixes,
    cancellations,
    refresh,
    moreChanges,
    canRefresh,
    loading: !!loading,
    mapAt: network?.issued,
    noticesAt: bulletin?.issued,
    unavailable:
      live &&
      (failure.changes ||
        !!bulletin?.incomplete ||
        (!!bulletin && now - bulletin.issued > 30 * MIN)),
    arrivalsUnavailable: live && failure.arrivals,
    mapUnavailable: live && (failure.map || (!!network && now - network.issued > 30 * MIN)),
  }
}
