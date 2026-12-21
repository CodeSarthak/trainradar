// What Escape (and the Android back button) does next. `back` then closes a
// menu, a pin drop, the 3D ride and the selected page, in that order.
export function escapeAction(s: {
  fullscreen: boolean
  menu: boolean
  placing: boolean
  three: boolean
  fullSheet: boolean
  page: string
}): 'fullscreen' | 'collapse' | 'back' | undefined {
  if (s.fullscreen) return 'fullscreen'
  if (!s.menu && !s.three && s.fullSheet && s.page !== 'search') return 'collapse'
  if (s.menu || s.placing || s.three || s.page !== 'explore') return 'back'
}
