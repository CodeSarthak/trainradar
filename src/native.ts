// Native apps only. main.tsx loads this when Capacitor runs natively, so
// the website never downloads it. It adds what the WebView is missing.
import type { ShareOptions } from '@capacitor/share'

type Plugins = {
  write(path: string, data: string): Promise<{ uri: string }>
  share(options: ShareOptions): Promise<unknown>
}

export function fileName(name: string): string {
  return (
    name
      .replace(/[^\w.-]+/g, '-')
      .replace(/^[.-]+/, '')
      .slice(-100) || 'TrainRadar'
  )
}

async function base64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export function webShare({ write, share }: Plugins) {
  return {
    canShare: (data?: ShareData): boolean =>
      !!(data?.files?.length || data?.url || data?.text || data?.title),
    async share({ title, text, url, files }: ShareData = {}): Promise<void> {
      const uris: string[] = []
      for (const [i, file] of (files ?? []).entries())
        uris.push((await write(`share/${i}/${fileName(file.name)}`, await base64(file))).uri)
      try {
        await share({ title, text, url, files: uris.length ? uris : undefined })
      } catch (e) {
        if (e instanceof Error && /cancel/i.test(e.message))
          throw new DOMException(e.message, 'AbortError')
        throw e
      }
    },
  }
}

type Savers = {
  save(options: { name: string; data: string }): Promise<unknown>
  share(data: ShareData): Promise<void>
  notice(message: string): void
}

// Android 9 and older cannot save without a storage permission, and other
// platforms have no SaveImage plugin. The share sheet covers both.
export async function saveFile(file: File, { save, share, notice }: Savers): Promise<void> {
  if (file.type === 'image/png') {
    try {
      await save({ name: fileName(file.name), data: await base64(file) })
      notice('Image saved to Pictures/TrainRadar')
      return
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code !== 'UNAVAILABLE' && code !== 'UNIMPLEMENTED') throw e
    }
  }
  await share({ files: [file] })
}

// WebView ignores <a download href="blob:…">, so save the file ourselves.
export function saveBlobLink(
  event: Pick<Event, 'target' | 'preventDefault'>,
  save: (file: File) => Promise<void>,
  failed: (error: unknown) => void,
): Promise<void> | undefined {
  const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[download]')
  if (!link?.href.startsWith('blob:')) return
  event.preventDefault()
  const { href, download } = link
  return fetch(href)
    .then((response) => response.blob())
    .then((blob) => save(new File([blob], download, { type: blob.type })))
    .catch((error) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) failed(error)
    })
}

// iOS drops a new window for an app page: nothing can open capacitor://.
// Photo pages have their own way back to the map, so they load in place.
// Text files do not, so they open from the website in the browser.
export function openAppLink(
  event: Pick<Event, 'target' | 'preventDefault'>,
  app: string,
  load: (url: string) => void,
  open: (url: string) => void,
): void {
  const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[target=_blank]')
  if (!link?.href.startsWith(`${app}/`)) return
  event.preventDefault()
  const path = link.href.slice(app.length)
  if (path.startsWith('/photos/')) load(link.href)
  else open(`https://trainradar.co.in${path}`)
}

// A popover sits above a modal dialog, and inside it stays readable aloud.
function notice(message: string): void {
  const note = document.createElement('div')
  note.className = 'surface'
  note.popover = 'manual'
  note.setAttribute('role', 'status')
  note.style.cssText =
    'position:fixed;inset:auto 16px calc(env(safe-area-inset-bottom) + 24px);margin:0 auto;' +
    'width:max-content;max-width:calc(100vw - 32px);padding:11px 16px;border:0;pointer-events:none'
  ;(document.querySelector('dialog[open]') ?? document.body).append(note)
  note.showPopover()
  window.setTimeout(() => (note.textContent = message), 50)
  window.setTimeout(() => note.remove(), 3400)
}

// The controller cancels this Escape when it had something to close.
export function pressBack(target: EventTarget, minimize: () => void): void {
  const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
  if (target.dispatchEvent(escape)) minimize()
}

export async function startNative(): Promise<void> {
  const [{ Capacitor, registerPlugin }, { App }, { Share }, { Filesystem, Directory }] =
    await Promise.all([
      import('@capacitor/core'),
      import('@capacitor/app'),
      import('@capacitor/share'),
      import('@capacitor/filesystem'),
    ])
  const web = webShare({
    write: (path, data) =>
      Filesystem.writeFile({ path, data, directory: Directory.Cache, recursive: true }),
    share: (options) => Share.share(options),
  })
  const images = registerPlugin<Pick<Savers, 'save'>>('SaveImage')
  const save = (file: File) =>
    saveFile(file, { save: (options) => images.save(options), share: web.share, notice })
  Object.defineProperties(navigator, {
    share: { configurable: true, value: web.share },
    canShare: { configurable: true, value: web.canShare },
  })
  document.addEventListener('click', (event) => {
    void saveBlobLink(event, save, (error) => {
      console.error(error)
      notice('Couldn’t save the image. Please try again.')
    })
  })
  if (Capacitor.getPlatform() === 'ios')
    document.addEventListener('click', (event) => {
      openAppLink(
        event,
        `${location.protocol}//${location.host}`,
        (url) => location.assign(url),
        (url) => window.open(url, '_blank'),
      )
    })
  if (Capacitor.getPlatform() === 'android')
    await App.addListener('backButton', () => pressBack(window, () => void App.minimizeApp()))
}
