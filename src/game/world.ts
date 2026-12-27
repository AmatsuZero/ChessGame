import * as THREE from 'three'
import type { Assets } from '../engine/assets'
import { PROP_MODELS } from './assets-manifest'
import { CONFIG } from './config'
import {
  BOARD_SIZE,
  cellIndex,
  cellKey,
  getViewerPlayer,
  inBounds,
  RULESETS,
  type Coord,
  type MatchState,
  type PlayerId,
  type RulesetId,
  type TrapKind,
} from './rules'
import {
  BOARD_THEME_PRESETS,
  hexLuminance,
  STONE_FINISH_PBR,
  type BoardThemePresetId,
  type BoardThemeSelection,
  type ResolvedBoardTheme,
} from './themes'

const BOARD_HALF = ((BOARD_SIZE - 1) * CONFIG.board.cellSpacing) / 2 // 4.9
const BOARD_TOP_Y = CONFIG.board.thickness + 0.12 // board rests on short carved feet above table y=0
const BOARD_WIDTH = 11.1

interface StoneAnim {
  mesh: THREE.Mesh
  owner: PlayerId
  r: number
  c: number
  animProgress: number // 0 -> 1 drop/flip transition
  startY: number
  isFlip: boolean
}

/**
 * 3D Skill Gomoku tabletop scene: warm evening tea-house ambiance, high-DPI procedural
 * kaya-wood 15x15 board, biconvex obsidian & ivory stones, hover preview, sealed runes,
 * Yu-Gi-Oh trap slabs, 5-in-a-row golden victory beam, and 4 generated tabletop GLB props.
 */
