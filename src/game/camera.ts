import * as THREE from 'three'
import { CONFIG } from './config'

export type CameraPreset = 'classic' | 'top' | 'low'

const PRESET_ANGLES: Record<CameraPreset, { yaw: number; pitch: number; distFactor: number }> = {
  classic: { yaw: 0.34, pitch: 0.95, distFactor: 1.08 },
  top: { yaw: 0, pitch: 1.44, distFactor: 1.12 },
  low: { yaw: 0.58, pitch: 0.58, distFactor: 0.98 },
}

/** Preserve horizontal visibility on portrait viewports without changing landscape FOV. */
export function effectiveFov(baseFov: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= 1) return baseFov
  const vertical = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov * 0.5)) / aspect))
  const ceiling = baseFov >= 90 ? baseFov : baseFov + (90 - baseFov) * 0.85
  return Math.max(baseFov, Math.min(vertical, ceiling))
}

/**
 * Smooth spherical orbit camera focused on the 3D kaya Go board.
 * Supports pointer/touch drag orbit, wheel/pinch zoom, instant camera presets,
 * subtle screen shake, and live Tweak updates (`CONFIG.camera.fov/distance/orbitDamping`).
 */
export class BoardCamera {
  readonly camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 200)
  readonly focus = new THREE.Vector3(0, 0.35, 0.65)
  preset: CameraPreset = 'classic'
  targetYaw = CONFIG.camera.defaultYaw
  targetPitch = CONFIG.camera.defaultPitch
  private yaw = CONFIG.camera.defaultYaw
  private pitch = CONFIG.camera.defaultPitch
  private zoomOffset = 0
  private distance = CONFIG.camera.distance
  private shake = 0

  constructor() {
    this.snap()
  }

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount)
  }

  orbitBy(dYaw: number, dPitch: number): void {
    this.targetYaw += dYaw
    this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dPitch, CONFIG.camera.minPitch, CONFIG.camera.maxPitch)
  }

  zoomBy(delta: number): void {
    const nextDist = THREE.MathUtils.clamp(this.wantedDistance() + delta, CONFIG.camera.minDistance, CONFIG.camera.maxDistance)
    this.zoomOffset = nextDist - CONFIG.camera.distance
  }

  applyPreset(preset: CameraPreset): void {
    this.preset = preset
    const p = PRESET_ANGLES[preset]
    this.targetYaw = p.yaw
    this.targetPitch = p.pitch
    this.zoomOffset = (p.distFactor - 1) * CONFIG.camera.distance
  }

  cyclePreset(): CameraPreset {
    const order: CameraPreset[] = ['classic', 'top', 'low']
    const next = order[(order.indexOf(this.preset) + 1) % order.length]
    this.applyPreset(next)
    return next
  }

  reset(): void {
    this.applyPreset('classic')
    this.zoomOffset = 0
  }

  snap(): void {
    this.yaw = this.targetYaw
    this.pitch = this.targetPitch
    this.distance = this.wantedDistance()
    this.update(1, true)
  }

  private wantedDistance(): number {
    return THREE.MathUtils.clamp(CONFIG.camera.distance + this.zoomOffset, CONFIG.camera.minDistance, CONFIG.camera.maxDistance)
  }

  update(frameSeconds: number, snap = false, reducedMotion = false, attractTime?: number): void {
    const targetFov = effectiveFov(CONFIG.camera.fov, this.camera.aspect)
    if (Math.abs(this.camera.fov - targetFov) > 1e-3) {
      this.camera.fov = targetFov
      this.camera.updateProjectionMatrix()
    }

    if (attractTime !== undefined) {
      // Gentle cinematic showcase orbit on Title screen, offset slightly right so left title menu stays legible.
      const a = attractTime * 0.14 + 0.55
      const dist = CONFIG.camera.distance * 1.06
      const elev = 0.72 + Math.sin(attractTime * 0.28) * 0.06
      const lookTarget = new THREE.Vector3(-1.1, 0.35, 0.2)
      this.camera.position.set(
        lookTarget.x + Math.sin(a) * Math.cos(elev) * dist,
        lookTarget.y + Math.sin(elev) * dist,
        lookTarget.z + Math.cos(a) * Math.cos(elev) * dist,
      )
      this.camera.lookAt(lookTarget)
      return
    }

    const wanted = this.wantedDistance()
    if (snap) {
      this.yaw = this.targetYaw
      this.pitch = this.targetPitch
      this.distance = wanted
    } else {
      const k = 1 - Math.exp(-CONFIG.camera.orbitDamping * Math.min(frameSeconds, 0.1))
      this.yaw += (this.targetYaw - this.yaw) * k
      this.pitch += (this.targetPitch - this.pitch) * k
      this.distance += (wanted - this.distance) * k
    }

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    )
    this.camera.position.copy(this.focus).addScaledVector(dir, this.distance)
    this.camera.lookAt(this.focus)

    if (this.shake > 0 && !reducedMotion) {
      const s = this.shake * this.shake * 0.28
      this.camera.position.add(
        new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s),
      )
    }
    this.shake = Math.max(0, this.shake - frameSeconds * 3.0)
  }
}
