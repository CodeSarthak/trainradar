import { numbered, name, point, type Train } from './catalog.ts'
import { type BoardReport } from './reports.ts'
import { type Fixes, fresh } from './motion.ts'
import { board, passages } from './explore.ts'
import { start, MIN } from './time.ts'

export type BoardFilter = 'all' | 'depart' | 'arrive' | 'pass'
export type EventLine = {
  id: string
  num: string
  train?: Train
  day?: number
  title: string
  route: string
  at: number
  event: 'Dep' | 'Arr' | 'Pass'
  scheduled?: number
  delay?: number
  platform?: string
  listed?: boolean
  actual?: boolean
  cancelled?: boolean
  extra?: boolean
}
export function stationEvents(
  code: string,
  ts: number,
  fixes: Fixes,
  filter: BoardFilter,
  reports: BoardReport[] = [],
): EventLine[] {
  const now = (at: number) => at >= ts - 15 * MIN && at <= ts + 180 * MIN
  if (filter === 'pass')
    return passages(point(code), 0.21, ts, fixes, 15, 180, code).map((v) => ({
      id: v.id + '-' + v.index,
      num: v.t.num,
      train: v.t,
      day: v.day,
      title: v.t.to,
      route: v.t.name,
      at: v.at,
      event: 'Pass',
    }))
  const lines: EventLine[] = []
  const known = new Map<string, BoardReport[]>()
  for (const row of reports) {
    const values = known.get(row.num) || []
    values.push(row)
    known.set(row.num, values)
  }
  // Widen the candidate window to retain late inbound trains, then filter
  // and sort using the time actually shown on the board.
  for (const v of board(
    code,
    ts,
    fixes,
    reports.length ? 24 * 60 : 15,
    reports.length ? 360 : 180,
  )) {
    const { t, day, index, kind } = v
    if (
      (filter === 'depart' && kind === 'destination') ||
      (filter === 'arrive' && kind === 'origin')
    )
      continue
    const [, , d] = t.stops[index],
      arrive = start(day) + t.stops[index][1] * MIN,
      depart = start(day) + d * MIN
    const rows = known.get(t.num)
    const match =
      rows?.find(
        (r) =>
          r.checked &&
          r.day === day &&
          ((r.arr !== undefined && Math.abs(r.arr - arrive) < 90 * MIN) ||
            (r.dep !== undefined && Math.abs(r.dep - depart) < 90 * MIN)),
      ) || rows?.find((r) => !r.checked && (r.day === day || r.day === undefined))
    const fix = fixes[v.id]
    const call = fresh(fix, ts) ? fix.calls[index] : undefined
    const arrival = match?.eta ?? v.at
    const dep =
      filter === 'depart' ||
      kind === 'origin' ||
      (kind === 'stop' && filter === 'all' && (match?.arrived || arrival < ts))
    const scheduled = dep ? (match?.dep ?? depart) : (match?.arr ?? arrive)
    const posted = dep ? match?.etd : match?.eta
    const actual = dep ? call?.departed : call?.arrived
    const at = actual
      ? dep
        ? v.until
        : v.at
      : (posted ??
        (match?.delay !== undefined ? scheduled + match.delay * MIN : dep ? v.until : v.at))
    if (!now(at)) continue
    const delay =
      actual || posted !== undefined || match?.delay !== undefined || call
        ? Math.round((at - scheduled) / MIN)
        : undefined
    const platform = match?.checked
      ? match.platform || call?.platform
      : call?.platform || match?.listed
    lines.push({
      id: v.id + '-' + index,
      num: t.num,
      train: t,
      day,
      title: kind === 'destination' ? 'From ' + t.from : t.to,
      route: t.name,
      event: dep ? 'Dep' : 'Arr',
      at,
      scheduled,
      delay,
      platform,
      listed: !match?.checked && !call?.platform,
      actual: actual || (dep ? match?.departed : match?.arrived),
      cancelled: match?.cancelled,
    })
  }
  // An explicitly checked board may include a new service not in the local
  // snapshot. Only surface a station-matched dated call, never an invented route.
  for (const r of reports) {
    if (numbered.has(r.num) || !r.checked || r.day === undefined) continue
    if (
      (filter === 'depart' && r.dep === undefined) ||
      (filter === 'arrive' && r.arr === undefined)
    )
      continue
    const dep =
      filter === 'depart' ||
      r.arr === undefined ||
      (filter === 'all' && r.dep !== undefined && (r.arrived || (r.eta ?? r.arr) < ts))
    const scheduled = dep ? r.dep : r.arr
    const posted = dep ? r.etd : r.eta
    const at = posted ?? scheduled
    if (!scheduled || !at || !now(at)) continue
    lines.push({
      id: r.num + '@' + r.day,
      num: r.num,
      day: r.day,
      extra: true,
      title: code === r.to ? 'From ' + name(r.from) : name(r.to),
      route: r.trainName,
      at,
      event: dep ? 'Dep' : 'Arr',
      scheduled,
      delay: posted !== undefined ? Math.round((at - scheduled) / MIN) : undefined,
      platform: r.platform,
      actual: dep ? r.departed : r.arrived,
      cancelled: r.cancelled,
    })
  }
  return lines.sort((a, b) => a.at - b.at || a.num.localeCompare(b.num))
}
