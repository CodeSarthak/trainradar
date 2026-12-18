import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './data.mjs'
import { makeTrain, name, numbered, stationTrains } from '../src/core/catalog.ts'
import { today } from '../src/core/time.ts'
import { enabled } from '../src/core/motion.ts'
import { wakeUp, wakeParams, parseWake } from '../src/core/breakfast.ts'
load()
const friday = today(Date.parse('2026-12-18T12:00:00+05:30'))
const monday = today(Date.parse('2026-12-14T12:00:00+05:30'))
const overnight = { origin: 'SBC', day: friday, board: [20 * 60, 24 * 60], arrive: [1740, 1980] }
const sbc = wakeUp(overnight)
const at = (results, code) => results.find((r) => r.code === code)

test('KSR Bengaluru on Friday night reaches 91 stops on 15 trains by 09:00 Saturday', () => {
  assert.equal(sbc.length, 91)
  assert.equal(new Set(sbc.map((r) => r.t.num)).size, 15)
  for (const [code, num, minute] of [
    ['MAS', '16022', 1440 + 6 * 60 + 45],
    ['HPT', '16592', 1440 + 7 * 60],
    ['MAQ', '16511', 1440 + 7 * 60 + 10],
    ['MDU', '16236', 1440 + 7 * 60 + 25],
  ]) {
    const r = at(sbc, code)
    assert.equal(r?.t.num, num, code)
    assert.equal(r.arrive, minute, code)
  }
})

test('both windows are half-open', () => {
  const rajdhani = sbc.filter((r) => r.t.num === '22691')
  assert(rajdhani.length > 0)
  assert(rajdhani.every((r) => r.depart === 20 * 60))
  assert(!sbc.some((r) => r.arrive === 1980))
  const later = wakeUp({ ...overnight, arrive: [1740, 1981] })
  assert.equal(at(later, 'CNGR')?.arrive, 1980)
  assert(!wakeUp({ ...overnight, board: [20 * 60 + 1, 24 * 60] }).some((r) => r.t.num === '22691'))
})

test('a train that left its origin the day before boards on its Thursday run', () => {
  const runs = sbc.filter((r) => r.t.num === '11013')
  assert(runs.length > 0)
  assert(runs.every((r) => r.runDay === friday - 1))
})

test('a run arriving at 06:00 two days later is outside the window', () => {
  const synthetic = makeTrain([
    '99999',
    'TEST EXPRESS',
    'MEX',
    127,
    [
      ['SBC', 21 * 60, 21 * 60],
      ['MAS', 2 * 1440 + 6 * 60, 2 * 1440 + 6 * 60],
    ],
    [],
  ])
  const list = stationTrains.get('SBC')
  list.push(synthetic)
  try {
    const results = wakeUp(overnight)
    assert(!results.some((r) => r.t === synthetic))
    assert(
      wakeUp({ ...overnight, arrive: [2880 + 5 * 60, 2880 + 9 * 60] }).some(
        (r) => r.t === synthetic,
      ),
    )
  } finally {
    list.splice(list.indexOf(synthetic), 1)
  }
})

test('every arrival is a later scheduled call on the run that was boarded', () => {
  for (const r of sbc) {
    const label = r.t.num + ' ' + r.code
    const shift = (r.runDay - friday) * 1440
    // The boarding call is found from the departure alone, then the arrival
    // is recomputed from a later call on the same run.
    const i = r.t.stops.findIndex(([code, , dep]) => code === 'SBC' && dep + shift === r.depart)
    assert(i >= 0, label)
    assert(enabled(r.t, r.runDay), label)
    const calls = r.t.stops
      .slice(i + 1)
      .filter(([code]) => code === r.code)
      .map(([, arr]) => arr + shift)
    assert(calls.includes(r.arrive), label)
    assert(r.arrive > r.depart, label)
  }
})

test('New Delhi on Monday leaves out suburban, special and parcel services', () => {
  const window = { origin: 'NDLS', day: monday, board: [0, 1440], arrive: [0, 2880] }
  const results = wakeUp(window)
  assert(results.length > 0)
  assert(results.every((r) => ![5, 6, 7].includes(r.t.group) && r.t.motionClass !== 'EMU'))
  for (const num of ['64409', '64415', '04164']) assert(!results.some((r) => r.t.num === num), num)
  // 64409 and 64415 terminate at NDLS, so they prove nothing about the rule.
  // These excluded trains would qualify on timing and weekday alone, so only
  // the service-type rule can be keeping them out.
  const wouldQualify = stationTrains.get('NDLS').filter((t) => {
    if (![5, 6, 7].includes(t.group) && t.motionClass !== 'EMU') return false
    return t.stops.some(([code, , dep], i) => {
      if (code !== 'NDLS') return false
      const runDay = monday - Math.floor(dep / 1440)
      const shift = (runDay - monday) * 1440
      return (
        enabled(t, runDay) &&
        dep + shift < 1440 &&
        t.stops.slice(i + 1).some(([other, arr]) => other !== 'NDLS' && arr + shift < 2880)
      )
    })
  })
  assert(wouldQualify.some((t) => t.num === '04164'))
  assert(wouldQualify.some((t) => t.group === 5 || t.motionClass === 'EMU'))
  for (const t of wouldQualify) assert(!results.some((r) => r.t === t), t.num)
})

