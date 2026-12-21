import { numbered, type Train } from './catalog.ts'
import { dayString, start, MIN, DAY, today } from './time.ts'
import { record, text, timestamp, codeOf, type Obj } from './reportFields.ts'
import { enabled, runId, type Fix, type Fixes } from './motion.ts'

// A notice applies to one booked run, even if the new departure is tomorrow.
// It is independent of the provider's moving map and of station-level skips.
type Notice = {
  number: string
  day: number
  stamp: number
  until: number
  from: string
  to: string
  status: 'CANCELLED' | 'REINSTATED' | 'RESCHEDULED' | 'PARTIAL' | 'DIVERTED'
  revised?: number
  first?: number
  last?: number
  held?: boolean
}
export type Bulletin = {
  issued: number
  entries: Map<string, Notice>
  rejected: number
  incomplete: boolean
  nextPage?: number
  total?: number
}

function shortened(t: Train, change: Obj) {
  const info = record(change.partiallyCancelled)
  const code = codeOf(record(info.newStation))
  const i = t.stops.findIndex(([c]) => c === code)
  if (i <= 0 || i >= t.stops.length - 1 || i !== t.stops.findLastIndex(([c]) => c === code)) return
  const from = codeOf(record(info.cancelledFrom)),
    to = codeOf(record(info.cancelledTo))
  if (
    info.changeType === 'SOURCE' &&
    info.shortOriginated === true &&
    !info.shortTerminated &&
    (!from || from === t.stops[0][0]) &&
    (!to || to === code)
  )
    return { first: i }
  if (
    info.changeType === 'DESTINATION' &&
    info.shortTerminated === true &&
    !info.shortOriginated &&
    (!from || from === code) &&
    (!to || to === t.stops.at(-1)![0])
  )
    return { last: i }
}

function noticeOf(c: Obj, issued: number): Notice | undefined {
  const number = c.trainNumber,
    date = c.startDate
  if (
    typeof number !== 'string' ||
    !/^\d{5}[A-Z]?$/.test(number) ||
    number.startsWith('00000') ||
    typeof date !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(date)
  )
    return
  const day = Date.parse(date) / DAY
  const t = numbered.get(number)
  const stamp = timestamp(c.lastUpdatedAt)
  if (
    !Number.isInteger(day) ||
    dayString(day) !== date ||
    day > today(issued) + 1 ||
    day < today(issued) - 6 ||
    stamp === undefined ||
    stamp > issued + MIN ||
    stamp < issued - 3 * DAY
  )
    return

  // Some full cancellations have no station metadata at all. Require both
  // cancellation fields and veto any contradictory endpoint that IS present.
  const from = [text(c.sourceStationCode), codeOf(record(c.sourceStation))]
  const to = [text(c.destinationStationCode), codeOf(record(c.destinationStation))]
  const src = t?.stops[0][0] ?? (from[0] || from[1])
  const dst = t?.stops.at(-1)?.[0] ?? (to[0] || to[1])
  if (!t && [src, dst].some((code) => code && !/^[A-Z0-9]{1,7}$/.test(code))) return
  if (from.some((code) => code && code !== src) || to.some((code) => code && code !== dst)) return
  if (t?.regional && (!from.includes(src) || !to.includes(dst))) return
  const until = t
    ? Math.min(issued + DAY, start(day) + t.times.at(-2)! * MIN + 2 * DAY)
    : issued + DAY
  if (until <= issued) return
  const base = { number, day, stamp, until, from: src, to: dst }
  const status = text(c.status).toLowerCase()
  // Repeated cancellations can remove a weekday or even the entire service
  // from the inferred calendar. Keep the notice without synthesizing a train.
  if (c.primaryType === 'CANCELLED') {
    if (status !== 'cancelled' || c.partiallyCancelled || c.diverted || c.rescheduled) return
    return { ...base, status: 'CANCELLED' }
  }
  if (c.primaryType === 'REINSTATED') {
    if (status !== 'reinstated' || !src || !dst || !from.includes(src) || !to.includes(dst)) return
    return { ...base, status: 'REINSTATED' }
  }
  if (!t || !enabled(t, day)) return
  switch (c.primaryType) {
    case 'RESCHEDULED': {
      const info = record(c.rescheduled)
      const delay = info.delayMinutes
      if (
        typeof delay !== 'number' ||
        !Number.isInteger(delay) ||
        delay <= 0 ||
        delay > 1440 ||
        codeOf(record(info.station)) !== src ||
        status === 'cancelled' ||
        c.partiallyCancelled ||
        c.diverted
      )
        return
      const revised = start(day) + (t.stops[0][2] + delay) * MIN
      return {
        ...base,
        status: 'RESCHEDULED',
        revised,
        held: (status === 'not-started' || status === 'not_started') && stamp >= revised,
      }
    }
    case 'PARTIALLY_CANCELLED':
    case 'SHORT_ORIGINATED':
    case 'SHORT_TERMINATED':
      return { ...base, status: 'PARTIAL', ...shortened(t, c) }
    case 'DIVERTED':
      return { ...base, status: 'DIVERTED' }
  }
}

