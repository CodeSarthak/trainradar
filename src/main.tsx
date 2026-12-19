import { createRoot } from 'react-dom/client'
import { Component, type ReactNode } from 'react'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/manrope/index.css'
import './design.css'
import { boot } from './core/startup'
import type { LoadPhase } from './core/transfer'
import { App } from './App'
import { visitMetrics } from './analytics'

function LoadError() {
  return (
    <main className="boarding splash">
      <picture className="boarding-view">
        <source media="(prefers-color-scheme: dark)" srcSet="/art/india-map-night.jpg" />
        <img src="/art/india-map.jpg" alt="" />
      </picture>
      <h1>
        <picture className="boarding-logo">
          <source media="(prefers-color-scheme: dark)" srcSet="/brand/trainradar-dark.svg" />
          <img src="/brand/trainradar-light.svg" alt="TrainRadar" />
        </picture>
      </h1>
      <p role="alert">The map couldn’t finish loading. Check your connection and try again.</p>
      <button className="primary" onClick={() => location.reload()}>
        Try again
      </button>
    </main>
  )
}
class Recovery extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <LoadError /> : this.props.children
  }
}
// Leave the server-rendered loading screen in place until the first
// usable network is available. There is no minimum splash duration.
const container = document.getElementById('root')!
container.dataset.started = ''
const root = createRoot(container)
let phase: LoadPhase | undefined,
  priority: readonly string[] | undefined,
  percent = 0
function showMap() {
  if (phase)
    root.render(
      <Recovery>
        <App phase={phase} priority={priority} percent={percent} />
      </Recovery>,
    )
}
// The Android shell injects this global before the page's scripts run.
const app = (window as { Capacitor?: { isNativePlatform(): boolean } }).Capacitor
const native = !!app?.isNativePlatform()
// Sharing must exist before the first render reads navigator.share.
const ready = native
  ? import('./native').then((m) => m.startNative()).catch(console.error)
  : Promise.resolve()
void ready
  .then(() =>
    boot(
      (next, key) => {
        phase = next
        priority = key
        showMap()
      },
      (value) => {
        percent = value
        showMap()
      },
    ),
  )
  .catch((error) => {
    console.error(error)
    root.render(<LoadError />)
  })
if (!native) visitMetrics()
