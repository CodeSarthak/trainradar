import { useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { numbered, numberFormat } from '../core/catalog'
import { fresh, recentEvent } from '../core/motion'
import { clock, dayLabel, today } from '../core/time'
import { useApp } from './controller'

export function NetworkUpdates() {
  const a = useApp()
  const updates = a.updates
  const [limit, setLimit] = useState(6)
  if (!a.clock.live || !a.complete) return null
  const matched = a.all.filter(({ fix }) =>
    fix?.network ? fresh(fix, a.now) : recentEvent(fix, a.now),
  ).length
  const projected = a.all.filter(({ fix }) => fix?.network && !fresh(fix, a.now)).length
  const time = (ms: number) => (today(ms) === a.day ? '' : dayLabel(today(ms)) + ' · ') + clock(ms)
  const stamp = updates.mapAt
  const known = Object.values(a.fixes)
    .filter(
      (f) =>
        f.day === a.day &&
        (f.cancelled ||
          f.held ||
          f.changedRoute ||
          f.first !== undefined ||
          f.last !== undefined ||
          f.revisedDeparture !== undefined),
    )
    .map((f) => ({
      number: f.number,
      title: numbered.get(f.number)?.name ?? 'Service update',
      label: f.plannedCancellation
        ? 'Planned cancellation'
        : f.cancelled
          ? 'Cancelled'
          : f.held
            ? 'On hold'
            : f.changedRoute === 'diverted'
              ? 'Diverted'
              : f.revisedDeparture
                ? 'Now ' + clock(f.revisedDeparture)
                : 'Shortened',
    }))
  const extra = [...updates.cancellations.values()]
    .filter((n) => n.day === a.day && !numbered.has(n.number))
    .map((n) => ({
      number: n.number,
      title: n.from && n.to ? n.from + ' → ' + n.to : 'Outside timetable',
      label: 'Cancelled',
    }))
  const changes = [...known, ...extra].sort((x, y) => x.number.localeCompare(y.number))
  return (
    <div className="network-coverage">
      <div className="split">
        <strong>Network updates</strong>
        <button
          className="text-btn"
          onClick={updates.refresh}
          disabled={!updates.canRefresh}
          aria-label="Refresh network reports"
        >
          <RefreshCw className={updates.loading ? 'spin' : ''} size={13} />
          {updates.loading ? 'Checking…' : updates.canRefresh ? 'Refresh' : 'Checked'}
        </button>
      </div>
      <p>
        {numberFormat(matched)} of {numberFormat(a.all.length)} map estimates use a report from the
        last 30 minutes.
      </p>
      {!!projected && <p>{numberFormat(projected)} use an older map report.</p>}
      {stamp && <p>Map · {time(stamp)} IST</p>}
      {updates.noticesAt && <p>Service changes · {time(updates.noticesAt)} IST</p>}
      {updates.mapUnavailable && <p>Some positions may be out of date.</p>}
      {updates.arrivalsUnavailable && <p>Some completed trains may still appear.</p>}
      {updates.moreChanges ? (
        <button className="text-btn" onClick={updates.moreChanges} disabled={updates.loading}>
          Load more service changes
        </button>
      ) : (
        updates.unavailable && <p>Service changes may be missing. Check NTES before travelling.</p>
      )}
      {!!changes.length && (
        <details>
          <summary>{numberFormat(changes.length)} changes to today’s departures</summary>
          {changes.slice(0, limit).map(({ number, title, label }) => (
            <button
              className="changed-service"
              key={number}
              onClick={() => {
                a.show(undefined)
                const t = numbered.get(number)
                if (t) a.select(t, a.day)
                else a.find(number)
              }}
            >
              <b>{number}</b>
              <span>{title}</span>
              <strong>{label}</strong>
              <ChevronRight size={13} />
            </button>
          ))}
          {changes.length > limit && (
            <button className="text-btn" onClick={() => setLimit((n) => n + 12)}>
              Show more
            </button>
          )}
        </details>
      )}
    </div>
  )
}
