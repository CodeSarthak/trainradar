import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  fileName,
  webShare,
  saveFile,
  saveBlobLink,
  pressBack,
  openAppLink,
} from '../src/native.ts'
import { escapeAction } from '../src/ui/escape.ts'

function fake(fail) {
  const written = [],
    shared = []
  const web = webShare({
    async write(path, data) {
      written.push([path, data])
      return { uri: 'file:///cache/' + path }
    },
    async share(options) {
      if (fail) throw Error(fail)
      shared.push(options)
    },
  })
  return { web, written, shared }
}

test('file names cannot leave the cache folder', () => {
  assert.equal(fileName('../../etc/pass wd.png'), 'etc-pass-wd.png')
  assert.equal(fileName('TrainRadar-22691.png'), 'TrainRadar-22691.png')
  assert.equal(fileName('..'), 'TrainRadar')
  assert.equal(fileName('a'.repeat(200) + '.png').length, 100)
})

test('sharing maps links and writes files to the cache', async () => {
  const { web, written, shared } = fake()
  await web.share({ title: 't', text: 'x', url: 'https://trainradar.co.in/' })
  assert.deepEqual(shared[0], {
    title: 't',
    text: 'x',
    url: 'https://trainradar.co.in/',
    files: undefined,
  })
  // The Android plugin needs all three on one call to send image, text and link.
  const all = fake()
  await all.web.share({
    title: 't',
    text: 'x',
    url: 'https://trainradar.co.in/',
    files: [new File(['x'], 'a.png')],
  })
  assert.deepEqual(all.shared[0], {
    title: 't',
    text: 'x',
    url: 'https://trainradar.co.in/',
    files: ['file:///cache/share/0/a.png'],
  })
  const bytes = new Uint8Array(100000).map((_, i) => i)
  await web.share({ files: [new File([bytes], 'my card.png')] })
  assert.equal(written[0][0], 'share/0/my-card.png')
  assert.deepEqual(Buffer.from(written[0][1], 'base64'), Buffer.from(bytes))
  assert.deepEqual(shared[1].files, ['file:///cache/share/0/my-card.png'])
  assert.equal(web.canShare({ files: [new File([], 'a')] }), true)
  assert.equal(web.canShare({}), false)
})

test('a cancelled share is an AbortError and other failures are not', async () => {
  await assert.rejects(fake('Share canceled').web.share({ title: 't' }), { name: 'AbortError' })
  await assert.rejects(fake('No activity').web.share({ title: 't' }), { name: 'Error' })
})

test('only blob downloads are intercepted', async () => {
  const click = (href) => {
    const event = {
      prevented: false,
      preventDefault: () => (event.prevented = true),
      target: { closest: () => ({ href, download: 'card.png' }) },
    }
    return event
  }
  const shared = []
  const share = async (file) => void shared.push(file.name)
  const web = click('https://trainradar.co.in/photos/a.jpg')
  assert.equal(saveBlobLink(web, share, assert.fail), undefined)
  assert.equal(web.prevented, false)
  const url = URL.createObjectURL(new Blob(['x']))
  const blob = click(url)
  await saveBlobLink(blob, share, assert.fail)
  URL.revokeObjectURL(url)
  assert.equal(blob.prevented, true)
  assert.deepEqual(shared, ['card.png'])
})

test('images save to Pictures, with the share sheet only where that is impossible', async () => {
  const run = async (code, type = 'image/png') => {
    const log = []
    await saveFile(new File(['x'], 'my card.png', { type }), {
      async save(options) {
        if (code) throw Object.assign(Error(code), { code })
        log.push(options)
      },
      share: async (data) => void log.push('share ' + data.files[0].name),
      notice: (message) => log.push(message),
    })
    return log
  }
  assert.deepEqual(await run(), [
    { name: 'my-card.png', data: 'eA==' },
    'Image saved to Pictures/TrainRadar',
  ])
  assert.deepEqual(await run('UNAVAILABLE'), ['share my card.png'])
  assert.deepEqual(await run('UNIMPLEMENTED'), ['share my card.png'])
  assert.deepEqual(await run(undefined, 'text/calendar'), ['share my card.png'])
  await assert.rejects(run('IO'), { message: 'IO' })
})

test('back closes in order and minimizes only when nothing is open', () => {
  const state = {
    fullscreen: true,
    menu: true,
    placing: false,
    three: true,
    fullSheet: true,
    page: 'train',
  }
  const next = (change) => escapeAction(Object.assign(state, change))
  assert.equal(next(), 'fullscreen')
  assert.equal(next({ fullscreen: false }), 'back') // menu
  assert.equal(next({ menu: false }), 'back') // 3D ride
  assert.equal(next({ three: false }), 'collapse')
  assert.equal(next({ fullSheet: false }), 'back') // selected train
  assert.equal(next({ page: 'explore', placing: true }), 'back')
  assert.equal(next({ placing: false }), undefined)

  const target = new EventTarget()
  let open = 1,
    minimized = 0
  target.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open-- > 0) e.preventDefault()
  })
  pressBack(target, () => minimized++)
  assert.equal(minimized, 0)
  pressBack(target, () => minimized++)
  assert.equal(minimized, 1)
})

test('iOS opens new-window app links where they have a way back', () => {
  const app = 'capacitor://trainradar.co.in'
  const click = (href) => {
    const calls = []
    openAppLink(
      {
        target: { closest: () => ({ href }) },
        preventDefault: () => calls.push('prevented'),
      },
      app,
      (url) => calls.push(['load', url]),
      (url) => calls.push(['open', url]),
    )
    return calls
  }
  assert.deepEqual(click(`${app}/photos/credits.html#a`), [
    'prevented',
    ['load', `${app}/photos/credits.html#a`],
  ])
  assert.deepEqual(click(`${app}/terrain-credits.txt`), [
    'prevented',
    ['open', 'https://trainradar.co.in/terrain-credits.txt'],
  ])
  assert.deepEqual(click('https://www.openstreetmap.org/'), [])
})

test('wide layouts clear the iPad status bar', async () => {
  for (const [file, selector] of [
    ['design', '.data-stage.surface {'],
    ['ui/controls', '\n.map-top {'],
    ['ui/explorer', '.surface.panel {'],
    ['ui/ride', '.ride .immersive {\n  position'],
  ]) {
    const css = await readFile(new URL(`../src/${file}.css`, import.meta.url), 'utf8')
    const rule = css.slice(css.indexOf(selector)).split('}')[0]
    assert.match(rule, /top: calc\(var\(--gap\) \+ var\(--safe-top\)\)/, file)
  }
})

test('short landscape dialogs stay clear of the screen edges', async () => {
  for (const [file, rule] of [
    [
      '../public/gallery.css',
      /padding: 0 env\(safe-area-inset-right\) 0 env\(safe-area-inset-left\)/,
    ],
    ['../public/gallery.css', /top: calc\(12px \+ env\(safe-area-inset-top\)\)/],
    ['../src/ui/mystery.css', /\(100dvh - 160px\) \* 16 \/ 9/],
  ]) {
    const css = await readFile(new URL(file, import.meta.url), 'utf8')
    assert.match(css.slice(css.indexOf('@media (max-height: 510px)')), rule, file)
  }
})