test('one row per destination, never the origin, sorted by arrival then name', () => {
  for (const [origin, results] of [
    ['SBC', sbc],
    ['NDLS', wakeUp({ origin: 'NDLS', day: monday, board: [0, 1440], arrive: [0, 2880] })],
  ]) {
    const codes = results.map((r) => r.code)
    assert.equal(new Set(codes).size, codes.length)
    assert(!codes.includes(origin))
    for (let i = 1; i < results.length; i++) {
      const a = results[i - 1],
        b = results[i]
      assert(a.arrive < b.arrive || (a.arrive === b.arrive && name(a.code) <= name(b.code)))
    }
    assert(results.every((r) => r.others >= 0))
  }
})

test('moving the arrive-by time later never loses a destination', () => {
  let previous = new Set()
  for (let end = 6 * 60; end <= 12 * 60; end += 15) {
    const codes = new Set(wakeUp({ ...overnight, arrive: [1740, 1440 + end] }).map((r) => r.code))
    for (const code of previous) assert(codes.has(code), end + ' ' + code)
    previous = codes
  }
  assert(previous.size > sbc.length)
})

test('a board window can run past midnight onto the next morning', () => {
  // 00:00 to 02:00 on Saturday, counted from Friday's midnight.
  const small = wakeUp({ ...overnight, board: [1440, 1560], arrive: [1440, 1440 + 12 * 60] })
  assert(small.length > 0)
  for (const r of small) {
    assert(r.depart >= 1440 && r.depart < 1560, r.t.num)
    const shift = (r.runDay - friday) * 1440
    assert(r.t.stops.some(([code, , dep]) => code === 'SBC' && dep + shift === r.depart))
    assert(enabled(r.t, r.runDay), r.t.num)
  }
  // The same trains, seen from Saturday as a 00:00 to 02:00 window.
  const saturday = wakeUp({
    origin: 'SBC',
    day: friday + 1,
    board: [0, 120],
    arrive: [0, 12 * 60],
  })
  assert.deepEqual(
    small.map((r) => [r.code, r.t.num, r.runDay, r.arrive - 1440]),
    saturday.map((r) => [r.code, r.t.num, r.runDay, r.arrive]),
  )
  // Inside one day the second pass never matches, so the answer is unchanged.
  assert.equal(wakeUp({ ...overnight }).length, 91)
})

test('shared links round-trip and hostile input falls back to defaults', () => {
  for (const query of [
    'wake=SBC&date=2026-12-18',
    'wake=SBC&date=2026-12-18&board=21-24',
    'wake=NDLS&date=2026-12-14&board=18-23&by=0730',
    'wake=MAS&date=2027-01-01&by=1145',
    'wake=SBC&date=2026-12-18&board=22-2&by=1000',
  ]) {
    const state = parseWake(new URLSearchParams(query), friday)
    assert.equal(wakeParams(state).toString(), query)
    assert.deepEqual(parseWake(wakeParams(state), friday), state)
  }
  assert.deepEqual(
    parseWake(new URLSearchParams('wake=sbc&date=2026-12-18&board=20-24&by=0900'), monday),
    overnight,
  )
  for (const bad of [
    '',
    'wake=',
    'wake=NOPE',
    'wake=constructor',
    'wake=__proto__',
    'date=2026-12-18',
  ])
    assert.equal(parseWake(new URLSearchParams(bad), friday), null, bad)
  assert.deepEqual(
    parseWake(new URLSearchParams('wake=SBC&date=2026-02-30&board=20-20&by=0975'), friday),
    overnight,
  )
  assert.deepEqual(
    parseWake(new URLSearchParams('wake=SBC&date=18-12-2026&board=x&by=<script>'), friday),
    overnight,
  )
  const clamped = parseWake(
    new URLSearchParams('wake=SBC&date=2026-12-18&board=0-99&by=0100'),
    friday,
  )
  assert.deepEqual(clamped.board, [0, 1440])
  assert.deepEqual(clamped.arrive, [1740, 1440 + 6 * 60])
  assert.deepEqual(
    parseWake(new URLSearchParams('wake=SBC&date=2026-12-18&by=2500'), friday).arrive,
    [1740, 2880],
  )
  assert.deepEqual(
    parseWake(new URLSearchParams('wake=SBC&date=2026-12-18&board=23-20'), friday).board,
    [23 * 60, 28 * 60],
  )
})

test('a link carries only windows that read back the same', () => {
  for (const [query, expected] of [
    [{ ...overnight, board: [20 * 60 + 30, 24 * 60] }, 'wake=SBC&date=2026-12-18'],
    [{ ...overnight, board: [21 * 60, 23 * 60 + 10] }, 'wake=SBC&date=2026-12-18&board=21-24'],
    [{ ...overnight, board: [22 * 60, 30 * 60] }, 'wake=SBC&date=2026-12-18&board=22-4'],
    [{ ...overnight, board: [NaN, 1440] }, 'wake=SBC&date=2026-12-18'],
    [{ ...overnight, arrive: [1500, 1440 + 7 * 60 + 29.6] }, 'wake=SBC&date=2026-12-18&by=0730'],
    [{ ...overnight, arrive: [1740, 1000] }, 'wake=SBC&date=2026-12-18&by=0600'],
    [{ ...overnight, arrive: [1740, 4000] }, 'wake=SBC&date=2026-12-18&by=2400'],
  ]) {
    const params = wakeParams(query)
    assert.equal(params.toString(), expected)
    assert.equal(wakeParams(parseWake(params, monday)).toString(), expected)
  }
})