function differentEndpoints(a: Notice, b: Notice) {
  return (a.from && b.from && a.from !== b.from) || (a.to && b.to && a.to !== b.to)
}

export function readChanges(raw: unknown, now: number, prior?: Bulletin, page = 1): Bulletin {
  const wrapper = record(raw),
    data = record(wrapper.data),
    meta = record(wrapper.meta)
  const issued = timestamp(record(data.summary).updatedAt)
  if (
    wrapper.success === false ||
    !Array.isArray(data.trains) ||
    data.trains.length > 1000 ||
    issued === undefined ||
    issued > now + MIN ||
    issued < now - 15 * MIN ||
    (prior && issued < prior.issued)
  )
    throw Error('Unusable service-change snapshot')
  // A second page can only extend the same snapshot. Never stitch two
  // differently ordered lists together during a refresh.
  if (
    (meta.page !== undefined && meta.page !== page) ||
    (page > 1 &&
      (prior?.nextPage !== page ||
        meta.page !== page ||
        prior.issued !== issued ||
        meta.total !== prior.total ||
        meta.limit !== 1000))
  )
    throw Error('Service changes have refreshed')
  if (page === 1 && prior && issued === prior.issued) return prior
  const entries = new Map<string, Notice>()
  // An omission, truncated page or transport failure cannot reinstate a train.
  for (const [id, entry] of prior?.entries ?? []) if (entry.until > now) entries.set(id, entry)
  const batch = new Map<string, Notice | null>()
  let rejected = page === 1 ? 0 : (prior?.rejected ?? 0)
  for (const rawChange of data.trains) {
    const notice = noticeOf(record(rawChange), issued)
    if (!notice) {
      rejected++
      continue
    }
    const id = notice.number + '@' + notice.day
    const other = batch.get(id)
    if (other === null) continue
    if (
      other &&
      (differentEndpoints(other, notice) ||
        other.status !== notice.status ||
        other.first !== notice.first ||
        other.last !== notice.last ||
        (other.stamp === notice.stamp && other.revised !== notice.revised))
    ) {
      // Isolate conflicting runs without losing unrelated valid cancellations.
      batch.set(id, null)
      rejected++
      continue
    }
    if (!other || other.stamp < notice.stamp) batch.set(id, notice)
  }
  for (const [id, notice] of batch) {
    if (!notice) continue
    const prev = entries.get(id)
    if (
      prev &&
      (differentEndpoints(prev, notice) ||
        prev.stamp > notice.stamp ||
        (prev.stamp === notice.stamp &&
          (prev.status !== notice.status || prev.revised !== notice.revised)) ||
        (prev.status === 'CANCELLED' && !['CANCELLED', 'REINSTATED'].includes(notice.status)))
    ) {
      rejected++
      continue
    }
    entries.set(id, notice)
  }
  const total =
    typeof meta.total === 'number' && Number.isSafeInteger(meta.total) ? meta.total : undefined
  const seen = (page - 1) * 1000 + data.trains.length
  const incomplete = Number(meta.totalPages) > page || (total !== undefined && total > seen)
  const nextPage =
    incomplete &&
    meta.limit === 1000 &&
    data.trains.length === 1000 &&
    total !== undefined &&
    total > seen &&
    total <= 12000
      ? page + 1
      : undefined
  return { issued, entries, rejected, incomplete, nextPage, total }
}

