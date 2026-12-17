// A phone can freeze a silent page within a minute of locking, and iPhone
// Safari may refuse to start a sound while locked. Play one track from the tap
// which sets the alarm: a hum too faint to hear, then the bell. Ringing only
// moves along the track. If the page stalls, the track reaches the bell alone.
// It is made here so that it needs no download when the train has no signal.
const RATE = 8000
export const BELL = 20,
  LENGTH = 40

export function alarmTrack() {
  const samples = RATE * LENGTH
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const label = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  label(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  label(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  label(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) {
    const s = i / RATE
    const tone = (hz: number) => Math.sin(2 * Math.PI * hz * s)
    // Chrome treats anything below -72 dB as silence. The hum sits near -54 dB.
    const bell = s % 0.5 < 0.32 ? (s % 1 < 0.5 ? tone(880) : tone(1175)) : 0
    const level = s < BELL ? 0.002 * tone(60) : Math.max(-0.9, Math.min(0.9, 1.6 * bell))
    view.setInt16(44 + i * 2, level * 32767, true)
  }
  return view.buffer
}

let audio: HTMLAudioElement | undefined
let testUntil = 0

export async function startSound() {
  if (!audio) {
    audio = new Audio(URL.createObjectURL(new Blob([alarmTrack()], { type: 'audio/wav' })))
    audio.loop = true
  }
  await audio.play()
}
export function stopSound() {
  if (!audio) return
  audio.pause()
  URL.revokeObjectURL(audio.src)
  audio = undefined
}
export async function testSound(seconds: number) {
  await startSound()
  testUntil = performance.now() + seconds * 1000
  keepSound(false)
}
// Returns false if a call, another app or the browser has stopped the track.
export function keepSound(ringing: boolean) {
  if (!audio) return false
  const bell = ringing || performance.now() < testUntil
  if (ringing && audio.paused) void audio.play().catch(() => {})
  if (bell && audio.currentTime < BELL) audio.currentTime = BELL
  if (!bell && audio.currentTime > BELL / 2) audio.currentTime = 0
  return !audio.paused
}
