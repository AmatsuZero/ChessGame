import { describe, expect, it } from 'vitest'
import {
  detectBrowserEnv,
  getDragThresholdPx,
  isBoardTapPointerEvent,
  shouldResumeAudioState,
} from '../src/engine/compat'
import { describeSpeechError } from '../src/voice/speech'

describe('browser & mobile compatibility helpers (iOS Safari / WeChat)', () => {
  it('detects iOS WeChat WebView (MicroMessenger)', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x1800302c) NetType/WIFI Language/zh_CN'
    const env = detectBrowserEnv(ua, { coarsePointer: true })
    expect(env.isWeChat).toBe(true)
    expect(env.isIOS).toBe(true)
    expect(env.isAndroid).toBe(false)
    expect(env.isMobile).toBe(true)
    expect(env.isSafari).toBe(false)
  })

  it('detects Android WeChat WebView (MicroMessenger)', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122.0.6261.120 Mobile Safari/537.36 XWEB/1220053 MMWEBSDK/20240404 MicroMessenger/8.0.49'
    const env = detectBrowserEnv(ua, { coarsePointer: true })
    expect(env.isWeChat).toBe(true)
    expect(env.isAndroid).toBe(true)
    expect(env.isIOS).toBe(false)
    expect(env.isMobile).toBe(true)
    expect(env.isSafari).toBe(false)
  })

  it('detects iOS Safari and iPadOS desktop-UA Safari', () => {
    const iosUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    const iosEnv = detectBrowserEnv(iosUa, { coarsePointer: true })
    expect(iosEnv.isIOS).toBe(true)
    expect(iosEnv.isSafari).toBe(true)
    expect(iosEnv.isWeChat).toBe(false)
    expect(iosEnv.isMobile).toBe(true)

    const ipadDesktopUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
    const ipadEnv = detectBrowserEnv(ipadDesktopUa, {
      coarsePointer: true,
      platform: 'MacIntel',
      maxTouchPoints: 5,
    })
    expect(ipadEnv.isIOS).toBe(true)
    expect(ipadEnv.isSafari).toBe(true)
    expect(ipadEnv.isMobile).toBe(true)
  })

  it('detects desktop Chromium and Firefox as non-mobile', () => {
    const chromeUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    const firefoxUa = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'
    expect(detectBrowserEnv(chromeUa, { coarsePointer: false })).toEqual({
      isWeChat: false,
      isIOS: false,
      isAndroid: false,
      isSafari: false,
      isMobile: false,
    })
    expect(detectBrowserEnv(firefoxUa, { coarsePointer: false })).toEqual({
      isWeChat: false,
      isIOS: false,
      isAndroid: false,
      isSafari: false,
      isMobile: false,
    })
  })

  it('resumes both suspended and Apple iOS interrupted audio states', () => {
    expect(shouldResumeAudioState('suspended')).toBe(true)
    expect(shouldResumeAudioState('interrupted')).toBe(true)
    expect(shouldResumeAudioState('running')).toBe(false)
    expect(shouldResumeAudioState('closed')).toBe(false)
  })

  it('never treats pointercancel as a board stone tap', () => {
    expect(isBoardTapPointerEvent('pointerup', true, false, 0, 1)).toBe(true)
    expect(isBoardTapPointerEvent('pointercancel', true, false, 0, 1)).toBe(false)
    expect(isBoardTapPointerEvent('pointerup', true, true, 0, 1)).toBe(false)
    expect(isBoardTapPointerEvent('pointerup', true, false, 0, 2)).toBe(false)
    expect(isBoardTapPointerEvent('pointerup', false, false, 0, 1)).toBe(false)
    expect(isBoardTapPointerEvent('pointerup', true, false, 2, 1)).toBe(false)
  })

  it('uses a more forgiving drag threshold for touch input than mouse', () => {
    expect(getDragThresholdPx('touch')).toBeGreaterThan(getDragThresholdPx('mouse'))
  })

  it('returns WeChat-specific graceful voice fallback message inside MicroMessenger', () => {
    expect(describeSpeechError('unsupported', { isWeChat: true })).toContain('微信内置浏览器')
    expect(describeSpeechError('unsupported', { isWeChat: false })).toContain('当前浏览器不支持原生语音识别')
  })
})
