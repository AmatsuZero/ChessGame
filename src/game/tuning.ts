import { CONFIG, DEFAULT_CONFIG } from './config'

type Mode = 'LIVE' | 'NEXT_RUN'
type Boundary = 'run'
type Control = {
  id: string
  type: 'number'
  category: string
  label: string
  description: string
  unit: string
  default: number
  min: number
  max: number
  step: number
  applyMode: Mode
  integrity: 'COSMETIC' | 'GAMEPLAY'
}
type Binding = { control: Control; boundary?: Boundary; read(): number; write(value: number): void }

const bindings: Binding[] = []
function number<S extends keyof typeof CONFIG>(
  section: S,
  key: keyof (typeof CONFIG)[S] & string,
  label: string,
  min: number,
  max: number,
  step: number,
  unit: string,
  boundary?: Boundary,
): void {
  const values = CONFIG[section] as Record<string, number>
  const defaults = DEFAULT_CONFIG[section] as Record<string, number>
  const category = section === 'camera' ? '镜头' : section === 'board' ? '棋盘手感' : '对局规则'
  bindings.push({
    control: Object.freeze({
      id: `${section}.${key}`,
      type: 'number',
      category,
      label,
      description: boundary === 'run' ? '将在下一局新对局开始时生效。' : '立即在当前 3D 预览中生效。',
      unit,
      default: defaults[key],
      min,
      max,
      step,
      applyMode: boundary === 'run' ? 'NEXT_RUN' : 'LIVE',
      integrity: section === 'rules' ? 'GAMEPLAY' : 'COSMETIC',
    }),
    boundary,
    read: () => values[key],
    write: value => {
      values[key] = value
    },
  })
}

number('camera', 'fov', '镜头视场角', 30, 72, 1, '°')
number('camera', 'distance', '默认视距', 10, 23, 0.5, 'm')
number('camera', 'orbitDamping', '旋转阻尼', 2, 20, 1, '')
number('board', 'dropHeight', '落子抬升高度', 0.4, 3.5, 0.1, 'm')
number('rules', 'turnSeconds', '单回合限时', 15, 180, 5, 's', 'run')
number('rules', 'startEnergy', '经典模式初始能量', 0, 5, 1, '', 'run')
number('rules', 'energyCap', '经典模式能量上限', 3, 10, 1, '', 'run')

const byId = new Map(bindings.map(binding => [binding.control.id, binding]))
let requested = Object.fromEntries(bindings.map(({ control }) => [control.id, control.default]))
const valid = (values: Record<string, number>) => values['rules.startEnergy'] <= values['rules.energyCap']

let unranked = false
const gameplayModified = () =>
  bindings.some(binding => binding.control.integrity === 'GAMEPLAY' && binding.read() !== binding.control.default)

export const tuning = {
  get unranked(): boolean {
    return unranked
  },
  controls: Object.freeze(bindings.map(binding => binding.control)),
  read() {
    return {
      requested: { ...requested },
      active: Object.fromEntries(bindings.map(binding => [binding.control.id, binding.read()])),
    }
  },
  apply(patch: unknown): void {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid patch')
    const entries = Object.entries(patch)
    if (entries.length > bindings.length) throw new Error('Invalid patch')
    for (const [id, value] of entries) {
      const control = byId.get(id)?.control
      if (!control || typeof value !== 'number' || !Number.isFinite(value) || value < control.min || value > control.max) {
        throw new Error('Invalid value')
      }
      const steps = (value - control.min) / control.step
      if (value !== control.default && Math.abs(steps - Math.round(steps)) > 1e-7) throw new Error('Invalid increment')
    }
    const candidate = { ...requested, ...patch } as Record<string, number>
    const nextActive = this.read().active
    for (const [id, value] of entries) {
      if (byId.get(id)!.control.applyMode === 'LIVE') nextActive[id] = value
    }
    if (!valid(candidate) || !valid(nextActive)) {
      throw new Error('Starting energy must not exceed energy cap')
    }
    requested = candidate
    for (const [id, value] of entries) {
      const binding = byId.get(id)!
      if (binding.control.applyMode === 'LIVE') binding.write(value)
    }
    unranked ||= gameplayModified()
  },
  activate(boundary: Boundary): void {
    for (const binding of bindings) {
      if (binding.boundary === boundary) binding.write(requested[binding.control.id])
    }
    // Reset ranked eligibility only at a clean new match start.
    unranked = boundary === 'run' ? gameplayModified() : unranked || gameplayModified()
  },
}