export class TabletopWorld {
  readonly scene = new THREE.Scene()
  readonly sun: THREE.DirectionalLight
  readonly boardSurfacePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_TOP_Y)
  activeThemeId: BoardThemePresetId | 'custom' = 'kaya_teahouse'
  activeThemeSelection: BoardThemeSelection = 'auto'
  hasCustomImage = false

  private readonly stonesGroup = new THREE.Group()
  private readonly overlaysGroup = new THREE.Group()
  private readonly winGroup = new THREE.Group()
  private readonly propsGroup = new THREE.Group()

  private readonly hemiLight: THREE.HemisphereLight
  private readonly rimLight: THREE.DirectionalLight
  private domeMat!: THREE.ShaderMaterial
  private tableMat!: THREE.MeshStandardMaterial
  private matClothMat!: THREE.MeshStandardMaterial
  private trimMat!: THREE.MeshStandardMaterial
  private footMat!: THREE.MeshStandardMaterial
  private frameMat!: THREE.MeshStandardMaterial
  private boardTopMat!: THREE.MeshStandardMaterial
  private boardSideMat!: THREE.MeshStandardMaterial
  private currentTopTex: THREE.CanvasTexture | null = null
  private currentSideTex: THREE.CanvasTexture | null = null
  private currentTableTex: THREE.CanvasTexture | null = null
  private lanternBaseIntensity = 4.5
  private themeSeq = 0

  private readonly stoneGeo: THREE.LatheGeometry
  private readonly blackStoneMat: THREE.MeshStandardMaterial
  private readonly whiteStoneMat: THREE.MeshStandardMaterial
  private readonly ghostMesh: THREE.Mesh
  private readonly ghostMat: THREE.MeshStandardMaterial
  private readonly ghostRing: THREE.Mesh
  private readonly ghostRingMat: THREE.MeshBasicMaterial
  private readonly aoeGhostRings: THREE.Mesh[] = []
  private readonly lastMoveRing: THREE.Mesh
  private readonly pulseRing: THREE.Mesh
  private readonly pulseRingMat: THREE.MeshBasicMaterial
  private pulseAnim = 1
  private lastHighlightSeq = 0
  private readonly totemRingMat: THREE.MeshStandardMaterial
  private readonly lanternLight: THREE.PointLight

  private stoneMap = new Map<string, StoneAnim>()
  private sealedMeshes = new Map<string, THREE.Group>()
  private shieldMeshes = new Map<string, THREE.Group>()
  private trapMeshes = new Map<string, THREE.Group>()
  private totemPivot: THREE.Object3D | null = null
  private winMeshes: THREE.Object3D[] = []
  private elapsed = 0

  constructor(shadowMapSize: number) {
    this.scene.background = new THREE.Color('#191522')
    this.scene.fog = new THREE.Fog('#191522', 26, 62)

    // Balanced warm tabletop studio lighting (restrained intensity, zero harsh specular blowouts).
    this.hemiLight = new THREE.HemisphereLight('#f6e8d4', '#382c44', 1.14)
    this.scene.add(this.hemiLight)

    this.sun = new THREE.DirectionalLight('#ffefd8', 1.95)
    this.sun.position.set(11, 18, 9)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize)
    const cam = this.sun.shadow.camera
    cam.left = cam.bottom = -13
    cam.right = cam.top = 13
    cam.near = 2
    cam.far = 42
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.025
    this.scene.add(this.sun)

    this.rimLight = new THREE.DirectionalLight('#a6c2f0', 0.55)
    this.rimLight.position.set(-14, 10, -11)
    this.scene.add(this.rimLight)

    this.lanternLight = new THREE.PointLight('#ffc274', 4.6, 16, 1.65)
    this.lanternLight.position.set(-7.1, 2.2, -5.2)
    this.scene.add(this.lanternLight)

    // Biconvex tactile Go stone LatheGeometry
    this.stoneGeo = makeStoneGeometry(0.31, 0.165)
    this.blackStoneMat = new THREE.MeshStandardMaterial({
      color: '#1e212a',
      roughness: 0.36,
      metalness: 0.08,
    })
    this.whiteStoneMat = new THREE.MeshStandardMaterial({
      color: '#f3ede0',
      roughness: 0.38,
      metalness: 0.02,
    })

    // Build table, kaya board, and ambient background
    this.buildBackdrop()
    this.buildTableAndBoard()
    this.applyBoardTheme({
      ...BOARD_THEME_PRESETS.kaya_teahouse,
      selection: 'auto',
      effectiveId: 'kaya_teahouse',
      customImageDataUrl: null,
      imageVeilAlpha: 0,
    })

    // Ruleset accent ring under the totem on back-right corner
    this.totemRingMat = new THREE.MeshStandardMaterial({
      color: '#4fd1a5',
      emissive: '#4fd1a5',
      emissiveIntensity: 1.5,
      roughness: 0.45,
      metalness: 0.1,
    })
    const totemRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.045, 12, 48), this.totemRingMat)
    totemRing.rotation.x = Math.PI / 2
    totemRing.position.set(7.2, 0.06, -5.0)
    this.scene.add(totemRing)

    // Hover preview stone & luminous crosshair ring
    this.ghostMat = new THREE.MeshStandardMaterial({
      color: '#ffd35c',
      transparent: true,
      opacity: 0.52,
      roughness: 0.4,
      metalness: 0.05,
      depthWrite: false,
    })
    this.ghostMesh = new THREE.Mesh(this.stoneGeo, this.ghostMat)
    this.ghostMesh.visible = false

    this.ghostRingMat = new THREE.MeshBasicMaterial({
      color: '#ffd35c',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.33, 32), this.ghostRingMat)
    this.ghostRing.rotation.x = -Math.PI / 2
    this.ghostRing.visible = false

    // Cross-shaped 4 neighbor hover rings for Hearthstone Flamestrike AoE preview
    const aoeRingGeo = new THREE.RingGeometry(0.22, 0.31, 24)
    for (let i = 0; i < 4; i += 1) {
      const ring = new THREE.Mesh(aoeRingGeo, this.ghostRingMat)
      ring.rotation.x = -Math.PI / 2
      ring.visible = false
      this.aoeGhostRings.push(ring)
    }

    // Last-move precision beacon ring
    const lastRingMat = new THREE.MeshStandardMaterial({
      color: '#ffd35c',
      emissive: '#ffb838',
      emissiveIntensity: 1.65,
      roughness: 0.3,
    })
    this.lastMoveRing = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 10, 28), lastRingMat)
    this.lastMoveRing.rotation.x = Math.PI / 2
    this.lastMoveRing.visible = false

    // Expanding action highlight beacon (clearly shows AI move / skill target)
    this.pulseRingMat = new THREE.MeshBasicMaterial({
      color: '#ffd35c',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.34, 36), this.pulseRingMat)
    this.pulseRing.rotation.x = -Math.PI / 2
    this.pulseRing.visible = false

    this.scene.add(
      this.propsGroup,
      this.stonesGroup,
      this.overlaysGroup,
      this.winGroup,
      this.ghostMesh,
      this.ghostRing,
      ...this.aoeGhostRings,
      this.lastMoveRing,
      this.pulseRing,
    )
  }

  /** Preload the 4 generated tabletop GLB props and seat them flush around the board. */
  async loadProps(assets: Assets): Promise<void> {
    const specs: Array<{
      key: keyof typeof PROP_MODELS
      pos: [number, number, number]
      targetWidth: number
      rotY: number
      isTotem?: boolean
    }> = [
      { key: 'bowlBlack', pos: [-7.25, 0.02, 2.0], targetWidth: 2.25, rotY: 0.35 },
      { key: 'bowlWhite', pos: [7.25, 0.02, -2.0], targetWidth: 2.25, rotY: -2.4 },
      { key: 'lantern', pos: [-7.1, 0.02, -5.2], targetWidth: 2.1, rotY: 0.65 },
      { key: 'totem', pos: [7.2, 0.02, -5.0], targetWidth: 2.1, rotY: -0.5, isTotem: true },
    ]

    await Promise.all(
      specs.map(async spec => {
        try {
          const gltf = await assets.gltf(PROP_MODELS[spec.key])
          const root = gltf.scene.clone(true)
          root.traverse(obj => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh
              mesh.castShadow = true
              mesh.receiveShadow = true
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
              for (const m of mats) {
                if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                  const std = m as THREE.MeshStandardMaterial
                  // Clamp roughness upward so Fast-mode textures stay warm and natural, never glossy plastic.
                  std.roughness = Math.max(std.roughness ?? 0.7, 0.58)
                  std.metalness = Math.min(std.metalness ?? 0.1, 0.25)
                }
              }
            }
          })
          // Normalize size and seat bottom cleanly at y = 0
          const box = new THREE.Box3().setFromObject(root)
          const size = box.getSize(new THREE.Vector3())
          const maxHoriz = Math.max(size.x, size.z, 0.001)
          const scale = spec.targetWidth / maxHoriz
          root.scale.setScalar(scale)
          box.setFromObject(root)
          const center = box.getCenter(new THREE.Vector3())
          const holder = new THREE.Group()
          root.position.set(-center.x, -box.min.y, -center.z)
          holder.add(root)
          holder.position.set(spec.pos[0], spec.pos[1], spec.pos[2])
          holder.rotation.y = spec.rotY
          this.propsGroup.add(holder)
          if (spec.isTotem) this.totemPivot = holder
        } catch (err) {
          console.warn(`Optional prop ${spec.key} failed to load, continuing cleanly:`, err)
        }
      }),
    )
  }

  /** Convert `(r, c)` board index to 3D world position on top of the kaya board. */
  cellToWorld(r: number, c: number): THREE.Vector3 {
    return new THREE.Vector3(
      -BOARD_HALF + c * CONFIG.board.cellSpacing,
      BOARD_TOP_Y,
      -BOARD_HALF + r * CONFIG.board.cellSpacing,
    )
  }

  /** Convert a world point on the board plane to the nearest valid `(r, c)` intersection, or null if outside. */
  worldToCell(point: THREE.Vector3): Coord | null {
    const c = Math.round((point.x + BOARD_HALF) / CONFIG.board.cellSpacing)
    const r = Math.round((point.z + BOARD_HALF) / CONFIG.board.cellSpacing)
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) return null
    const exact = this.cellToWorld(r, c)
    if (Math.hypot(point.x - exact.x, point.z - exact.z) > CONFIG.board.cellSpacing * 0.62) return null
    return { r, c }
  }

  setRulesetTheme(ruleset: RulesetId): void {
    const accent = new THREE.Color(RULESETS[ruleset].accentHex)
    this.totemRingMat.color.copy(accent)
    this.totemRingMat.emissive.copy(accent)
  }

  /** Live-switch entire 3D tabletop theme (lighting, dome, table, cloth, frame, stones, and 2048px board texture). */
  applyBoardTheme(resolved: ResolvedBoardTheme): void {
    const seq = ++this.themeSeq
    this.activeThemeId = resolved.effectiveId
    this.activeThemeSelection = resolved.selection
    this.hasCustomImage = Boolean(resolved.customImageDataUrl)

    // 1. Background, fog, and enclosing room dome gradient
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.set(resolved.bgHex)
    } else {
      this.scene.background = new THREE.Color(resolved.bgHex)
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(resolved.bgHex)
    }
    this.domeMat.uniforms.topCol.value.set(resolved.domeTop)
    this.domeMat.uniforms.midCol.value.set(resolved.domeMid)
    this.domeMat.uniforms.botCol.value.set(resolved.domeBot)

    // 2. Scene lights & flickering lantern mood
    this.hemiLight.color.set(resolved.hemiSky)
    this.hemiLight.groundColor.set(resolved.hemiGround)
    this.hemiLight.intensity = resolved.hemiIntensity
    this.sun.color.set(resolved.sunColor)
    this.sun.intensity = resolved.sunIntensity
    this.rimLight.color.set(resolved.rimColor)
    this.rimLight.intensity = resolved.rimIntensity
    this.lanternLight.color.set(resolved.lanternColor)
    this.lanternBaseIntensity = resolved.lanternIntensity
    this.lanternLight.intensity = resolved.lanternIntensity

    // 3. Stones (shared materials update every stone already on the board instantaneously)
    const finish = STONE_FINISH_PBR[resolved.stoneFinish] ?? STONE_FINISH_PBR.matte
    this.blackStoneMat.color.set(resolved.blackStoneColor)
    this.blackStoneMat.emissive.set(resolved.blackStoneEmissive)
    this.blackStoneMat.emissiveIntensity = resolved.blackStoneEmissiveIntensity
    this.blackStoneMat.roughness = finish.blackRoughness
    this.blackStoneMat.metalness = finish.blackMetalness
    this.blackStoneMat.needsUpdate = true

    this.whiteStoneMat.color.set(resolved.whiteStoneColor)
    this.whiteStoneMat.emissive.set(resolved.whiteStoneEmissive)
    this.whiteStoneMat.emissiveIntensity = resolved.whiteStoneEmissiveIntensity
    this.whiteStoneMat.roughness = finish.whiteRoughness
    this.whiteStoneMat.metalness = finish.whiteMetalness
    this.whiteStoneMat.needsUpdate = true

    // 4. Table, mat cloth, trim, frame & carved feet
    this.matClothMat.color.set(resolved.clothColor)
    this.trimMat.color.set(resolved.trimColor)
    this.frameMat.color.set(resolved.frameColor)
    this.footMat.color.set(resolved.footColor)
    this.boardTopMat.roughness = resolved.boardRoughness

    const nextTableTex = makeWoodTexture(resolved.tableBase, resolved.tableDark, resolved.tableLight, 512)
    nextTableTex.wrapS = nextTableTex.wrapT = THREE.RepeatWrapping
    nextTableTex.repeat.set(3, 2)
    this.swapTexture(this.tableMat, 'currentTableTex', nextTableTex)

    const nextSideTex = makeWoodTexture(resolved.sideWoodBase, resolved.sideWoodDark, resolved.sideWoodLight, 512)
    this.swapTexture(this.boardSideMat, 'currentSideTex', nextSideTex)

    // 5. High-DPI 2048x2048 board top texture (procedural or custom uploaded photo + veil + halo grid)
    if (resolved.customImageDataUrl) {
      // Paint procedural fallback immediately so switching feels zero-latency while decoding dataURL
      const fallbackTex = makeBoardTopTexture(resolved, null)
      this.swapTexture(this.boardTopMat, 'currentTopTex', fallbackTex)
      const img = new Image()
      img.onload = () => {
        if (seq !== this.themeSeq) return
        const imgTex = makeBoardTopTexture(resolved, img)
        this.swapTexture(this.boardTopMat, 'currentTopTex', imgTex)
      }
      img.src = resolved.customImageDataUrl
    } else {
      const topTex = makeBoardTopTexture(resolved, null)
      this.swapTexture(this.boardTopMat, 'currentTopTex', topTex)
    }
  }

  private swapTexture(
    mat: THREE.MeshStandardMaterial,
    slot: 'currentTopTex' | 'currentSideTex' | 'currentTableTex',
    nextTex: THREE.CanvasTexture,
  ): void {
    const prev = this[slot]
    mat.map = nextTex
    mat.needsUpdate = true
    this[slot] = nextTex
    if (prev && prev !== nextTex) prev.dispose()
  }

  /** Populate an inviting mid-game showcase formation on the Title screen. */
  showShowcasePattern(): void {
    this.clearMatchVisuals()
    const demo: Array<[number, number, PlayerId]> = [
      [7, 7, 1], [6, 7, 2], [7, 8, 1], [6, 8, 2], [8, 6, 1],
      [8, 8, 2], [6, 6, 1], [5, 5, 2], [7, 6, 1], [7, 9, 2],
      [9, 7, 1], [8, 7, 2], [5, 7, 1], [9, 6, 2],
    ]
    for (const [r, c, owner] of demo) {
      this.spawnStoneVisual(r, c, owner, false)
    }
    const last = this.cellToWorld(9, 7)
    this.lastMoveRing.position.set(last.x, BOARD_TOP_Y + 0.16, last.z)
    this.lastMoveRing.visible = true
  }

  clearMatchVisuals(): void {
    for (const s of this.stoneMap.values()) this.stonesGroup.remove(s.mesh)
    this.stoneMap.clear()
    for (const m of this.sealedMeshes.values()) this.overlaysGroup.remove(m)
    this.sealedMeshes.clear()
    for (const m of this.shieldMeshes.values()) this.overlaysGroup.remove(m)
    this.shieldMeshes.clear()
    for (const m of this.trapMeshes.values()) this.overlaysGroup.remove(m)
    this.trapMeshes.clear()
    for (const w of this.winMeshes) this.winGroup.remove(w)
    this.winMeshes = []
    this.lastMoveRing.visible = false
    this.pulseRing.visible = false
    this.pulseAnim = 1
    this.lastHighlightSeq = 0
    this.ghostMesh.visible = false
    this.ghostRing.visible = false
    for (const r of this.aoeGhostRings) r.visible = false
  }

  /** Synchronize all 3D stones, sealed runes, traps, last-move beacon, and win line with authoritative MatchState. */
  syncFromState(state: MatchState, animateNew = true): void {
    this.setRulesetTheme(state.ruleset)

    // 1. Stones
    const activeKeys = new Set<string>()
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const val = state.board[cellIndex(r, c)]
        if (val === 0) continue
        const key = cellKey(r, c)
        activeKeys.add(key)
        const existing = this.stoneMap.get(key)
        if (!existing) {
          this.spawnStoneVisual(r, c, val, animateNew)
        } else if (existing.owner !== val) {
          // Converted by 力拔山兮 / 变形术 / 死者苏生! Trigger flip animation.
          existing.owner = val
          existing.mesh.material = val === 1 ? this.blackStoneMat : this.whiteStoneMat
          existing.animProgress = animateNew ? 0 : 1
          existing.isFlip = true
        }
      }
    }
    for (const [key, anim] of this.stoneMap.entries()) {
      if (!activeKeys.has(key)) {
        this.stonesGroup.remove(anim.mesh)
        this.stoneMap.delete(key)
      }
    }

    // 2. Sealed cells
    const sealedKeys = new Set(Object.keys(state.sealed))
    for (const key of sealedKeys) {
      if (!this.sealedMeshes.has(key)) {
        const [r, c] = key.split(',').map(Number)
        const marker = this.makeSealedMarker(r, c)
        this.overlaysGroup.add(marker)
        this.sealedMeshes.set(key, marker)
      }
    }
    for (const [key, mesh] of this.sealedMeshes.entries()) {
      if (!sealedKeys.has(key)) {
        this.overlaysGroup.remove(mesh)
        this.sealedMeshes.delete(key)
      }
    }

    // 2b. Divine Shield golden halos (only on cells with active stones)
    const shieldKeys = new Set<string>()
    for (const key of Object.keys(state.shields)) {
      if (state.shields[key] > 0 && activeKeys.has(key)) {
        shieldKeys.add(key)
        if (!this.shieldMeshes.has(key)) {
          const [r, c] = key.split(',').map(Number)
          const aura = this.makeShieldMarker(r, c)
          this.overlaysGroup.add(aura)
          this.shieldMeshes.set(key, aura)
        }
      }
    }
    for (const [key, mesh] of this.shieldMeshes.entries()) {
      if (!shieldKeys.has(key)) {
        this.overlaysGroup.remove(mesh)
        this.shieldMeshes.delete(key)
      }
    }

    // 3. Yu-Gi-Oh Traps (viewer-consistent: never leak opponent's hidden face-down traps!)
    const viewer = getViewerPlayer(state)
    const visibleTraps = state.traps.filter(t => t.owner === viewer)
    const trapKeys = new Set(visibleTraps.map(t => `${t.r},${t.c}:${t.owner}:${t.kind}`))
    for (const t of visibleTraps) {
      const k = `${t.r},${t.c}:${t.owner}:${t.kind}`
      if (!this.trapMeshes.has(k)) {
        const slab = this.makeTrapMarker(t.r, t.c, t.owner, t.kind)
        this.overlaysGroup.add(slab)
        this.trapMeshes.set(k, slab)
      }
    }
    for (const [key, mesh] of this.trapMeshes.entries()) {
      if (!trapKeys.has(key)) {
        this.overlaysGroup.remove(mesh)
        this.trapMeshes.delete(key)
      }
    }

    // 4. Last move marker
    if (state.lastMove && state.board[cellIndex(state.lastMove.r, state.lastMove.c)] !== 0) {
      const p = this.cellToWorld(state.lastMove.r, state.lastMove.c)
      this.lastMoveRing.position.set(p.x, BOARD_TOP_Y + 0.175, p.z)
      this.lastMoveRing.visible = true
    } else {
      this.lastMoveRing.visible = false
    }

    // 4b. Trigger expanding pulse beacon on newly recorded highlight (helps track AI moves & spells)
    if (animateNew && state.lastActionHighlight && state.lastActionHighlight.seq !== this.lastHighlightSeq) {
      this.lastHighlightSeq = state.lastActionHighlight.seq
      const hp = this.cellToWorld(state.lastActionHighlight.coord.r, state.lastActionHighlight.coord.c)
      this.pulseRing.position.set(hp.x, BOARD_TOP_Y + 0.025, hp.z)
      const col =
        state.lastActionHighlight.kind === 'aoe'
          ? '#ff7847'
          : state.lastActionHighlight.kind === 'trap'
            ? '#d946ef'
            : state.lastActionHighlight.kind === 'skill'
              ? '#6ee7ff'
              : '#ffd35c'
      this.pulseRingMat.color.set(col)
      this.pulseRing.visible = true
      this.pulseAnim = 0
    } else if (!state.lastActionHighlight) {
      this.lastHighlightSeq = 0
    }

    // 5. Win line golden energy beam
    if (state.phase === 'won' && state.winLine.length >= 5) {
      if (this.winMeshes.length === 0) this.buildWinBeam(state.winLine)
    } else if (this.winMeshes.length > 0) {
      for (const w of this.winMeshes) this.winGroup.remove(w)
      this.winMeshes = []
    }
  }

  setHover(
    coord: Coord | null,
    currentPlayer: PlayerId,
    mode: 'place' | 'capture' | 'seal' | 'trap' | 'shield' | 'aoe' | 'invalid',
  ): void {
    if (!coord) {
      this.ghostMesh.visible = false
      this.ghostRing.visible = false
      for (const r of this.aoeGhostRings) r.visible = false
      return
    }
    const p = this.cellToWorld(coord.r, coord.c)
    this.ghostRing.position.set(p.x, BOARD_TOP_Y + 0.012, p.z)
    this.ghostRing.visible = true
    for (const r of this.aoeGhostRings) r.visible = false

    if (mode === 'place') {
      this.ghostMesh.visible = true
      this.ghostMesh.position.set(p.x, BOARD_TOP_Y + 0.04, p.z)
      this.ghostMat.color.set(currentPlayer === 1 ? '#303647' : '#f7f1e3')
      this.ghostMat.opacity = 0.56
      this.ghostRingMat.color.set('#ffd35c')
    } else if (mode === 'capture') {
      this.ghostMesh.visible = false
      this.ghostRingMat.color.set('#ff9b42')
    } else if (mode === 'seal') {
      this.ghostMesh.visible = false
      this.ghostRingMat.color.set('#6ee7ff')
    } else if (mode === 'trap') {
      this.ghostMesh.visible = false
      this.ghostRingMat.color.set('#c490ff')
    } else if (mode === 'shield') {
      this.ghostMesh.visible = false
      this.ghostRingMat.color.set('#ffe27a')
    } else if (mode === 'aoe') {
      this.ghostMesh.visible = false
      this.ghostRingMat.color.set('#ff7a3d')
      const dirs: ReadonlyArray<[number, number]> = [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]
      dirs.forEach(([dr, dc], idx) => {
        const nr = coord.r + dr
        const nc = coord.c + dc
        const ring = this.aoeGhostRings[idx]
        if (inBounds(nr, nc)) {
          const np = this.cellToWorld(nr, nc)
          ring.position.set(np.x, BOARD_TOP_Y + 0.012, np.z)
          ring.visible = true
        }
      })
    } else {
      this.ghostMesh.visible = false
      this.ghostRingMat.color.set('#ff5c77')
    }
  }

  update(dt: number): void {
    this.elapsed += dt

    // Subtle living animations on stones (drop arc & flip)
    for (const s of this.stoneMap.values()) {
      if (s.animProgress < 1) {
        s.animProgress = Math.min(1, s.animProgress + dt * (s.isFlip ? 3.2 : 5.4))
        const t = s.animProgress
        const ease = 1 - Math.pow(1 - t, 3)
        if (s.isFlip) {
          s.mesh.position.y = BOARD_TOP_Y + Math.sin(t * Math.PI) * 0.85
          s.mesh.rotation.x = t * Math.PI * 2
          s.mesh.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.16)
        } else {
          s.mesh.position.y = THREE.MathUtils.lerp(s.startY, BOARD_TOP_Y, ease)
          const squash = t > 0.82 ? Math.sin(((t - 0.82) / 0.18) * Math.PI) * 0.08 : 0
          s.mesh.scale.set(1 + squash, 1 - squash * 1.4, 1 + squash)
        }
        if (s.animProgress >= 1) {
          s.mesh.position.y = BOARD_TOP_Y
          s.mesh.rotation.set(0, 0, 0)
          s.mesh.scale.setScalar(1)
        }
      }
    }

    // Gentle hover pulse
    if (this.ghostRing.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 6) * 0.07
      this.ghostRing.scale.setScalar(pulse)
    }

    // Last move ring gentle shimmer
    if (this.lastMoveRing.visible) {
      this.lastMoveRing.position.y = BOARD_TOP_Y + 0.175 + Math.sin(this.elapsed * 4.5) * 0.015
    }

    // Expanding pulse beacon animation for recent move/skill highlight
    if (this.pulseAnim < 1 && this.pulseRing.visible) {
      this.pulseAnim = Math.min(1, this.pulseAnim + dt * 1.45)
      const scale = 1 + this.pulseAnim * 2.15
      this.pulseRing.scale.setScalar(scale)
      this.pulseRingMat.opacity = (1 - this.pulseAnim) * 0.85
      if (this.pulseAnim >= 1) this.pulseRing.visible = false
    }

    // Rotate sealed runes & trap slabs subtly
    for (const seal of this.sealedMeshes.values()) {
      seal.rotation.y += dt * 0.7
    }
    for (const shield of this.shieldMeshes.values()) {
      shield.rotation.y -= dt * 1.15
      shield.position.y = BOARD_TOP_Y + 0.08 + Math.sin(this.elapsed * 3.8 + shield.position.x) * 0.02
    }
    for (const trap of this.trapMeshes.values()) {
      trap.rotation.y = Math.sin(this.elapsed * 2.2 + trap.position.x) * 0.25
      trap.position.y = BOARD_TOP_Y + 0.14 + Math.sin(this.elapsed * 3.4 + trap.position.z) * 0.03
    }

    // Warm candlelight flicker on pavilion lantern + gentle rotation on arcane ruleset totem
    this.lanternLight.intensity =
      this.lanternBaseIntensity + Math.sin(this.elapsed * 5.2) * 0.28 + Math.sin(this.elapsed * 11.3) * 0.11
    if (this.totemPivot) {
      this.totemPivot.rotation.y += dt * 0.28
    }
  }

  private spawnStoneVisual(r: number, c: number, owner: PlayerId, animate: boolean): void {
    const mesh = new THREE.Mesh(this.stoneGeo, owner === 1 ? this.blackStoneMat : this.whiteStoneMat)
    const p = this.cellToWorld(r, c)
    const startY = BOARD_TOP_Y + (animate ? CONFIG.board.dropHeight : 0)
    mesh.position.set(p.x, startY, p.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.stonesGroup.add(mesh)
    this.stoneMap.set(cellKey(r, c), {
      mesh,
      owner,
      r,
      c,
      animProgress: animate ? 0 : 1,
      startY,
      isFlip: false,
    })
  }

  private makeSealedMarker(r: number, c: number): THREE.Group {
    const g = new THREE.Group()
    const p = this.cellToWorld(r, c)
    g.position.set(p.x, BOARD_TOP_Y + 0.03, p.z)
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#6ee7ff',
      emissive: '#38bdf8',
      emissiveIntensity: 1.5,
      roughness: 0.35,
    })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.032, 8, 6), ringMat)
    ring.rotation.x = Math.PI / 2
    const barGeo = new THREE.BoxGeometry(0.46, 0.03, 0.055)
    const bar1 = new THREE.Mesh(barGeo, ringMat)
    bar1.rotation.y = Math.PI / 4
    const bar2 = new THREE.Mesh(barGeo, ringMat)
    bar2.rotation.y = -Math.PI / 4
    g.add(ring, bar1, bar2)
    return g
  }

  private makeShieldMarker(r: number, c: number): THREE.Group {
    const g = new THREE.Group()
    const p = this.cellToWorld(r, c)
    g.position.set(p.x, BOARD_TOP_Y + 0.08, p.z)
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#ffe88a',
      emissive: '#f5b72b',
      emissiveIntensity: 1.65,
      roughness: 0.25,
      metalness: 0.2,
    })
    const outer = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.028, 10, 28), ringMat)
    outer.rotation.x = Math.PI / 2
    const domeMat = new THREE.MeshBasicMaterial({
      color: '#ffd866',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat)
    dome.position.y = -0.05
    g.add(outer, dome)
    return g
  }

  private makeTrapMarker(r: number, c: number, owner: PlayerId, kind: TrapKind): THREE.Group {
    const g = new THREE.Group()
    const p = this.cellToWorld(r, c)
    g.position.set(p.x, BOARD_TOP_Y + 0.14, p.z)
    const isMind = kind === 'mind_control'
    const baseMat = new THREE.MeshStandardMaterial({
      color: isMind ? '#5a1b3d' : owner === 1 ? '#3b2459' : '#5e3c23',
      roughness: 0.55,
      metalness: 0.15,
    })
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.48), baseMat)
    card.castShadow = true
    const glyphMat = new THREE.MeshStandardMaterial({
      color: isMind ? '#ff8ad4' : '#d8b4fe',
      emissive: isMind ? '#ec4899' : '#a855f7',
      emissiveIntensity: 1.55,
      roughness: 0.35,
    })
    const glyph = new THREE.Mesh(
      isMind ? new THREE.OctahedronGeometry(0.11, 0) : new THREE.TorusGeometry(0.11, 0.018, 8, 16),
      glyphMat,
    )
    if (!isMind) glyph.rotation.x = Math.PI / 2
    glyph.position.y = isMind ? 0.08 : 0.024
    g.add(card, glyph)
    return g
  }

  private buildWinBeam(winLine: Coord[]): void {
    const first = this.cellToWorld(winLine[0].r, winLine[0].c)
    const last = this.cellToWorld(winLine[winLine.length - 1].r, winLine[winLine.length - 1].c)
    const beamMat = new THREE.MeshStandardMaterial({
      color: '#ffe885',
      emissive: '#ffb72b',
      emissiveIntensity: 2.2,
      roughness: 0.25,
    })

    const delta = new THREE.Vector3().subVectors(last, first)
    const len = delta.length()
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, len + 0.3, 12), beamMat)
    beam.position.copy(first).addScaledVector(delta, 0.5)
    beam.position.y = BOARD_TOP_Y + 0.26
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize())
    this.winGroup.add(beam)
    this.winMeshes.push(beam)

    for (const pt of winLine) {
      const p = this.cellToWorld(pt.r, pt.c)
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.036, 10, 28), beamMat)
      halo.rotation.x = Math.PI / 2
      halo.position.set(p.x, BOARD_TOP_Y + 0.04, p.z)
      this.winGroup.add(halo)
      this.winMeshes.push(halo)
    }
  }

  private buildBackdrop(): void {
    // Subtle dark tea-pavilion warm room dome so camera orbits feel enclosed and atmospheric
    const domeGeo = new THREE.SphereGeometry(52, 24, 16)
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topCol: { value: new THREE.Color('#14111d') },
        midCol: { value: new THREE.Color('#271e2d') },
        botCol: { value: new THREE.Color('#161119') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topCol;
        uniform vec3 midCol;
        uniform vec3 botCol;
        varying vec3 vPos;
        void main() {
          float y = vPos.y;
          vec3 col = y >= 0.0 ? mix(midCol, topCol, pow(y, 0.65)) : mix(midCol, botCol, pow(-y, 0.6));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    })
    this.scene.add(new THREE.Mesh(domeGeo, this.domeMat))
  }

  private buildTableAndBoard(): void {
    // Wide dark walnut desk surface (matte wood roughness = 0.80)
    this.tableMat = new THREE.MeshStandardMaterial({
      roughness: 0.82,
      metalness: 0.04,
    })
    const table = new THREE.Mesh(new THREE.BoxGeometry(28, 1.2, 20), this.tableMat)
    table.position.set(0, -0.6, 0)
    table.receiveShadow = true
    this.scene.add(table)

    // Subtle inlaid golden table trim rectangle
    this.trimMat = new THREE.MeshStandardMaterial({ color: '#9c7840', roughness: 0.58, metalness: 0.22 })
    this.matClothMat = new THREE.MeshStandardMaterial({ color: '#2b2434', roughness: 0.94, metalness: 0 })
    const matCloth = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.04, 13.2), this.matClothMat)
    matCloth.position.set(0, 0.02, 0)
    matCloth.receiveShadow = true
    this.scene.add(matCloth)

    const clothBorder = new THREE.Mesh(new THREE.BoxGeometry(13.38, 0.03, 13.38), this.trimMat)
    clothBorder.position.set(0, 0.015, 0)
    clothBorder.receiveShadow = true
    this.scene.add(clothBorder)

    // Four carved corner feet elevating the kaya Go board cleanly
    this.footMat = new THREE.MeshStandardMaterial({ color: '#3b2418', roughness: 0.72, metalness: 0.05 })
    const footGeo = new THREE.CylinderGeometry(0.45, 0.34, 0.16, 12)
    for (const sx of [-4.6, 4.6]) {
      for (const sz of [-4.6, 4.6]) {
        const foot = new THREE.Mesh(footGeo, this.footMat)
        foot.position.set(sx, 0.08, sz)
        foot.castShadow = true
        foot.receiveShadow = true
        this.scene.add(foot)
      }
    }

    // Outer mahogany frame bevel around the kaya wood board
    this.frameMat = new THREE.MeshStandardMaterial({ color: '#5b3922', roughness: 0.66, metalness: 0.08 })
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_WIDTH + 0.44, CONFIG.board.thickness - 0.04, BOARD_WIDTH + 0.44),
      this.frameMat,
    )
    frame.position.set(0, 0.12 + (CONFIG.board.thickness - 0.04) / 2, 0)
    frame.castShadow = true
    frame.receiveShadow = true
    this.scene.add(frame)

    // Kaya wood 15x15 Go board top slab with high-DPI procedural wood grain + grid + star points
    this.boardSideMat = new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.04 })
    this.boardTopMat = new THREE.MeshStandardMaterial({ roughness: 0.56, metalness: 0.03 })
    const boardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_WIDTH, CONFIG.board.thickness, BOARD_WIDTH),
      [this.boardSideMat, this.boardSideMat, this.boardTopMat, this.boardSideMat, this.boardSideMat, this.boardSideMat],
    )
    boardMesh.position.set(0, 0.12 + CONFIG.board.thickness / 2, 0)
    boardMesh.castShadow = true
    boardMesh.receiveShadow = true
    this.scene.add(boardMesh)
  }
}

