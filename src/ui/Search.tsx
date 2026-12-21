import { useMemo, useState, useDeferredValue, useEffect, useRef, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownUp,
  ChevronRight,
  Clock3,
  MapPin,
  Route,
  Search,
  Sunrise,
  X,
  LoaderCircle,
} from 'lucide-react'
import { numberQuery, parseQuestion } from '../core/questions'
import { Suggestions, QuestionResults } from './Questions'
import { name, numbered } from '../core/catalog'
import { clock, dayLabel, duration, MIN, today } from '../core/time'
import { stationMatches, search, between, byBreakfast } from '../core/explore'
import { useApp } from './controller'
import { Back, Heading, Hint, Row, StationRow, More } from './common'
import { enquiryUrl } from './detailParts'

export function HomeSearch() {
  const a = useApp()
  return (
    <div className="search-area">
      <button className="search-btn" onClick={() => a.find()}>
        <Search size={18} />
        <span>Search or ask the map</span>
        {!a.small && <kbd>/</kbd>}
      </button>
      <button
        className="icon route-find"
        title="Trains between stations"
        aria-label="Trains between stations"
        onClick={() => a.navigate({ kind: 'between' }, { snap: 'full' })}
      >
        <Route size={20} />
      </button>
    </div>
  )
}

const cities: [string, string][] = [
  ['Mumbai', 'CSMT'],
  ['Bengaluru', 'SBC'],
  ['New Delhi', 'NDLS'],
  ['Chennai', 'MAS'],
  ['Kolkata', 'HWH'],
  ['Hyderabad', 'SC'],
  ['Pune', 'PUNE'],
  ['Goa', 'MAO'],
]
export function Cities() {
  const a = useApp()
  return (
    <div className="cities">
      {cities.map(([city, code]) => (
        <button key={code} onClick={() => a.openStation(code)}>
          <MapPin size={13} />
          {city}
        </button>
      ))}
    </div>
  )
}

