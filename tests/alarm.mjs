import assert from 'node:assert/strict'
import { numbered } from '../src/core/catalog.ts'
import { dayString, MIN, start, today } from '../src/core/time.ts'

const day = today(Date.parse('2026-12-17'))
const evening = Date.parse('2026-12-17T22:15:00+05:30')

// A dated report in which every departure so far had the given delay.
function lateReport(train, delay, now) {
  const epoch = (m) => (start(day) + m * MIN) / 1000
  const last = train.stops.findLastIndex(([, , d]) => start(day) + (d + delay) * MIN <= now)
  return {
    train_number: train.num,
    start_date: dayString(day),
    lastUpdateIsoDate: new Date(now).toISOString(),
    days_schedule: train.stops.map(([station_code, a, d], i) => ({
      station_code,
      sch_arrival_tm: epoch(a),
      sch_departure_tm: epoch(d),
      curStn: i === last,
      ...(i <= last
        ? { actual_arrival_tm: epoch(a + delay), actual_departure_tm: epoch(d + delay) }
        : {}),
    })),
  }
}

export async function alarmChecks({ page, open, click, loc, visible, snap, phone }) {
  const train = numbered.get('22691')
  const at = (ts) => page.clock.setFixedTime(new Date(ts))
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('tr24:alarm')))
  const checks = () => page.evaluate(() => window.statusChecks)
  const ringing = () =>
    page.waitForFunction(
      () => window.track && !window.track.paused && window.track.currentTime > 20,
    )
  const choose = async () => {
    await click('[aria-label="Wake me before my stop"]')
    const select = loc('.dialog.alarm select')
    await select.selectOption(await select.locator('option:has-text("(SC)")').getAttribute('value'))
    await visible('.alarm-times:has-text("2 stops before Secunderabad (SC)")')
  }
  // Headless browsers differ on sound after a reload, so test both answers.
  await page.addInitScript(() => {
    window.statusChecks = 0
    const { fetch } = window
    window.fetch = (query, ...options) => {
      if (String(query?.url ?? query).endsWith('/train/live/status')) window.statusChecks++
      return fetch(query, ...options)
    }
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      window.track = this
      return sessionStorage.getItem('blockSound')
        ? Promise.reject(new DOMException('Blocked', 'NotAllowedError'))
        : play.call(this)
    }
  })

  await at(evening)
  await open('?train=22691')
  await visible('.report:has-text("No fresh report")')
  await snap('alarm-train')
  await choose()
  await snap('alarm-form')
  await click('.alarm button:has-text("Test sound")')
  await ringing()
  // The alarm cannot claim to be on if the browser refuses the sound.
  await page.evaluate(() => sessionStorage.setItem('blockSound', 'yes'))
  await click('.alarm button:has-text("Turn on")')
  await visible('.alarm [role="alert"]:has-text("blocked the sound")')
  assert.equal(await stored(), null)
  await page.evaluate(() => sessionStorage.removeItem('blockSound'))
  await loc('.alarm button:has-text("Turn on")').press('Enter')
  await visible('.alarm strong:has-text("Alarm on")')
  await snap('alarm-on')
  const plan = await stored()
  assert.deepEqual([plan.num, plan.day, plan.code, plan.before], ['22691', day, 'SC', 2])
  assert.equal(page.url().split('?')[1], 'train=22691')
  const before = await checks()

  // A map replay past the stop must not set it off.
  await click('[aria-label="Close menu"]')
  await visible('.alarm-bar.on')
  await snap('alarm-bar')
  await click('[aria-label="Map time"]')
  await click('[aria-label="Next day"]')
  await click('[aria-label="Close menu"]')
  await page.waitForTimeout(1300)
  await visible('.alarm-bar.on')
  await at(plan.at - 3 * MIN)
  await page.waitForTimeout(1300)
  assert.equal(await checks(), before, 'No report checks before the alarm is near')

  // One check, just before ringing, moves it back for a late train.
  const now = plan.at - 2 * MIN
  await page.evaluate(
    (data) => {
      window.syntheticTrain = data
    },
    lateReport(train, 90, now),
  )
  await at(now)
  await page.waitForFunction(
    (time) => JSON.parse(localStorage.getItem('tr24:alarm')).at > time,
    plan.at + 60 * MIN,
  )
  const moved = await stored()
  assert.equal(await checks(), before + 1)
  await at(plan.at + MIN)
  await page.waitForTimeout(1300)
  await visible('.alarm-bar.on')
  assert.equal(await checks(), before + 1)

  // Reload without permission for sound, then carry on from a tap.
  await page.evaluate(() => sessionStorage.setItem('blockSound', 'yes'))
  await open('?train=22691')
  await visible('.alarm-bar.paused[role="alert"]')
  assert.deepEqual(await stored(), moved)
  await page.evaluate(() => sessionStorage.removeItem('blockSound'))
  await click('.alarm-bar button')
  await snap('alarm-paused')
  await click('button:has-text("Resume alarm")')
  await visible('.alarm strong:has-text("Alarm on")')
  await click('[aria-label="Close menu"]')

  // With no reply from the provider it still rings on time.
  await at(moved.at - MIN)
  await page.waitForTimeout(1300)
  await at(moved.at + 1000)
  await visible('.alarm-ringing')
  await ringing()
  assert.equal(await page.locator('.alarm-ringing:has-text("late")').count(), 0)
  await snap('alarm-ringing')
  await page.keyboard.press('Escape')
  await visible('.alarm-bar.ringing')
  await ringing()
  await click('.alarm-bar button')
  await click('button:has-text("Stop alarm")')
  await loc('.alarm-bar').waitFor({ state: 'hidden' })
  assert.equal(await stored(), null)
  assert(await page.evaluate(() => window.track.paused))

  // A page which slept through the time says so, then gives up hours later.
  for (const [late, text] of [
    [14, '.alarm-ringing:has-text("This alarm is 14m late")'],
    [9 * 60, '.alarm .notice:has-text("may not have rung")'],
  ]) {
    await at(evening)
    await open('?train=22691')
    await choose()
    await click('.alarm button:has-text("Turn on")')
    await visible('.alarm strong:has-text("Alarm on")')
    await at((await stored()).at + late * MIN)
    await visible(text)
    await snap('alarm-late-' + late)
    await click('.alarm .primary')
    await loc('.alarm-bar').waitFor({ state: 'hidden' })
  }

  await at(evening)
  await open('?train=22691')
  await choose()
  await click('.alarm button:has-text("Turn on")')
  if (!phone) {
    // Cancelling in another tab also stops this one.
    const peer = await page.context().newPage()
    await peer.clock.setFixedTime(new Date(evening))
    await peer.goto(page.url())
    await peer.locator('.alarm-bar button').click()
    await peer.locator('button:has-text("Cancel alarm")').click()
    await loc('.alarm-bar').waitFor({ state: 'hidden' })
    await peer.close()
    await page.bringToFront()
  } else await click('button:has-text("Cancel alarm")')
  await loc('.alarm-bar').waitFor({ state: 'hidden' })
  assert.equal(await stored(), null)
}
