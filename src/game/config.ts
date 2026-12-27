/**
 * Central gameplay & 3D tabletop tuning defaults for 万象技能五子棋.
 * Source defaults remain immutable for Tweak Reset; gameplay reads mutable CONFIG.
 */
export const DEFAULT_CONFIG = {
  board: {
    size: 15,
    cellSpacing: 0.7,
    thickness: 0.72,
    /** Drop height for newly placed 3D stones (m). */
    dropHeight: 1.5,
  },
  camera: {
    fov: 42,
    distance: 15.8,
    minDistance: 9.5,
    maxDistance: 23.5,
    minPitch: 0.32,
    maxPitch: 1.48,
    defaultPitch: 0.94,
    defaultYaw: 0.36,
    orbitDamping: 10,
  },
  rules: {
    /** Seconds per turn before soft warning / auto-pass timer display. */
    turnSeconds: 60,
    /** Starting energy in classic skill Gomoku. */
    startEnergy: 2,
    /** Energy cap in classic skill Gomoku. */
    energyCap: 5,
    /** Base score awarded for a victorious match. */
    winBaseScore: 1500,
    /** Bonus per unused move under 45 moves. */
    efficiencyBonusPerMove: 40,
    /** Bonus per skill effectively cast in a winning match. */
    skillCastBonus: 120,
  },
} as const

type MutableConfig<T> = {
  -readonly [K in keyof T]: T[K] extends number ? number : T[K] extends object ? MutableConfig<T[K]> : T[K]
}
export const CONFIG: MutableConfig<typeof DEFAULT_CONFIG> = structuredClone(DEFAULT_CONFIG)