// Full cancellations can also apply to a number found only by a station
// check or a manual schedule lookup. Never build a route from a notice.
export type Cancellations = ReadonlyMap<string, Notice>
export function currentCancellations(feed: Bulletin | undefined, now: number): Cancellations {
  const list = new Map<string, Notice>()
  if (feed && feed.issued <= now + MIN) {
    for (const [id, n] of feed.entries) {
      if (n.status === 'CANCELLED' && n.until > now) list.set(id, n)
    }
  }
  return list
}

export function cancellationFor(
  list: Cancellations | undefined,
  num: string,
  day: number,
  from: string,
  to: string,
) {
  const n = list?.get(num + '@' + day)
  if (n && (!n.from || n.from === from) && (!n.to || n.to === to)) return n
}

export function lookupCancellation(t: Train, day: number, list: Cancellations) {
  const notice = cancellationFor(list, t.num, day, t.stops[0][0], t.stops.at(-1)![0])
  if (notice) return changedFix(t, notice, notice.stamp)
}

function changedFix(t: Train, n: Notice, issued: number, prev?: Fix): Fix | undefined {
  if (n.status === 'REINSTATED') return prev?.cancelled && prev.stamp < n.stamp ? undefined : prev
  if (prev?.cancelled && (n.status !== 'CANCELLED' || prev.stamp >= n.stamp)) return prev
  const base: Fix = {
    number: t.num,
    day: n.day,
    station: '',
    stamp: n.stamp,
    checked: issued,
    calls: [],
    times: t.times,
    eta: true,
    cancelled: false,
    bulletin: true,
  }
  if (n.status === 'CANCELLED') {
    return {
      ...base,
      cancelled: true,
      eta: false,
      disputed: prev?.eventStamp !== undefined && prev.eventStamp >= n.stamp,
    }
  }
  if (prev?.completed) return prev
  if (n.status === 'RESCHEDULED' && n.revised !== undefined) {
    if (
      prev?.changedRoute ||
      prev?.eventStamp !== undefined ||
      prev?.calls.some((c) => c.departed || c.arrived) ||
      (prev?.network && !prev.held && prev.stamp >= n.revised) ||
      (prev?.revisedDeparture && prev.stamp >= n.stamp)
    )
      return prev
    const delta = (n.revised - start(n.day)) / MIN - t.times[1]
    return {
      ...base,
      station: t.stops[0][0],
      revisedDeparture: n.revised,
      held: n.held || prev?.held,
      times: t.times.map((v) => v + delta),
    }
  }
  if (n.first === undefined && n.last === undefined) {
    return { ...base, changedRoute: n.status === 'DIVERTED' ? 'diverted' : 'partial' }
  }
  const first = n.first ?? 0,
    last = n.last ?? t.stops.length - 1
  const index = prev?.eventIndex ?? prev?.anchor?.index
  const usable =
    prev && !prev.changedRoute && (index === undefined || (index >= first && index <= last))
  const source = usable ? prev : base
  return limitRoute(t, source, n.first, n.last)
}

// Share call numbering and boundary clocks between reported and planned
// changes. Neither source can move a pin into the cancelled section.
export function limitRoute(t: Train, source: Fix, from?: number, to?: number): Fix {
  const first = from ?? 0,
    last = to ?? t.stops.length - 1
  const times = source.times.slice()
  const calls = t.stops.map((_, i) =>
    i < first || i > last ? { skipped: true } : (source.calls[i] ?? {}),
  )
  // A new source has no arrival, a new terminal has no onward departure.
  times[first * 2] = times[first * 2 + 1]
  times[last * 2 + 1] = times[last * 2]
  return { ...source, first: from, last: to, times, calls }
}

export function applyChanges(fixes: Fixes, feed: Bulletin | undefined, now: number): Fixes {
  if (!feed) return fixes
  let result = fixes
  for (const [id, notice] of feed.entries) {
    const t = numbered.get(notice.number)
    if (!t || notice.until <= now || feed.issued > now + MIN || runId(t, notice.day) !== id)
      continue
    const fix = changedFix(t, notice, feed.issued, fixes[id])
    if (fix === fixes[id]) continue
    if (result === fixes) result = { ...fixes }
    if (fix) result[id] = fix
    else delete result[id]
  }
  return result
}