export function FindPanel() {
  const a = useApp()
  const [q, setQ] = useState(a.page.kind === 'search' ? a.page.query : '')
  const [limit, setLimit] = useState(18)
  const [busy, setBusy] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const searchBox = useRef<HTMLInputElement>(null)
  const term = numberQuery(useDeferredValue(q.trim()))
  const question = useMemo(
    () => a.scope?.question || parseQuestion(term),
    [term, a.complete, a.scope],
  )
  const places = useMemo(
    () => (question ? [] : stationMatches(term, 6)),
    [term, a.complete, question],
  )
  const choose = (query: string) => {
    setQ(query)
    a.setPage({ kind: 'search', query })
    setCursor(-1)
    a.setSnap('full')
  }
  const hits = useMemo(
    () => (question ? [] : search(term, a.running, 100)),
    [term, a.running, question],
  )
  const exact = hits.find((t) => t.num.toLowerCase() === term.toLowerCase())
  const missingNotices =
    !exact && /^\d{5}[A-Z]?$/i.test(term)
      ? [...a.updates.cancellations.values()]
          .filter((n) => n.number === term.toUpperCase())
          .sort((x, y) => y.day - x.day)
      : []
  // A normal search prefers an active or upcoming departure. Keep a dated
  // exception visible so searching a cancelled number doesn't silently show tomorrow.
  const notices =
    exact && a.clock.live
      ? Object.values(a.fixes).filter(
          (f) =>
            f.number === exact.num &&
            (f.cancelled ||
              f.held ||
              f.changedRoute ||
              f.first !== undefined ||
              f.last !== undefined ||
              f.revisedDeparture !== undefined) &&
            f.day !== a.viewRun(exact).day &&
            f.day >= a.day - 1 &&
            f.day <= a.day + 1,
        )
      : []
  const rows = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setCursor(-1)
    setLimit(18)
    if (rows.current) rows.current.scrollTop = 0
  }, [term])
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (!['Enter', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    const buttons = rows.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])')
    if (!buttons?.length) return
    e.preventDefault()
    if (e.key === 'Enter') {
      buttons[Math.max(0, cursor)]?.click()
      return
    }
    const i = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons.forEach((v) => v.classList.remove('focused'))
    buttons[i].classList.add('focused')
    buttons[i].scrollIntoView({ block: 'nearest' })
    setCursor(i)
  }
  return (
    <>
      <div className="search-area active-search">
        <div className="input-inner">
          <Search size={18} />
          <input
            autoFocus={!a.scope}
            ref={searchBox}
            value={q}
            onChange={(e) => choose(e.target.value)}
            onKeyDown={key}
            placeholder="Train, station or question"
            aria-label="Search trains or stations"
            inputMode="search"
          />
          {q && (
            <button
              title="Clear search"
              onClick={() => {
                choose('')
                searchBox.current?.focus()
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <button className="text-btn" onClick={a.back}>
          Cancel
        </button>
      </div>
      <div ref={rows} className="search-results">
        {question ? (
          <QuestionResults key={term} q={question} query={term} choose={choose} />
        ) : !term ? (
          <>
            <button
              className="wide-link"
              onClick={() => a.navigate({ kind: 'between' }, { snap: 'full' })}
            >
              <Route size={17} /> Trains between stations <ChevronRight size={16} />
            </button>
            <Suggestions choose={choose} />
            {!!a.recent.length && (
              <>
                <Heading title="Recent">
                  <button className="text-btn" onClick={() => a.setRecent([])}>
                    Clear
                  </button>
                </Heading>
                <div className="rows">
                  {a.recent
                    .slice(0, 5)
                    .map((id) =>
                      id.startsWith('s:') ? (
                        <StationRow code={id.slice(2)} key={id} />
                      ) : numbered.has(id) ? (
                        <Row key={id} train={numbered.get(id)} art={false} />
                      ) : null,
                    )}
                </div>
              </>
            )}
            <Heading title="Cities" />
            <Cities />
            <Heading title="Explore a train" />
            <div className="rows">
              {['20608', '12627', '12951', '26401'].map(
                (id) => numbered.has(id) && <Row key={id} train={numbered.get(id)} />,
              )}
            </div>
          </>
        ) : (
          <>
            {missingNotices.map((n) => (
              <p className="notice" key={n.day}>
                <span>
                  {n.number} · {dayLabel(n.day)} · Reported cancelled
                  {n.from && n.to ? ' · ' + n.from + ' → ' + n.to : ''}.{' '}
                  <a href={enquiryUrl} target="_blank" rel="noreferrer">
                    Check NTES
                  </a>
                </span>
              </p>
            ))}
            {exact &&
              notices.map((f) => (
                <Row
                  key={f.day}
                  train={exact}
                  day={f.day}
                  art={false}
                  meta={
                    dayLabel(f.day) +
                    ' · ' +
                    (f.cancelled
                      ? 'Cancelled'
                      : f.held
                        ? 'On hold'
                        : f.revisedDeparture
                          ? 'Rescheduled'
                          : 'Route changed')
                  }
                />
              ))}
            {exact && <Row train={exact} />}
            {!!places.length && (
              <>
                <Heading title="Stations" />
                <div className="rows">
                  {places.map((c) => (
                    <StationRow key={c} code={c} />
                  ))}
                </div>
              </>
            )}
            {!!hits.length && !exact && (
              <>
                <Heading title="Trains" />
                <div className="rows">
                  {hits.slice(0, limit).map((t) => (
                    <Row key={t.num} train={t} />
                  ))}
                </div>
                <More count={hits.length - limit} onClick={() => setLimit((l) => l + 18)} />
              </>
            )}
            {!a.complete && <p className="note">Loading the rest of the timetable…</p>}
            {a.complete && !places.length && !hits.length && !missingNotices.length && (
              <Hint icon={<Search />} title="No matches in the timetable">
                Try a station code like SBC, a five-digit number, or “fastest train in Goa”.
              </Hint>
            )}
            {/^\d{5}$/.test(term) && (
              <button
                className="wide-link"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  await a.missing(term)
                  setBusy(false)
                }}
              >
                {busy ? <LoaderCircle className="spin" size={17} /> : <Clock3 size={17} />}Check the
                latest schedule for {term}
                <ArrowUpRight size={15} />
              </button>
            )}
          </>
        )}
      </div>
    </>
  )
}

export function Between() {
  const a = useApp()
  const [from, setFrom] = useState(a.page.kind === 'between' ? a.page.a : undefined)
  const [to, setTo] = useState(a.page.kind === 'between' ? a.page.b : undefined)
  const [editing, setEditing] = useState<'from' | 'to' | undefined>(
    !from ? 'from' : !to ? 'to' : undefined,
  )
  const [term, setTerm] = useState('')
  const [limit, setLimit] = useState(15)
  const [sort, setSort] = useState(false)
  const wake = a.page.kind === 'between' && !!a.page.wake && !!from && !to
  const list = useMemo(
    () => (from && to ? between(from, to, a.now, a.fixes) : []),
    [from, to, a.fixes, Math.floor(a.now / MIN)],
  )
  const results = useMemo(() => stationMatches(term, 16), [term, a.complete])
  function set(c: string) {
    const f = editing === 'from' ? c : from,
      t = editing === 'to' ? c : to
    if (f === t) {
      a.notify('Choose a different station')
      return
    }
    setFrom(f)
    setTo(t)
    setEditing(!f ? 'from' : !t ? 'to' : undefined)
    setTerm('')
    setLimit(15)
    a.setPage({ kind: 'between', a: f, b: t })
  }
  return (
    <>
      <Back label="Between stations" />
      <div className="between">
        {(['from', 'to'] as const).map((key) => {
          const c = key === 'from' ? from : to
          return (
            <label key={key}>
              <span>{key === 'from' ? 'From' : 'To'}</span>
              {editing === key ? (
                <input
                  aria-label={key === 'from' ? 'From station' : 'To station'}
                  placeholder="Station or code"
                  autoFocus
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && results.length) set(results[0])
                  }}
                />
              ) : (
                <button
                  onClick={() => {
                    setEditing(key)
                    setTerm('')
                  }}
                >
                  {c ? name(c) + ' · ' + c : 'Choose station'}
                </button>
              )}
            </label>
          )
        })}
        <button
          className="swap icon"
          disabled={!from || !to}
          title="Swap stations"
          onClick={() => {
            setFrom(to)
            setTo(from)
            a.setPage({ kind: 'between', a: to, b: from })
            setEditing(undefined)
          }}
        >
          <ArrowDownUp size={16} />
        </button>
      </div>
      {editing ? (
        <div className="rows">
          {editing === 'to' && from && !term && (
            <button
              className="wide-link"
              onClick={() => {
                setEditing(undefined)
                a.setPage({ kind: 'between', a: from, wake: true })
              }}
            >
              <Sunrise size={17} /> By breakfast <ChevronRight size={16} />
            </button>
          )}
          {(term ? results : cities.map((c) => c[1])).map((c) => (
            <StationRow code={c} action={set} key={c} />
          ))}
          {term && !results.length && <Hint>No stations match this name.</Hint>}
        </div>
      ) : wake ? (
        <Breakfast from={from} />
      ) : (
        <>
          <Heading title={list.length + ' direct trains'}>
            <button className="text-btn" onClick={() => setSort(!sort)}>
              {sort ? 'By duration' : 'By departure'}
              <ArrowDownUp size={13} />
            </button>
          </Heading>
          {list.length ? (
            <div className="rows">
              {(sort ? [...list].sort((a, b) => a.arrive - a.until - (b.arrive - b.until)) : list)
                .slice(0, limit)
                .map((v) => (
                  <Row
                    key={v.id}
                    train={v.t}
                    day={v.day}
                    art={false}
                    meta={duration((v.arrive - v.until) / MIN)}
                    footer={
                      <span className="crossing">
                        {dayLabel(today(v.until))} · {clock(v.until)} <ArrowRight size={12} />{' '}
                        {clock(v.arrive)}{' '}
                        {today(v.arrive) > today(v.until)
                          ? '+' + (today(v.arrive) - today(v.until)) + 'd'
                          : ''}
                      </span>
                    }
                  />
                ))}
              <More count={list.length - limit} onClick={() => setLimit((l) => l + 15)} />
            </div>
          ) : (
            <Hint title="No direct trains">Try another terminal in the same city.</Hint>
          )}
        </>
      )}
    </>
  )
}

