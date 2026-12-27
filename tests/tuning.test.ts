import { afterEach, describe, expect, it } from 'vitest'
import { CONFIG, DEFAULT_CONFIG } from '../src/game/config'
import { BoardCamera, effectiveFov } from '../src/game/camera'
import { createMatch } from '../src/game/rules'
import { tuning } from '../src/game/tuning'

const defaults = Object.fromEntries(tuning.controls.map(control => [control.id, control.default]))

afterEach(() => {
  tuning.apply(defaults)
  tuning.activate('run')
})

describe('Three.js Gomoku tuning', () => {
  it('validates patches atomically, enforces startEnergy <= energyCap, and preserves defaults', () => {
    const before = tuning.read()
    for (const patch of [
      { 'camera.fov': 999 },
      { 'camera.fov': 45.3 },
      { 'board.dropHeight': '1.2' },
      { 'camera.distance': Infinity },
      { unknown: 4 },
      { 'rules.startEnergy': 5, 'rules.energyCap': 3 },
    ]) {
      expect(() => tuning.apply(patch)).toThrow()
      expect(tuning.read()).toEqual(before)
    }

    tuning.apply({ 'camera.fov': 58, 'board.dropHeight': 2.2 })
    expect(CONFIG.camera.fov).toBe(58)
    expect(CONFIG.board.dropHeight).toBe(2.2)
    expect(DEFAULT_CONFIG.camera.fov).toBe(42)
  })

  it('keeps next-run rule parameters pending until activate(run)', () => {
    tuning.apply({ 'rules.turnSeconds': 90, 'rules.startEnergy': 3, 'rules.energyCap': 8 })
    expect(CONFIG.rules.turnSeconds).toBe(DEFAULT_CONFIG.rules.turnSeconds)
    expect(createMatch('classic_skill', 'local_2p').turnDuration).toBe(DEFAULT_CONFIG.rules.turnSeconds)

    tuning.activate('run')
    const match = createMatch('classic_skill', 'local_2p')
    expect(match.turnDuration).toBe(90)
    expect(match.resources[1]).toBe(3)
    expect(match.maxResources[1]).toBe(8)
  })

  it('updates BoardCamera projection and distance live and widens FOV on portrait aspect ratios', () => {
    const cam = new BoardCamera()
    cam.camera.aspect = 16 / 9
    const before = cam.camera.projectionMatrix.clone()

    tuning.apply({ 'camera.fov': 60, 'camera.distance': 19 })
    cam.update(1 / 60, true)
    expect(cam.camera.fov).toBe(60)
    expect(cam.camera.projectionMatrix.equals(before)).toBe(false)
    expect(cam.camera.position.distanceTo(cam.focus)).toBeCloseTo(19, 3)

    // Portrait aspect widens vertical FOV so the full 15x15 board fits horizontally
    expect(effectiveFov(42, 390 / 844)).toBeGreaterThan(66)
    expect(effectiveFov(42, 16 / 9)).toBe(42)
  })
})

describe('ranked eligibility', () => {
  it('ignores cosmetics and unapplied next-run values, marks active gameplay changes unranked until clean new match', () => {
    tuning.activate('run')
    tuning.apply({ 'camera.fov': 60, 'board.dropHeight': 2.0, 'rules.startEnergy': 4 })
    expect(tuning.unranked).toBe(false)

    tuning.activate('run')
    expect(tuning.unranked).toBe(true)

    tuning.apply(defaults)
    // Still unranked during the affected match until next clean match start
    expect(tuning.unranked).toBe(true)

    tuning.activate('run')
    expect(tuning.unranked).toBe(false)
  })
})
