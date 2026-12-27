import * as THREE from 'three'

type Particle = {
  life: number
  max: number
  pos: THREE.Vector3
  vel: THREE.Vector3
  size: number
  color: THREE.Color
  gravity: number
}

const MAX = 480

/** Pooled single-draw-call particle effects for stone landings, skill casts, traps, and victories. */
export class Effects {
  readonly mesh: THREE.InstancedMesh
  private particles: Particle[] = []
  private readonly dummy = new THREE.Object3D()

  constructor() {
    const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false })
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.11, 0), mat, MAX)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.setColorAt(0, new THREE.Color())
  }

  stoneDust(at: THREE.Vector3, isBlack: boolean): void {
    const c = new THREE.Color(isBlack ? '#d6c4a8' : '#fff5e1')
    const n = 10
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.25
      const vel = new THREE.Vector3(Math.cos(a), 0.35 + Math.random() * 0.25, Math.sin(a)).multiplyScalar(1.3 + Math.random() * 0.9)
      this.spawn({ life: 0, max: 0.34 + Math.random() * 0.16, pos: at.clone(), vel, size: 0.55 + Math.random() * 0.35, color: c, gravity: -3.2 })
    }
  }

  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count = 28, speed = 5.2): void {
    const c = new THREE.Color(color)
    for (let i = 0; i < count; i += 1) {
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.95 + 0.2, Math.random() - 0.5).normalize()
      this.spawn({
        life: 0,
        max: 0.55 + Math.random() * 0.4,
        pos: at.clone(),
        vel: dir.multiplyScalar(speed * (0.45 + Math.random() * 0.65)),
        size: 0.65 + Math.random() * 0.75,
        color: c,
        gravity: -8.5,
      })
    }
  }

  ringSwirl(at: THREE.Vector3, color: THREE.ColorRepresentation, count = 24): void {
    const c = new THREE.Color(color)
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2
      const pos = at.clone().add(new THREE.Vector3(Math.cos(a) * 0.45, 0.08, Math.sin(a) * 0.45))
      const vel = new THREE.Vector3(-Math.sin(a) * 2.2, 2.6 + Math.random() * 1.4, Math.cos(a) * 2.2)
      this.spawn({ life: 0, max: 0.65 + Math.random() * 0.25, pos, vel, size: 0.7 + Math.random() * 0.4, color: c, gravity: -2.4 })
    }
  }

  private spawn(p: Particle): void {
    if (this.particles.length >= MAX) this.particles.shift()
    this.particles.push(p)
  }

  update(dt: number): void {
    this.particles = this.particles.filter(p => (p.life += dt) < p.max)
    this.particles.forEach((p, i) => {
      p.vel.y += p.gravity * dt
      p.vel.multiplyScalar(1 - Math.min(0.6, 2.0 * dt))
      p.pos.addScaledVector(p.vel, dt)
      const k = 1 - p.life / p.max
      this.dummy.position.copy(p.pos)
      this.dummy.scale.setScalar(Math.max(0.01, p.size * k))
      this.dummy.rotation.set(p.life * 5.5, p.life * 4.2, 0)
      this.dummy.updateMatrix()
      this.mesh.setMatrixAt(i, this.dummy.matrix)
      this.mesh.setColorAt(i, p.color)
    })
    this.mesh.count = this.particles.length
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  clear(): void {
    this.particles = []
    this.mesh.count = 0
  }
}