/** Smooth biconvex Go stone lathe profile (flat-ish underside so stones sit solidly on the grid). */
function makeStoneGeometry(radius: number, height: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = []
  const steps = 16
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps // 0 = bottom center, 1 = top center
    const angle = -Math.PI / 2 + t * Math.PI
    const r = Math.cos(angle) * radius
    const y = (Math.sin(angle) * 0.5 + 0.5) * height
    // Flatten underside slightly so stone seats firmly without floating
    const seatedY = t < 0.35 ? y * 0.68 : y
    pts.push(new THREE.Vector2(Math.max(0.001, r), seatedY))
  }
  const geo = new THREE.LatheGeometry(pts, 28)
  geo.computeVertexNormals()
  return geo
}

/** Procedural organic wood-grain texture (no external texture dependency, always sharp). */
function makeWoodTexture(base: string, dark: string, light: string, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)

  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.045) * 0.5 + Math.sin(y * 0.13) * 0.35 + Math.sin(y * 0.017) * 0.25
    ctx.fillStyle = wave > 0 ? light : dark
    ctx.globalAlpha = 0.05 + Math.abs(wave) * 0.06
    ctx.fillRect(0, y, size, 2)
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** High-DPI 2048x2048 kaya-wood 15x15 Go board top texture with grid, 9 star points, and subtle coordinates. */
function makeBoardTopTexture(theme: ResolvedBoardTheme, customImg: HTMLImageElement | null): THREE.CanvasTexture {
  const S = 2048
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d')!
  const darkTheme = hexLuminance(theme.boardColor) < 0.3
  const gridLum = hexLuminance(theme.gridColor)
  const haloColor = gridLum > 0.48 ? 'rgba(10, 8, 18, 0.72)' : 'rgba(255, 250, 240, 0.68)'
  const useHalo = Boolean(customImg)

  // 1. Base surface: uploaded photo + contrast veil, or bespoke procedural material
  if (customImg) {
    ctx.drawImage(customImg, 0, 0, S, S)
    if (theme.imageVeilAlpha > 0.005) {
      ctx.save()
      ctx.globalAlpha = theme.imageVeilAlpha
      ctx.fillStyle = theme.boardColor
      ctx.fillRect(0, 0, S, S)
      ctx.restore()
    }
  } else if (theme.pattern === 'jade_paper') {
    const grad = ctx.createLinearGradient(0, 0, S, S)
    grad.addColorStop(0, theme.boardAccentLight)
    grad.addColorStop(0.55, theme.boardColor)
    grad.addColorStop(1, theme.boardAccentDark)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, S, S)

    // Delicate marble/xuan-paper fibrous veins
    ctx.save()
    for (let i = 0; i < 160; i += 1) {
      const x0 = ((i * 197) % S)
      const y0 = ((i * 313) % S)
      const r = 90 + (i % 6) * 55
      const g = ctx.createRadialGradient(x0, y0, 10, x0, y0, r)
      g.addColorStop(0, i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(42,74,78,0.055)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(x0 - r, y0 - r, r * 2, r * 2)
    }
    // Subtle Song-dynasty ink-wash misty mountain silhouettes in bottom-right & top-left margins
    ctx.globalAlpha = 0.09
    ctx.fillStyle = theme.gridColor
    ctx.beginPath()
    ctx.moveTo(0, S * 0.24)
    ctx.quadraticCurveTo(S * 0.12, S * 0.08, S * 0.27, S * 0.17)
    ctx.quadraticCurveTo(S * 0.38, S * 0.06, S * 0.54, 0)
    ctx.lineTo(0, 0)
    ctx.closePath()
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(S, S * 0.72)
    ctx.quadraticCurveTo(S * 0.84, S * 0.86, S * 0.68, S * 0.82)
    ctx.quadraticCurveTo(S * 0.56, S * 0.94, S * 0.42, S)
    ctx.lineTo(S, S)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  } else if (theme.pattern === 'obsidian') {
    const grad = ctx.createRadialGradient(S / 2, S / 2, S * 0.08, S / 2, S / 2, S * 0.78)
    grad.addColorStop(0, theme.boardAccentLight)
    grad.addColorStop(0.55, theme.boardColor)
    grad.addColorStop(1, theme.boardAccentDark)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, S, S)

    // Diagonal obsidian mineral sheen & carved stone texture
    ctx.save()
    for (let i = 0; i < 240; i += 1) {
      const offset = (i / 240) * S * 2 - S * 0.5
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(183, 148, 255, 0.055)' : 'rgba(8, 6, 18, 0.16)'
      ctx.lineWidth = 2 + (i % 5)
      ctx.beginPath()
      ctx.moveTo(offset, 0)
      ctx.lineTo(offset + S * 0.65, S)
      ctx.stroke()
    }
    ctx.restore()
  } else if (theme.pattern === 'matte') {
    const grad = ctx.createRadialGradient(S / 2, S / 2, S * 0.15, S / 2, S / 2, S * 0.75)
    grad.addColorStop(0, theme.boardAccentLight)
    grad.addColorStop(0.6, theme.boardColor)
    grad.addColorStop(1, theme.boardAccentDark)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, S, S)
  } else {
    // Organic wood grain (Kaya wood / Tavern Oak)
    const grad = ctx.createLinearGradient(0, 0, S, S)
    grad.addColorStop(0, theme.boardAccentLight)
    grad.addColorStop(0.5, theme.boardColor)
    grad.addColorStop(1, theme.boardAccentDark)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, S, S)

    ctx.save()
    for (let i = 0; i < 420; i += 1) {
      const y = (i / 420) * S
      const drift = Math.sin(i * 0.09) * 14
      ctx.strokeStyle = i % 3 === 0 ? theme.boardAccentDark : theme.boardAccentLight
      ctx.globalAlpha = i % 3 === 0 ? 0.12 : 0.1
      ctx.lineWidth = 2 + (i % 4)
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(S * 0.33, y + drift, S * 0.66, y - drift, S, y + drift * 0.4)
      ctx.stroke()
    }
    // Tavern hearth oak plank seams
    if (theme.tavernPlanks) {
      ctx.globalAlpha = 0.24
      ctx.strokeStyle = '#2a1207'
      ctx.lineWidth = 5
      for (let p = 1; p < 5; p += 1) {
        const py = (p / 5) * S
        ctx.beginPath()
        ctx.moveTo(0, py)
        ctx.lineTo(S, py)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  // Soft edge vignette so the center grid pops cleanly
  const vig = ctx.createRadialGradient(S / 2, S / 2, S * 0.25, S / 2, S / 2, S * 0.72)
  vig.addColorStop(0, darkTheme ? 'rgba(180, 165, 255, 0.05)' : 'rgba(255, 244, 218, 0.07)')
  vig.addColorStop(1, darkTheme ? 'rgba(5, 4, 14, 0.34)' : 'rgba(52, 34, 18, 0.18)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, S, S)

  // Exact mapping from world BOARD_WIDTH (11.1) and BOARD_HALF (4.9) to canvas pixels
  const pxPerUnit = S / BOARD_WIDTH
  const margin = (BOARD_WIDTH / 2 - BOARD_HALF) * pxPerUnit
  const step = CONFIG.board.cellSpacing * pxPerUnit

  // Optional subtle center rune ring for Duel Obsidian arena
  if (theme.obsidianRunes && !customImg) {
    ctx.save()
    ctx.strokeStyle = theme.gridColor
    ctx.globalAlpha = 0.18
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(S / 2, S / 2, step * 3.15, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([18, 16])
    ctx.beginPath()
    ctx.arc(S / 2, S / 2, step * 3.45, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // Decorative outer border + tavern brass corner brackets
  ctx.save()
  ctx.strokeStyle = theme.borderAccent
  ctx.globalAlpha = darkTheme ? 0.55 : 0.38
  ctx.lineWidth = 4
  ctx.strokeRect(margin - 36, margin - 36, S - (margin - 36) * 2, S - (margin - 36) * 2)
  if (theme.tavernPlanks && !customImg) {
    ctx.globalAlpha = 0.78
    ctx.strokeStyle = '#e5b358'
    ctx.lineWidth = 8
    const b = margin - 46
    const len = 110
    for (const [cx, cy, dx, dy] of [
      [b, b, 1, 1],
      [S - b, b, -1, 1],
      [b, S - b, 1, -1],
      [S - b, S - b, -1, -1],
    ]) {
      ctx.beginPath()
      ctx.moveTo(cx + dx * len, cy)
      ctx.lineTo(cx, cy)
      ctx.lineTo(cx, cy + dy * len)
      ctx.stroke()
    }
  }
  ctx.restore()

  // Crisp 15x15 grid lines (with subtle contrast halo when drawn over custom user photos)
  const strokeGridLine = (x1: number, y1: number, x2: number, y2: number, width: number) => {
    if (useHalo) {
      ctx.strokeStyle = haloColor
      ctx.lineWidth = width + 4
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    if (theme.obsidianRunes && !useHalo) {
      ctx.save()
      ctx.shadowColor = theme.gridColor
      ctx.shadowBlur = 10
      ctx.strokeStyle = theme.gridColor
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
      ctx.restore()
      return
    }
    ctx.strokeStyle = theme.gridColor
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }

  for (let i = 0; i < BOARD_SIZE; i += 1) {
    const pos = margin + i * step
    const outer = i === 0 || i === BOARD_SIZE - 1
    const lw = outer ? 6.5 : 3.8
    strokeGridLine(margin, pos, S - margin, pos, lw)
    strokeGridLine(pos, margin, pos, S - margin, lw)
  }

  // 9 classic Go star points (天元 & 八星位)
  const stars = [3, 7, 11]
  for (const r of stars) {
    for (const c of stars) {
      const cx = margin + c * step
      const cy = margin + r * step
      const rad = r === 7 && c === 7 ? 15 : 11.5
      ctx.save()
      if (theme.starGlow) {
        ctx.shadowColor = theme.starGlow
        ctx.shadowBlur = 16
      }
      if (theme.obsidianRunes && !useHalo) {
        ctx.fillStyle = theme.starColor
        ctx.beginPath()
        ctx.moveTo(cx, cy - rad * 1.25)
        ctx.lineTo(cx + rad * 1.25, cy)
        ctx.lineTo(cx, cy + rad * 1.25)
        ctx.lineTo(cx - rad * 1.25, cy)
        ctx.closePath()
        ctx.fill()
      } else {
        if (useHalo) {
          ctx.fillStyle = haloColor
          ctx.beginPath()
          ctx.arc(cx, cy, rad + 3, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = theme.starColor
        ctx.beginPath()
        ctx.arc(cx, cy, rad, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  // Crisp coordinate labels A–O and 1–15 along the margin
  ctx.save()
  ctx.font = 'bold 28px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const drawCoord = (txt: string, x: number, y: number) => {
    if (useHalo) {
      ctx.strokeStyle = haloColor
      ctx.lineWidth = 6
      ctx.lineJoin = 'round'
      ctx.strokeText(txt, x, y)
    }
    ctx.fillStyle = theme.coordColor
    ctx.globalAlpha = useHalo ? 0.95 : darkTheme ? 0.85 : 0.72
    ctx.fillText(txt, x, y)
  }
  for (let i = 0; i < BOARD_SIZE; i += 1) {
    const pos = margin + i * step
    const letter = String.fromCharCode(65 + i)
    const num = String(BOARD_SIZE - i)
    drawCoord(letter, pos, S - margin * 0.42)
    drawCoord(letter, pos, margin * 0.42)
    drawCoord(num, margin * 0.42, pos)
    drawCoord(num, S - margin * 0.42, pos)
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}
