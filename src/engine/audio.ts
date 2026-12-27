/**
 * Resilient Web Audio mixer for 3D Skill Gomoku:
 * - Lazily creates & unlocks AudioContext inside the first real user gesture (Chromium / Safari / WKWebView / WeChat safe)
 * - Never silently drops the first sound when context is mid-resume
 * - Handles Apple iOS 'interrupted' state, WeChat WeixinJSBridgeReady wake-up, and background/foreground resume
 * - Routes through a soft master compressor so wooden Go-stone clacks, skill effects,
 *   and East-Asian pentatonic guzheng music stay crisp and clearly audible on laptop & mobile speakers.
 */
import { shouldResumeAudioState } from './compat'

export type Sfx =
  | 'place_black'
  | 'place_white'
  | 'skill'
  | 'capture'
  | 'seal'
  | 'trap'
  | 'shield'
  | 'fire'
  | 'ui'
  | 'win'
  | 'draw'
  | 'error'
  | 'reconnect'

type AudioCtor = typeof AudioContext

const PENTATONIC_PHRASES: number[][] = [
  [523.25, 659.25, 783.99, 659.25, 587.33, 440.0, 523.25, 392.0],
  [440.0, 523.25, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33],
  [392.0, 440.0, 523.25, 659.25, 587.33, 523.25, 440.0, 392.0],
  [523.25, 587.33, 659.25, 783.99, 659.25, 523.25, 587.33, 523.25],
]

const PAD_CHORDS: number[][] = [
  [261.63, 329.63, 392.0], // C major
  [220.0, 293.66, 392.0], // Am7/D
  [196.0, 261.63, 329.63], // G6sus
  [220.0, 261.63, 329.63], // Am
]