function Breakfast({ from }: { from: string }) {
  const a = useApp()
  const [limit, setLimit] = useState(15)
  const [sort, setSort] = useState(false)
  const day = today(a.now)
  const list = useMemo(() => byBreakfast(from, day), [from, day, a.complete])
  return (
    <>
      <Heading title={list.length + ' places by breakfast'}>
        <button className="text-btn" onClick={() => setSort(!sort)}>
          {sort ? 'By arrival' : 'Major stations'}
          <ArrowDownUp size={13} />
        </button>
      </Heading>
      <p className="note">
        Board on {dayLabel(day)} from 20:00, arrive 05:00–09:00 next day · Direct trains · Scheduled
        times, IST
      </p>
      {list.length ? (
        <div className="rows">
          {(sort ? list : [...list].sort((a, b) => b.calls - a.calls)).slice(0, limit).map((w) => (
            <StationRow
              key={w.code}
              code={w.code}
              detail={`${clock(w.leave)} → ${clock(w.arrive)} · ${w.t.num} ${w.t.name}`}
              meta={duration((w.arrive - w.leave) / MIN)}
              action={() => a.select(w.t, w.day)}
            />
          ))}
          <More count={list.length - limit} onClick={() => setLimit((l) => l + 15)} />
        </div>
      ) : (
        <Hint title="No overnight trains">Try a bigger station nearby.</Hint>
      )}
    </>
  )
}
