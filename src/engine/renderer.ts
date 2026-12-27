import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { detectBrowserEnv } from './compat'
import type { Quality } from './save'

type Preset = { pixelRatio: number; shadows: boolean; shadowMap: number; bloom: boolean; antialias: boolean }
export const QUALITY_PRESETS: Record<Quality, Preset> = {
  low: { pixelRatio: 1, shadows: false, shadowMap: 512, bloom: false, antialias: false },
  medium: { pixelRatio: 1.5, shadows: true, shadowMap: 1024, bloom: false, antialias: true },
  high: { pixelRatio: 2, shadows: true, shadowMap: 2048, bloom: true, antialias: true },
}

/** Sanitizes NaN / Infinity and clamps extreme HDR radiance before mipmapped bloom runs. */
const HDRSanitizeShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;
      bvec3 bad = bvec3(isnan(c.r) || isinf(c.r), isnan(c.g) || isinf(c.g), isnan(c.b) || isinf(c.b));
      c = mix(c, vec3(0.0), bad);
      c = clamp(c, vec3(0.0), vec3(12.0));
      gl_FragColor = vec4(c, texel.a);
    }
  `,
}

/** Pick a starting quality from device hints; the player can override it in Settings. */
export function suggestQuality(): Quality {
  const env = detectBrowserEnv()
  const cores = navigator.hardwareConcurrency ?? 4
  if (env.isMobile || cores <= 4) return 'medium'
  return 'high'
}

export type RendererCallbacks = {
  onContextLost?: () => void
  onContextRestored?: () => void
}

/**
 * Owns the WebGL renderer, optional HDR-safe bloom chain, and resize handling.
 * Gracefully survives iOS Safari / WeChat WebView WebGL context loss and dynamic toolbar resizing.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer
  private composer?: EffectComposer
  private sanitize?: ShaderPass
  private bloom?: UnrealBloomPass
  private preset: Preset
  private scene?: THREE.Scene
  private camera?: THREE.PerspectiveCamera
  private contextLost = false

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality, callbacks?: RendererCallbacks) {
    this.preset = QUALITY_PRESETS[quality]
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: this.preset.antialias, powerPreference: 'high-performance' })
    this.gl.outputColorSpace = THREE.SRGBColorSpace
    this.gl.toneMapping = THREE.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.04
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap
    this.applyQuality(quality)

    const onResize = () => this.resize()
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', () => window.setTimeout(onResize, 120))
    window.visualViewport?.addEventListener('resize', onResize)

    this.canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      this.contextLost = true
      callbacks?.onContextLost?.()
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false
      this.resize()
      callbacks?.onContextRestored?.()
    })
  }

  get shadowMapSize(): number {
    return this.preset.shadowMap
  }

  applyQuality(quality: Quality): void {
    this.preset = QUALITY_PRESETS[quality]
    this.gl.shadowMap.enabled = this.preset.shadows
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio))
    this.sanitize?.dispose()
    this.bloom?.dispose()
    this.composer?.dispose()
    this.composer = undefined
    this.sanitize = undefined
    this.bloom = undefined
    this.resize()
  }

  private ensureComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera): EffectComposer | undefined {
    if (!this.preset.bloom) return undefined
    if (this.composer && this.scene === scene && this.camera === camera) return this.composer
    this.scene = scene
    this.camera = camera
    const size = this.gl.getSize(new THREE.Vector2())
    this.composer = new EffectComposer(this.gl)
    this.composer.addPass(new RenderPass(scene, camera))
    this.sanitize = new ShaderPass(HDRSanitizeShader)
    this.composer.addPass(this.sanitize)
    this.bloom = new UnrealBloomPass(size, 0.24, 0.28, 1.35)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.composer.setSize(size.x, size.y)
    return this.composer
  }

  resize(): void {
    if (this.contextLost) return
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    if (w <= 0 || h <= 0) return
    this.gl.setSize(w, h, false)
    this.composer?.setSize(w, h)
    if (this.camera) {
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (this.contextLost) return
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    if (w <= 0 || h <= 0) return
    if (Math.abs(camera.aspect - w / h) > 1e-3) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const composer = this.ensureComposer(scene, camera)
    if (composer) composer.render()
    else this.gl.render(scene, camera)
  }
}