export class Audio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private music: GainNode | null = null
  private sfx: GainNode | null = null
  private voice: GainNode | null = null
  private noiseBuffer: AudioBuffer | null = null
  private voiceUrls = new Map<string, string>()
  private voiceRaw = new Map<string, ArrayBuffer>()
  private voiceBuffers = new Map<string, AudioBuffer>()
  private voiceDecoding = new Map<string, Promise<AudioBuffer | null>>()
  private activeVoiceSource: AudioBufferSourceNode | null = null
  private duckUntil = 0
  private listeningDuck = false
  private voicePlayToken = 0

  get state(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized'
  }

  get loadedVoices(): number {
    return Math.max(this.voiceBuffers.size, this.voiceRaw.size)
  }

  private musicVol = 0.7
  private sfxVol = 0.8
  private muted = false
  private musicOn = false
  private musicTimer = 0
  private musicStep = 0
  private unlocked = false
  private lastUiAt = 0

  constructor() {
    if (typeof window !== 'undefined') {
      const onGesture = () => this.unlock()
      for (const evt of ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'keydown', 'click'] as const) {
        window.addEventListener(evt, onGesture, { capture: true, passive: true })
      }
      const onForeground = () => {
        if (typeof document !== 'undefined' && document.hidden) return
        if (this.ctx && shouldResumeAudioState(this.ctx.state)) {
          this.unlock()
        }
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onForeground)
        // WeChat built-in browser (MicroMessenger) audio hardware wake-up hook
        document.addEventListener(
          'WeixinJSBridgeReady',
          () => {
            this.unlock()
          },
          { once: true },
        )
      }
      window.addEventListener('pageshow', onForeground)
      window.addEventListener('focus', onForeground)
      const wx = (
        window as unknown as {
          WeixinJSBridge?: { invoke?: (api: string, params: Record<string, unknown>, cb: () => void) => void }
        }
      ).WeixinJSBridge
      if (typeof wx?.invoke === 'function') {
        try {
          wx.invoke('getNetworkType', {}, () => this.unlock())
        } catch {
          // Ignore WeChat bridge edge cases
        }
      }
    }
  }

  private getAudioCtor(): AudioCtor | null {
    if (typeof window === 'undefined') return null
    const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }
    return w.AudioContext ?? w.webkitAudioContext ?? null
  }

  /** Create the Web Audio graph on demand so macOS WKWebView & Chromium start it in 'running' on first gesture. */
  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx
    const Ctor = this.getAudioCtor()
    if (!Ctor) return null
    try {
      const ctx = new Ctor()
      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -14
      compressor.knee.value = 12
      compressor.ratio.value = 4
      compressor.attack.value = 0.003
      compressor.release.value = 0.16

      const master = ctx.createGain()
      master.gain.value = 1.0

      const music = ctx.createGain()
      const sfx = ctx.createGain()
      const voice = ctx.createGain()
      music.gain.value = this.muted ? 0 : this.musicVol * 0.65
      sfx.gain.value = this.muted ? 0 : this.sfxVol * 1.15
      voice.gain.value = this.muted ? 0 : this.sfxVol * 1.45

      music.connect(compressor)
      sfx.connect(compressor)
      voice.connect(compressor)
      compressor.connect(master)
      master.connect(ctx.destination)

      this.ctx = ctx
      this.master = master
      this.music = music
      this.sfx = sfx
      this.voice = voice
      return ctx
    } catch {
      return null
    }
  }

  unlock(): void {
    const ctx = this.ensureContext()
    if (!ctx) return

    if (shouldResumeAudioState(ctx.state)) {
      void ctx
        .resume()
        .then(() => {
          this.afterUnlock(ctx)
        })
        .catch(() => {})
    } else if (ctx.state === 'running') {
      this.afterUnlock(ctx)
    }
  }

  private afterUnlock(ctx: AudioContext): void {
    if (!this.unlocked) {
      this.unlocked = true
      // Play a 1-sample silent buffer to guarantee WKWebView / Safari audio hardware wake-up.
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate)
        const src = ctx.createBufferSource()
        src.buffer = silent
        src.connect(this.master ?? ctx.destination)
        src.start(0)
      } catch {
        // Ignore
      }
    }
    this.applyGains(ctx)
    this.decodePendingVoices(ctx)
    if (this.musicOn && this.musicTimer === 0) {
      this.scheduleMusicStep()
    }
  }

  setVolumes(music: number, sfx: number, muted = false): void {
    this.musicVol = Math.max(0, Math.min(1, music))
    this.sfxVol = Math.max(0, Math.min(1, sfx))
    this.muted = muted
    if (muted) this.stopVoice()
    if (this.ctx) this.applyGains(this.ctx)
  }

  /** Smoothly lower BGM to 12% while the browser microphone is actively listening for voice commands. */
  setListeningDuck(active: boolean): void {
    if (this.listeningDuck === active) return
    this.listeningDuck = active
    if (this.ctx) this.applyGains(this.ctx)
  }

  private applyGains(ctx: AudioContext): void {
    if (!this.music || !this.sfx || !this.voice) return
    const t = ctx.currentTime
    const duckScale = this.listeningDuck ? 0.12 : t < this.duckUntil ? 0.34 : 1
    const mTarget = this.muted ? 0 : this.musicVol * 0.65 * duckScale
    const sTarget = this.muted ? 0 : this.sfxVol * 1.15
    const vTarget = this.muted ? 0 : this.sfxVol * 1.45
    try {
      this.music.gain.cancelScheduledValues(t)
      this.sfx.gain.cancelScheduledValues(t)
      this.voice.gain.cancelScheduledValues(t)
      this.music.gain.setTargetAtTime(mTarget, t, 0.03)
      this.sfx.gain.setTargetAtTime(sTarget, t, 0.02)
      this.voice.gain.setTargetAtTime(vTarget, t, 0.02)
    } catch {
      this.music.gain.value = mTarget
      this.sfx.gain.value = sTarget
      this.voice.gain.value = vTarget
    }
  }

  /** Pre-fetch compact MP3 voice shout-outs in the background and decode once AudioContext unlocks. */
  preloadVoices(clips: Record<string, string>): void {
    for (const [key, url] of Object.entries(clips)) {
      this.voiceUrls.set(key, url)
      if (typeof fetch !== 'function' || this.voiceRaw.has(key) || this.voiceBuffers.has(key)) continue
      void fetch(url)
        .then(res => (res.ok ? res.arrayBuffer() : null))
        .then(buf => {
          if (!buf) return
          this.voiceRaw.set(key, buf)
          if (this.ctx && this.ctx.state === 'running') {
            void this.decodeVoice(this.ctx, key)
          }
        })
        .catch(() => {})
    }
  }

  private decodePendingVoices(ctx: AudioContext): void {
    for (const key of this.voiceRaw.keys()) {
      if (!this.voiceBuffers.has(key)) {
        void this.decodeVoice(ctx, key)
      }
    }
  }

  private async decodeVoice(ctx: AudioContext, key: string): Promise<AudioBuffer | null> {
    const cached = this.voiceBuffers.get(key)
    if (cached) return cached
    const inflight = this.voiceDecoding.get(key)
    if (inflight) return inflight

    const task = (async () => {
      try {
        let raw = this.voiceRaw.get(key)
        if (!raw) {
          const url = this.voiceUrls.get(key)
          if (!url || typeof fetch !== 'function') return null
          const res = await fetch(url)
          if (!res.ok) return null
          raw = await res.arrayBuffer()
          this.voiceRaw.set(key, raw)
        }
        const decoded = await this.decodeAudioCompat(ctx, raw.slice(0))
        this.voiceBuffers.set(key, decoded)
        return decoded
      } catch {
        return null
      } finally {
        this.voiceDecoding.delete(key)
      }
    })()

    this.voiceDecoding.set(key, task)
    return task
  }

  /** Supports both modern Promise-returning and legacy callback-based WebKit/X5 decodeAudioData. */
  private decodeAudioCompat(ctx: AudioContext, copy: ArrayBuffer): Promise<AudioBuffer> {
    return new Promise((resolve, reject) => {
      let settled = false
      const ok = (buf: AudioBuffer) => {
        if (settled) return
        settled = true
        resolve(buf)
      }
      const err = (e: unknown) => {
        if (settled) return
        settled = true
        reject(e)
      }
      try {
        const maybePromise = ctx.decodeAudioData(copy, ok, err)
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(ok, err)
        }
      } catch (e) {
        err(e)
      }
    })
  }

  stopVoice(): void {
    this.voicePlayToken += 1
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop()
      } catch {
        // Already stopped
      }
      this.activeVoiceSource = null
    }
  }

  private duckMusic(ctx: AudioContext, durationSec: number): void {
    if (!this.music || this.muted || this.musicVol <= 0.001) return
    const t = ctx.currentTime
    const full = this.musicVol * 0.65
    const ducked = full * (this.listeningDuck ? 0.12 : 0.34)
    const restore = this.listeningDuck ? full * 0.12 : full
    const holdEnd = t + Math.min(3.4, Math.max(0.65, durationSec))
    this.duckUntil = holdEnd + 0.35
    try {
      this.music.gain.cancelScheduledValues(t)
      this.music.gain.setTargetAtTime(ducked, t, 0.03)
      this.music.gain.setTargetAtTime(restore, holdEnd, 0.18)
    } catch {
      // Ignore parameter automation edge cases
    }
  }

  /** Play a dramatic Chinese skill or victory voice line with clean cancellation and gentle music ducking. */
  playVoice(key: string): void {
    if (this.muted || this.sfxVol <= 0.001) return
    if (!this.voiceUrls.has(key)) return
    const ctx = this.ensureContext()
    if (!ctx) return
    const token = ++this.voicePlayToken

    const launch = (buffer: AudioBuffer | null) => {
      if (!buffer || !this.voice || this.muted || token !== this.voicePlayToken) return
      if (this.activeVoiceSource) {
        try {
          this.activeVoiceSource.stop()
        } catch {
          // Ignore
        }
      }
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.connect(this.voice)
      src.onended = () => {
        if (this.activeVoiceSource === src) this.activeVoiceSource = null
      }
      this.activeVoiceSource = src
      this.duckMusic(ctx, buffer.duration + 0.12)
      src.start(0)
    }

    const run = () => {
      const ready = this.voiceBuffers.get(key)
      if (ready) {
        launch(ready)
      } else {
        void this.decodeVoice(ctx, key).then(launch)
      }
    }

    if (ctx.state === 'running') {
      run()
    } else if (shouldResumeAudioState(ctx.state)) {
      void ctx
        .resume()
        .then(() => {
          this.afterUnlock(ctx)
          if (ctx.state === 'running') run()
        })
        .catch(() => {})
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) return this.noiseBuffer
    const len = Math.floor(ctx.sampleRate * 0.25)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1
    }
    this.noiseBuffer = buf
    return buf
  }

  /** Crisp, tactile kaya-wood Go stone impact ("PA!") with slate/clamshell character. */
  private playWoodClack(ctx: AudioContext, pitchScale: number): void {
    if (!this.sfx) return
    const t = ctx.currentTime

    // 1. Broadband wooden-impact transient snap
    const noise = ctx.createBufferSource()
    noise.buffer = this.getNoiseBuffer(ctx)
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(2150 * pitchScale, t)
    bp.Q.setValueAtTime(1.15, t)
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(1.05, t)
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.038)
    noise.connect(bp).connect(ng).connect(this.sfx)
    noise.start(t)
    noise.stop(t + 0.045)

    // 2. Thick kaya-wood board hollow resonance
    const body = ctx.createOscillator()
    const bg = ctx.createGain()
    body.type = 'triangle'
    body.frequency.setValueAtTime(385 * pitchScale, t)
    body.frequency.exponentialRampToValueAtTime(150 * pitchScale, t + 0.075)
    bg.gain.setValueAtTime(0.001, t)
    bg.gain.linearRampToValueAtTime(0.68, t + 0.003)
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.09)
    body.connect(bg).connect(this.sfx)
    body.start(t)
    body.stop(t + 0.1)

    // 3. Warm mid-wood cavity formant
    const mid = ctx.createOscillator()
    const mg = ctx.createGain()
    mid.type = 'sine'
    mid.frequency.setValueAtTime(720 * pitchScale, t)
    mid.frequency.exponentialRampToValueAtTime(330 * pitchScale, t + 0.045)
    mg.gain.setValueAtTime(0.38, t)
    mg.gain.exponentialRampToValueAtTime(0.001, t + 0.055)
    mid.connect(mg).connect(this.sfx)
    mid.start(t)
    mid.stop(t + 0.06)

    // 4. Slate / shell crisp surface click
    const click = ctx.createOscillator()
    const cg = ctx.createGain()
    click.type = 'sine'
    click.frequency.setValueAtTime(1920 * pitchScale, t)
    click.frequency.exponentialRampToValueAtTime(920 * pitchScale, t + 0.02)
    cg.gain.setValueAtTime(0.32, t)
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.025)
    click.connect(cg).connect(this.sfx)
    click.start(t)
    click.stop(t + 0.03)
  }

  private playWindWhoosh(ctx: AudioContext, startHz: number, endHz: number, dur: number, peak = 0.42): void {
    if (!this.sfx) return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.getNoiseBuffer(ctx)
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(startHz, t)
    bp.frequency.exponentialRampToValueAtTime(endHz, t + dur)
    bp.Q.value = 1.8
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.001, t)
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.25)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(bp).connect(g).connect(this.sfx)
    src.start(t)
    src.stop(t + dur + 0.02)
  }

  play(name: Sfx): void {
    if (this.muted || this.sfxVol <= 0.001) return
    const ctx = this.ensureContext()
    if (!ctx) return

    if (ctx.state === 'running') {
      this.playNow(ctx, name)
      return
    }
    if (shouldResumeAudioState(ctx.state)) {
      void ctx
        .resume()
        .then(() => {
          this.afterUnlock(ctx)
          if (ctx.state === 'running') this.playNow(ctx, name)
        })
        .catch(() => {})
    }
  }

  private playNow(ctx: AudioContext, name: Sfx): void {
    if (!this.sfx || this.muted) return
    if (name === 'ui') {
      const now = performance.now()
      if (now - this.lastUiAt < 55) return
      this.lastUiAt = now
    }
    const t = ctx.currentTime
    const tone = (freq: number, end: number, dur: number, type: OscillatorType, vol: number, delay = 0) => {
      if (!this.sfx) return
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = type
      o.frequency.setValueAtTime(freq, t + delay)
      o.frequency.exponentialRampToValueAtTime(Math.max(end, 25), t + delay + dur)
      g.gain.setValueAtTime(0.0005, t + delay)
      g.gain.linearRampToValueAtTime(vol, t + delay + 0.008)
      g.gain.exponentialRampToValueAtTime(0.0005, t + delay + dur)
      o.connect(g).connect(this.sfx)
      o.start(t + delay)
      o.stop(t + delay + dur + 0.04)
    }

    switch (name) {
      case 'place_black':
        this.playWoodClack(ctx, 0.94 + Math.random() * 0.06)
        break
      case 'place_white':
        this.playWoodClack(ctx, 1.07 + Math.random() * 0.06)
        break
      case 'skill':
        this.playWindWhoosh(ctx, 680, 2600, 0.22, 0.45)
        tone(523.25, 659.25, 0.16, 'triangle', 0.42)
        tone(783.99, 1046.5, 0.22, 'triangle', 0.38, 0.06)
        tone(1174.66, 1318.5, 0.26, 'sine', 0.3, 0.12)
        break
      case 'capture':
        this.playWindWhoosh(ctx, 420, 1800, 0.2, 0.38)
        tone(220, 440, 0.14, 'sawtooth', 0.24)
        tone(440, 880, 0.22, 'triangle', 0.46, 0.05)
        tone(659.25, 1046.5, 0.28, 'sine', 0.36, 0.11)
        break
      case 'seal':
        tone(1174.66, 880, 0.2, 'sine', 0.36)
        tone(880, 587.33, 0.24, 'triangle', 0.38, 0.07)
        tone(587.33, 392.0, 0.3, 'sine', 0.3, 0.14)
        break
      case 'trap':
        // Yu-Gi-Oh dramatic trap flip snap + electric bounce!
        this.playWindWhoosh(ctx, 3400, 900, 0.18, 0.65)
        tone(587.33, 233.08, 0.22, 'sawtooth', 0.32)
        tone(1174.66, 783.99, 0.26, 'triangle', 0.4, 0.05)
        tone(392.0, 196.0, 0.32, 'triangle', 0.36, 0.12)
        break
      case 'shield':
        // Golden crystalline divine shield chime
        tone(783.99, 1046.5, 0.22, 'sine', 0.34)
        tone(1046.5, 1567.98, 0.3, 'triangle', 0.32, 0.05)
        tone(1567.98, 2093.0, 0.36, 'sine', 0.22, 0.11)
        break
      case 'fire':
        // Fiery Flamestrike whoosh + warm resonant impact
        this.playWindWhoosh(ctx, 260, 2200, 0.32, 0.68)
        tone(165, 68, 0.3, 'sawtooth', 0.28)
        tone(330, 110, 0.28, 'triangle', 0.42, 0.04)
        tone(660, 220, 0.22, 'sine', 0.26, 0.1)
        break
      case 'ui':
        // Crisp wooden-clapper click
        tone(860, 1140, 0.048, 'triangle', 0.26)
        tone(1720, 1460, 0.032, 'sine', 0.14)
        break
      case 'error':
        tone(260, 175, 0.13, 'triangle', 0.32)
        tone(195, 145, 0.16, 'triangle', 0.26, 0.07)
        break
      case 'reconnect':
        tone(659.25, 783.99, 0.14, 'triangle', 0.34)
        tone(987.77, 1318.5, 0.26, 'sine', 0.34, 0.09)
        break
      case 'win': {
        const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]
        notes.forEach((f, i) => {
          tone(f, f * 1.005, 0.42, 'triangle', 0.38, i * 0.09)
          tone(f * 2, f * 2.005, 0.3, 'sine', 0.16, i * 0.09)
        })
        break
      }
      case 'draw':
        ;[440, 392, 329.63].forEach((f, i) => tone(f, f * 0.99, 0.34, 'triangle', 0.32, i * 0.14))
        break
    }
  }

  /** Serene, clearly audible East-Asian tea-pavilion pentatonic guzheng pluck + warm pad. */
  startMusic(): void {
    this.musicOn = true
    const ctx = this.ensureContext()
    if (!ctx) return
    if (ctx.state === 'running' && this.musicTimer === 0) {
      this.scheduleMusicStep()
    } else if (shouldResumeAudioState(ctx.state)) {
      void ctx
        .resume()
        .then(() => {
          this.afterUnlock(ctx)
        })
        .catch(() => {})
    }
  }

  private scheduleMusicStep(): void {
    if (!this.musicOn) {
      this.musicTimer = 0
      return
    }
    const ctx = this.ctx
    if (!ctx || !this.music || ctx.state !== 'running') {
      this.musicTimer = window.setTimeout(() => this.scheduleMusicStep(), 500)
      return
    }

    const t = ctx.currentTime + 0.04
    const phraseIdx = Math.floor(this.musicStep / 8) % PENTATONIC_PHRASES.length
    const noteIdx = this.musicStep % 8

    // Gentle plucked guzheng note (speaker-friendly 392–880 Hz range)
    const freq = PENTATONIC_PHRASES[phraseIdx][noteIdx]
    const pluck = ctx.createOscillator()
    const pluckHarm = ctx.createOscillator()
    const lp = ctx.createBiquadFilter()
    const pg = ctx.createGain()

    pluck.type = 'triangle'
    pluck.frequency.setValueAtTime(freq, t)
    pluckHarm.type = 'sine'
    pluckHarm.frequency.setValueAtTime(freq * 2, t)

    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(2400, t)
    lp.frequency.exponentialRampToValueAtTime(620, t + 1.15)

    pg.gain.setValueAtTime(0.0005, t)
    pg.gain.linearRampToValueAtTime(0.16, t + 0.01)
    pg.gain.exponentialRampToValueAtTime(0.0008, t + 1.45)

    const harmGain = ctx.createGain()
    harmGain.gain.value = 0.35

    pluck.connect(lp)
    pluckHarm.connect(harmGain).connect(lp)
    lp.connect(pg).connect(this.music)
    pluck.start(t)
    pluckHarm.start(t)
    pluck.stop(t + 1.55)
    pluckHarm.stop(t + 1.55)

    // Soft warm tea-house chord pad at the start of every 4-note half-bar
    if (noteIdx === 0 || noteIdx === 4) {
      const chord = PAD_CHORDS[(phraseIdx * 2 + (noteIdx === 4 ? 1 : 0)) % PAD_CHORDS.length]
      for (const cf of chord) {
        const o = ctx.createOscillator()
        const g = ctx.createGain()
        o.type = 'sine'
        o.frequency.setValueAtTime(cf, t)
        g.gain.setValueAtTime(0.0005, t)
        g.gain.linearRampToValueAtTime(0.065, t + 0.7)
        g.gain.linearRampToValueAtTime(0.0005, t + 3.5)
        o.connect(g).connect(this.music)
        o.start(t)
        o.stop(t + 3.65)
      }
    }

    this.musicStep += 1
    // Natural unhurried tea-house phrasing (~0.88s per note, slight breath on phrase boundary)
    const nextMs = noteIdx === 7 ? 1280 : 880
    this.musicTimer = window.setTimeout(() => this.scheduleMusicStep(), nextMs)
  }

  stopMusic(): void {
    this.musicOn = false
    clearTimeout(this.musicTimer)
    this.musicTimer = 0
  }
}
