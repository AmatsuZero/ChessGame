/**
 * Pure browser-environment & mobile touch/audio compatibility helpers.
 * Targets mainstream desktop browsers plus iOS Safari and WeChat built-in WebView (MicroMessenger).
 */
export interface BrowserEnv {
  isWeChat: boolean
  isIOS: boolean
  isAndroid: boolean
  isSafari: boolean
  isMobile: boolean
}

export function detectBrowserEnv(
  userAgent?: string,
  options?: { coarsePointer?: boolean; platform?: string; maxTouchPoints?: number },
): BrowserEnv {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : '')
  const platform =
    options?.platform ?? (typeof navigator !== 'undefined' && typeof navigator.platform === 'string' ? navigator.platform : '')
  const maxTouchPoints =
    options?.maxTouchPoints ??
    (typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0)
  const coarsePointer =
    options?.coarsePointer ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false)

  const isWeChat = /MicroMessenger/i.test(ua)
  const isIPadDesktopUA = platform === 'MacIntel' && maxTouchPoints > 1
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || isIPadDesktopUA
  const isAndroid = /Android/i.test(ua)
  const isSafari =
    /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|OPR|Android|MicroMessenger/i.test(ua)
  const isMobile = isIOS || isAndroid || isWeChat || coarsePointer

  return { isWeChat, isIOS, isAndroid, isSafari, isMobile }
}

/**
 * Apple iOS Safari & WeChat WKWebView introduce a non-standard 'interrupted' AudioContextState
 * after phone calls, Siri, Control Center, or backgrounding WeChat. Both 'suspended' and
 * 'interrupted' must call resume() to restore sound.
 */
export function shouldResumeAudioState(state: string): boolean {
  return state === 'suspended' || state === 'interrupted'
}

/**
 * Only treat clean 'pointerup' (never 'pointercancel') as a board tap so iOS Safari / WeChat
 * edge swipe-back or notification-center gestures cannot accidentally drop a stone.
 */
export function isBoardTapPointerEvent(
  eventType: string,
  wasPrimary: boolean,
  dragged: boolean,
  button: number,
  activePointerCount: number,
): boolean {
  return eventType === 'pointerup' && wasPrimary && !dragged && button === 0 && activePointerCount === 1
}

/** Touch taps naturally drift a few pixels further than mouse clicks before becoming an orbit drag. */
export function getDragThresholdPx(pointerType: string): number {
  return pointerType === 'touch' ? 12 : 7
}
