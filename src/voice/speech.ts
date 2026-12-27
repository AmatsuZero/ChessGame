import { detectBrowserEnv, type BrowserEnv } from '../engine/compat'

export type SpeechStatus = 'unavailable' | 'idle' | 'listening' | 'error'

export type SpeechErrorReason =
  | 'unsupported'
  | 'permission_denied'
  | 'network_blocked'
  | 'no_speech'
  | 'aborted'
  | 'unknown'

export interface SpeechCallbacks {
  onStatus(status: SpeechStatus, message: string, reason?: SpeechErrorReason): void
  onInterim(text: string): void
  onResult(text: string, confidence: number, alternatives: string[]): void
  onListeningChange(listening: boolean): void
}

interface SpeechRecognitionAltLike {
  transcript: string
  confidence: number
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAltLike
}

interface SpeechRecognitionEventLike {
  resultIndex: number
  results: {
    length: number
    [index: number]: SpeechRecognitionResultLike
  }
}

interface SpeechRecognitionErrorEventLike {
  error: string
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onend: (() => void) | null
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null
  start(): void
  stop(): void
  abort(): void
}

type SpeechCtor = new () => SpeechRecognitionLike

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null
  // WeChat built-in WebView (iOS WKWebView & Android XWEB) does not provide working Web Speech API
  if (detectBrowserEnv().isWeChat) return null
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor
    webkitSpeechRecognition?: SpeechCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function describeSpeechError(reason: SpeechErrorReason, env?: Pick<BrowserEnv, 'isWeChat'>): string {
  const isWeChat = env?.isWeChat ?? detectBrowserEnv().isWeChat
  switch (reason) {
    case 'unsupported':
      return isWeChat
        ? '微信内置浏览器暂不支持原生语音识别，可直接点按下方招式口令或输入文字测试'
        : '当前浏览器不支持原生语音识别，可直接点按下方招式口令或输入文字测试'
    case 'permission_denied':
      return '未获得麦克风权限，可直接点按下方招式口令或输入文字测试'
    case 'network_blocked':
      return '当前浏览器语音服务受限（如 Chrome 无外网），已切为本地口令模式；Safari 或外部 APP 不受影响'
    case 'no_speech':
      return '未检测到人声，请靠近麦克风重试，或直接点按下方招式口令'
    case 'aborted':
      return '已停止收音'
    default:
      return '语音识别暂不可用，可直接点按下方招式口令或输入文字测试'
  }
}

/**
 * Optional zero-dependency wrapper over the browser's built-in Web Speech API.
 * Gracefully degrades with zero console errors when unsupported, denied, or network-blocked.
 */
export class BrowserSpeechRecognizer {
  readonly supported: boolean
  status: SpeechStatus
  private rec: SpeechRecognitionLike | null = null
  private listening = false
  private stopTimer = 0
  private lastStartAt = 0
  private hadResult = false
  private hadError = false

  constructor(private readonly cb: SpeechCallbacks) {
    const Ctor = getSpeechCtor()
    this.supported = Ctor !== null
    this.status = this.supported ? 'idle' : 'unavailable'
  }

  get isListening(): boolean {
    return this.listening
  }

  start(): boolean {
    const Ctor = getSpeechCtor()
    if (!Ctor) {
      this.status = 'unavailable'
      this.cb.onStatus('unavailable', describeSpeechError('unsupported'), 'unsupported')
      return false
    }
    const now = performance.now()
    if (this.listening || now - this.lastStartAt < 280) return this.listening
    this.lastStartAt = now

    try {
      const rec = new Ctor()
      rec.lang = 'zh-CN'
      rec.continuous = false
      rec.interimResults = true
      rec.maxAlternatives = 3

      this.hadResult = false
      this.hadError = false

      rec.onstart = () => {
        this.listening = true
        this.status = 'listening'
        this.cb.onListeningChange(true)
        this.cb.onStatus('listening', '正在聆听，请直接喊出招式名（如“飞沙走石”）…')
      }

      rec.onresult = ev => {
        const finals: Array<{ transcript: string; confidence: number }> = []
        let interim = ''
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const res = ev.results[i]
          if (!res || res.length === 0) continue
          if (res.isFinal) {
            for (let j = 0; j < res.length; j += 1) {
              const alt = res[j]
              if (alt?.transcript?.trim()) {
                finals.push({ transcript: alt.transcript.trim(), confidence: alt.confidence ?? 0 })
              }
            }
          } else {
            interim += res[0]?.transcript ?? ''
          }
        }
        if (interim.trim()) {
          this.cb.onInterim(interim.trim())
        }
        if (finals.length > 0) {
          this.hadResult = true
          const best = finals[0]
          const alternatives = finals.slice(1).map(f => f.transcript)
          this.cb.onResult(best.transcript, best.confidence, alternatives)
        }
      }

      rec.onerror = ev => {
        this.hadError = true
        const code = ev?.error ?? 'unknown'
        let reason: SpeechErrorReason = 'unknown'
        if (code === 'not-allowed' || code === 'service-not-allowed') reason = 'permission_denied'
        else if (code === 'network') reason = 'network_blocked'
        else if (code === 'no-speech') reason = 'no_speech'
        else if (code === 'aborted') reason = 'aborted'

        this.finishListening()
        if (reason === 'aborted') {
          this.status = 'idle'
          this.cb.onStatus('idle', describeSpeechError('aborted'), 'aborted')
        } else {
          this.status = 'error'
          this.cb.onStatus('error', describeSpeechError(reason), reason)
        }
      }

      rec.onend = () => {
        const wasListening = this.listening
        this.finishListening()
        if (wasListening && !this.hadError) {
          this.status = 'idle'
          if (!this.hadResult) {
            this.cb.onStatus('idle', describeSpeechError('no_speech'), 'no_speech')
          } else {
            this.cb.onStatus('idle', '点击麦克风或按住 V 键继续喊招')
          }
        }
      }

      this.rec = rec
      rec.start()
      clearTimeout(this.stopTimer)
      this.stopTimer = window.setTimeout(() => {
        if (this.listening) this.stop()
      }, 7_000)
      return true
    } catch {
      this.finishListening()
      this.status = 'error'
      this.cb.onStatus('error', describeSpeechError('unknown'), 'unknown')
      return false
    }
  }

  stop(): void {
    clearTimeout(this.stopTimer)
    this.stopTimer = 0
    if (this.rec) {
      try {
        this.rec.stop()
      } catch {
        this.finishListening()
      }
    } else {
      this.finishListening()
    }
  }

  abort(): void {
    clearTimeout(this.stopTimer)
    this.stopTimer = 0
    const rec = this.rec
    this.finishListening()
    if (rec) {
      try {
        rec.abort()
      } catch {
        // Ignore
      }
    }
  }

  private finishListening(): void {
    clearTimeout(this.stopTimer)
    this.stopTimer = 0
    this.rec = null
    if (this.listening) {
      this.listening = false
      this.cb.onListeningChange(false)
    }
  }
}
