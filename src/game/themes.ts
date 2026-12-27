import type { RulesetId } from './rules'

export type BoardThemePresetId = 'kaya_teahouse' | 'jade_ink' | 'tavern_hearth' | 'duel_obsidian'
export type BoardThemeSelection = 'auto' | BoardThemePresetId | 'custom'
export type CustomSurfacePattern = 'wood' | 'jade_paper' | 'obsidian' | 'matte'
export type StoneFinish = 'matte' | 'jade' | 'glossy' | 'metallic'

export interface CustomBoardConfig {
  baseTheme: BoardThemePresetId
  pattern: CustomSurfacePattern
  boardColor: string
  gridColor: string
  frameColor: string
  blackStoneColor: string
  whiteStoneColor: string
  stoneFinish: StoneFinish
  /** 0 ~ 0.7 translucent veil over uploaded image to guarantee crisp grid readability. */
  imageVeilAlpha: number
}

export interface BoardThemePreset {
  readonly id: BoardThemePresetId
  readonly name: string
  readonly shortName: string
  readonly swatchA: string
  readonly swatchB: string
  readonly pattern: CustomSurfacePattern
  readonly boardColor: string
  readonly boardAccentDark: string
  readonly boardAccentLight: string
  readonly sideWoodBase: string
  readonly sideWoodDark: string
  readonly sideWoodLight: string
  readonly gridColor: string
  readonly coordColor: string
  readonly starColor: string
  readonly starGlow?: string
  readonly borderAccent: string
  readonly frameColor: string
  readonly footColor: string
  readonly tableBase: string
  readonly tableDark: string
  readonly tableLight: string
  readonly clothColor: string
  readonly trimColor: string
  readonly blackStoneColor: string
  readonly blackStoneEmissive: string
  readonly blackStoneEmissiveIntensity: number
  readonly whiteStoneColor: string
  readonly whiteStoneEmissive: string
  readonly whiteStoneEmissiveIntensity: number
  readonly stoneFinish: StoneFinish
  readonly bgHex: string
  readonly domeTop: string
  readonly domeMid: string
  readonly domeBot: string
  readonly hemiSky: string
  readonly hemiGround: string
  readonly hemiIntensity: number
  readonly sunColor: string
  readonly sunIntensity: number
  readonly rimColor: string
  readonly rimIntensity: number
  readonly lanternColor: string
  readonly lanternIntensity: number
  readonly boardRoughness: number
  readonly tavernPlanks?: boolean
  readonly obsidianRunes?: boolean
}

export interface ResolvedBoardTheme extends BoardThemePreset {
  readonly selection: BoardThemeSelection
  readonly effectiveId: BoardThemePresetId | 'custom'
  readonly customImageDataUrl: string | null
  readonly imageVeilAlpha: number
}

export const CUSTOM_BOARD_IMAGE_KEY = 'gomoku3d.customBoardImage.v1'

export const RULESET_DEFAULT_THEME: Record<RulesetId, BoardThemePresetId> = {
  classic_skill: 'kaya_teahouse',
  hearthstone: 'tavern_hearth',
  yugioh: 'duel_obsidian',
}

export const STONE_FINISH_PBR: Record<
  StoneFinish,
  { blackRoughness: number; blackMetalness: number; whiteRoughness: number; whiteMetalness: number }
> = {
  matte: { blackRoughness: 0.42, blackMetalness: 0.06, whiteRoughness: 0.44, whiteMetalness: 0.02 },
  jade: { blackRoughness: 0.24, blackMetalness: 0.08, whiteRoughness: 0.22, whiteMetalness: 0.04 },
  glossy: { blackRoughness: 0.16, blackMetalness: 0.14, whiteRoughness: 0.18, whiteMetalness: 0.06 },
  metallic: { blackRoughness: 0.28, blackMetalness: 0.48, whiteRoughness: 0.26, whiteMetalness: 0.34 },
}

export const BOARD_THEME_PRESETS: Record<BoardThemePresetId, BoardThemePreset> = {
  kaya_teahouse: {
    id: 'kaya_teahouse',
    name: '古韵榧木 · 茶亭',
    shortName: '古韵榧木',
    swatchA: '#d8a25b',
    swatchB: '#3b2418',
    pattern: 'wood',
    boardColor: '#d5a05a',
    boardAccentDark: '#825222',
    boardAccentLight: '#ffe4ae',
    sideWoodBase: '#c89352',
    sideWoodDark: '#a87439',
    sideWoodLight: '#dcae6c',
    gridColor: '#3d2410',
    coordColor: '#462810',
    starColor: '#2d190a',
    borderAccent: '#4e2e12',
    frameColor: '#5b3922',
    footColor: '#3b2418',
    tableBase: '#3a2921',
    tableDark: '#2c1e18',
    tableLight: '#4a3529',
    clothColor: '#2b2434',
    trimColor: '#9c7840',
    blackStoneColor: '#1e212a',
    blackStoneEmissive: '#000000',
    blackStoneEmissiveIntensity: 0,
    whiteStoneColor: '#f3ede0',
    whiteStoneEmissive: '#000000',
    whiteStoneEmissiveIntensity: 0,
    stoneFinish: 'matte',
    bgHex: '#191522',
    domeTop: '#14111d',
    domeMid: '#271e2d',
    domeBot: '#161119',
    hemiSky: '#f6e8d4',
    hemiGround: '#382c44',
    hemiIntensity: 1.14,
    sunColor: '#ffefd8',
    sunIntensity: 1.95,
    rimColor: '#a6c2f0',
    rimIntensity: 0.55,
    lanternColor: '#ffc274',
    lanternIntensity: 4.5,
    boardRoughness: 0.56,
  },
  jade_ink: {
    id: 'jade_ink',
    name: '水墨青玉 · 雅案',
    shortName: '水墨青玉',
    swatchA: '#bfd4cb',
    swatchB: '#28454b',
    pattern: 'jade_paper',
    boardColor: '#c3d5cd',
    boardAccentDark: '#69857e',
    boardAccentLight: '#e4eee8',
    sideWoodBase: '#8ca19b',
    sideWoodDark: '#647974',
    sideWoodLight: '#b3c6bf',
    gridColor: '#223338',
    coordColor: '#2f494f',
    starColor: '#172529',
    borderAccent: '#3c5c63',
    frameColor: '#2e454b',
    footColor: '#1f3136',
    tableBase: '#233138',
    tableDark: '#192328',
    tableLight: '#31444c',
    clothColor: '#1c333b',
    trimColor: '#8ebfb3',
    blackStoneColor: '#1a242b',
    blackStoneEmissive: '#0c1c24',
    blackStoneEmissiveIntensity: 0.14,
    whiteStoneColor: '#fcf8ee',
    whiteStoneEmissive: '#383024',
    whiteStoneEmissiveIntensity: 0.06,
    stoneFinish: 'jade',
    bgHex: '#101d24',
    domeTop: '#0d1921',
    domeMid: '#1d323c',
    domeBot: '#0f1b22',
    hemiSky: '#e4f2f7',
    hemiGround: '#243a42',
    hemiIntensity: 1.18,
    sunColor: '#edf6ff',
    sunIntensity: 1.82,
    rimColor: '#80d6cb',
    rimIntensity: 0.65,
    lanternColor: '#9ce6d8',
    lanternIntensity: 4.1,
    boardRoughness: 0.62,
  },
  tavern_hearth: {
    id: 'tavern_hearth',
    name: '炉火酒馆 · 橡木',
    shortName: '炉火酒馆',
    swatchA: '#b96d38',
    swatchB: '#6d1f2a',
    pattern: 'wood',
    boardColor: '#bd773e',
    boardAccentDark: '#693613',
    boardAccentLight: '#f0b673',
    sideWoodBase: '#8f5226',
    sideWoodDark: '#6b3b18',
    sideWoodLight: '#b4713c',
    gridColor: '#2e1608',
    coordColor: '#f6d495',
    starColor: '#f7c55c',
    starGlow: '#ff9c38',
    borderAccent: '#d49a42',
    frameColor: '#4a2414',
    footColor: '#2f160c',
    tableBase: '#3c2119',
    tableDark: '#2b1610',
    tableLight: '#523024',
    clothColor: '#561b24',
    trimColor: '#d9a44b',
    blackStoneColor: '#251e22',
    blackStoneEmissive: '#261409',
    blackStoneEmissiveIntensity: 0.14,
    whiteStoneColor: '#f8ebd2',
    whiteStoneEmissive: '#2b1c0c',
    whiteStoneEmissiveIntensity: 0.06,
    stoneFinish: 'matte',
    bgHex: '#211214',
    domeTop: '#1a0e10',
    domeMid: '#371c1b',
    domeBot: '#1b0f10',
    hemiSky: '#ffe3bd',
    hemiGround: '#4a231e',
    hemiIntensity: 1.15,
    sunColor: '#ffe0b2',
    sunIntensity: 1.98,
    rimColor: '#ff9f57',
    rimIntensity: 0.62,
    lanternColor: '#ffaa44',
    lanternIntensity: 5.4,
    boardRoughness: 0.6,
    tavernPlanks: true,
  },
  duel_obsidian: {
    id: 'duel_obsidian',
    name: '星轨决斗 · 黑曜石',
    shortName: '星轨决斗',
    swatchA: '#27223d',
    swatchB: '#a87bff',
    pattern: 'obsidian',
    boardColor: '#252138',
    boardAccentDark: '#161224',
    boardAccentLight: '#3f3661',
    sideWoodBase: '#201b33',
    sideWoodDark: '#141022',
    sideWoodLight: '#3b325c',
    gridColor: '#b794ff',
    coordColor: '#e5cf8e',
    starColor: '#ffd76b',
    starGlow: '#a86dff',
    borderAccent: '#d6ae55',
    frameColor: '#19142b',
    footColor: '#110d1e',
    tableBase: '#181526',
    tableDark: '#100e1c',
    tableLight: '#28223d',
    clothColor: '#1f183b',
    trimColor: '#c79c4e',
    // Distinct cool slate-indigo obsidian black stones with crisp silver-violet specular pop against dark board
    blackStoneColor: '#2c3554',
    blackStoneEmissive: '#354370',
    blackStoneEmissiveIntensity: 0.34,
    whiteStoneColor: '#f7f1de',
    whiteStoneEmissive: '#4d4124',
    whiteStoneEmissiveIntensity: 0.14,
    stoneFinish: 'glossy',
    bgHex: '#0d0b1a',
    domeTop: '#080614',
    domeMid: '#1f1738',
    domeBot: '#0d0a1a',
    hemiSky: '#d4dcff',
    hemiGround: '#241b40',
    hemiIntensity: 1.24,
    sunColor: '#e4e8ff',
    sunIntensity: 1.92,
    rimColor: '#b580ff',
    rimIntensity: 0.88,
    lanternColor: '#c285ff',
    lanternIntensity: 4.8,
    boardRoughness: 0.44,
    obsidianRunes: true,
  },
}

export const BOARD_THEME_LIST: readonly BoardThemePreset[] = [
  BOARD_THEME_PRESETS.kaya_teahouse,
  BOARD_THEME_PRESETS.jade_ink,
  BOARD_THEME_PRESETS.tavern_hearth,
  BOARD_THEME_PRESETS.duel_obsidian,
]

export interface CustomColorQuickPreset {
  readonly id: string
  readonly name: string
  readonly patch: Partial<CustomBoardConfig>
}

export const CUSTOM_QUICK_PRESETS: readonly CustomColorQuickPreset[] = [
  {
    id: 'sakura',
    name: '樱花和风',
    patch: {
      baseTheme: 'jade_ink',
      pattern: 'jade_paper',
      boardColor: '#f0dce0',
      gridColor: '#5c3342',
      frameColor: '#6b3b4c',
      blackStoneColor: '#2d2330',
      whiteStoneColor: '#fff7f8',
      stoneFinish: 'jade',
    },
  },
  {
    id: 'bamboo',
    name: '翠竹青瓷',
    patch: {
      baseTheme: 'jade_ink',
      pattern: 'wood',
      boardColor: '#b8cfb8',
      gridColor: '#1f3a2e',
      frameColor: '#2b4739',
      blackStoneColor: '#182420',
      whiteStoneColor: '#f2f7ec',
      stoneFinish: 'jade',
    },
  },
  {
    id: 'cyber',
    name: '赛博极夜',
    patch: {
      baseTheme: 'duel_obsidian',
      pattern: 'obsidian',
      boardColor: '#141d2e',
      gridColor: '#48e5ff',
      frameColor: '#0f1624',
      blackStoneColor: '#2a3e63',
      whiteStoneColor: '#ffe79e',
      stoneFinish: 'metallic',
    },
  },
]

const HEX_RE = /^#[0-9a-f]{6}$/i

export function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HEX_RE.test(value.trim())) {
    return value.trim().toLowerCase()
  }
  return fallback
}

export function isBoardThemePresetId(value: unknown): value is BoardThemePresetId {
  return value === 'kaya_teahouse' || value === 'jade_ink' || value === 'tavern_hearth' || value === 'duel_obsidian'
}

export function isBoardThemeSelection(value: unknown): value is BoardThemeSelection {
  return value === 'auto' || value === 'custom' || isBoardThemePresetId(value)
}

export function defaultCustomBoard(): CustomBoardConfig {
  return {
    baseTheme: 'kaya_teahouse',
    pattern: 'wood',
    boardColor: '#d9a864',
    gridColor: '#3a2210',
    frameColor: '#583721',
    blackStoneColor: '#1f232e',
    whiteStoneColor: '#f4eee2',
    stoneFinish: 'matte',
    imageVeilAlpha: 0.3,
  }
}

export function sanitizeCustomBoard(raw: unknown): CustomBoardConfig {
  const d = defaultCustomBoard()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d
  const o = raw as Record<string, unknown>
  const pattern: CustomSurfacePattern =
    o.pattern === 'wood' || o.pattern === 'jade_paper' || o.pattern === 'obsidian' || o.pattern === 'matte'
      ? o.pattern
      : d.pattern
  const stoneFinish: StoneFinish =
    o.stoneFinish === 'matte' || o.stoneFinish === 'jade' || o.stoneFinish === 'glossy' || o.stoneFinish === 'metallic'
      ? o.stoneFinish
      : d.stoneFinish
  const imageVeilAlpha =
    typeof o.imageVeilAlpha === 'number' && Number.isFinite(o.imageVeilAlpha)
      ? Math.min(0.7, Math.max(0, Math.round(o.imageVeilAlpha * 100) / 100))
      : d.imageVeilAlpha
  return {
    baseTheme: isBoardThemePresetId(o.baseTheme) ? o.baseTheme : d.baseTheme,
    pattern,
    boardColor: sanitizeHex(o.boardColor, d.boardColor),
    gridColor: sanitizeHex(o.gridColor, d.gridColor),
    frameColor: sanitizeHex(o.frameColor, d.frameColor),
    blackStoneColor: sanitizeHex(o.blackStoneColor, d.blackStoneColor),
    whiteStoneColor: sanitizeHex(o.whiteStoneColor, d.whiteStoneColor),
    stoneFinish,
    imageVeilAlpha,
  }
}

export function hexLuminance(hex: string): number {
  const clean = sanitizeHex(hex, '#808080').slice(1)
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function shiftHex(hex: string, amount: number): string {
  const clean = sanitizeHex(hex, '#808080').slice(1)
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  const r = clamp(parseInt(clean.slice(0, 2), 16) + amount * 255)
  const g = clamp(parseInt(clean.slice(2, 4), 16) + amount * 255)
  const b = clamp(parseInt(clean.slice(4, 6), 16) + amount * 255)
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
}

/** True when player-chosen black & white stone colors are dangerously close in brightness. */
export function isStoneContrastLow(blackHex: string, whiteHex: string): boolean {
  return Math.abs(hexLuminance(blackHex) - hexLuminance(whiteHex)) < 0.28
}

/**
 * Pure resolver converting user selection + active ruleset + custom studio settings
 * into a concrete visual spec for TabletopWorld.
 */
export function resolveEffectiveBoardTheme(
  selection: BoardThemeSelection,
  ruleset: RulesetId,
  custom: CustomBoardConfig,
  customImageDataUrl: string | null = null,
): ResolvedBoardTheme {
  if (selection === 'custom') {
    const base = BOARD_THEME_PRESETS[custom.baseTheme] ?? BOARD_THEME_PRESETS.kaya_teahouse
    const darkBoard = hexLuminance(custom.boardColor) < 0.25
    const darkBlackStone = hexLuminance(custom.blackStoneColor) < 0.28
    return {
      ...base,
      id: base.id,
      selection: 'custom',
      effectiveId: 'custom',
      name: '自定义棋盘',
      shortName: '自定义',
      pattern: custom.pattern,
      boardColor: custom.boardColor,
      boardAccentDark: shiftHex(custom.boardColor, -0.18),
      boardAccentLight: shiftHex(custom.boardColor, 0.14),
      sideWoodBase: shiftHex(custom.frameColor, 0.08),
      sideWoodDark: shiftHex(custom.frameColor, -0.1),
      sideWoodLight: shiftHex(custom.frameColor, 0.18),
      gridColor: custom.gridColor,
      coordColor: custom.gridColor,
      starColor: custom.gridColor,
      starGlow: darkBoard ? custom.gridColor : undefined,
      borderAccent: custom.gridColor,
      frameColor: custom.frameColor,
      footColor: shiftHex(custom.frameColor, -0.14),
      blackStoneColor: custom.blackStoneColor,
      blackStoneEmissive: darkBoard && darkBlackStone ? shiftHex(custom.blackStoneColor, 0.12) : '#000000',
      blackStoneEmissiveIntensity: darkBoard && darkBlackStone ? 0.28 : 0,
      whiteStoneColor: custom.whiteStoneColor,
      whiteStoneEmissive: '#000000',
      whiteStoneEmissiveIntensity: 0,
      stoneFinish: custom.stoneFinish,
      tavernPlanks: false,
      obsidianRunes: custom.pattern === 'obsidian',
      customImageDataUrl: customImageDataUrl && customImageDataUrl.startsWith('data:image/') ? customImageDataUrl : null,
      imageVeilAlpha: custom.imageVeilAlpha,
    }
  }

  const presetId: BoardThemePresetId =
    selection === 'auto' ? RULESET_DEFAULT_THEME[ruleset] ?? 'kaya_teahouse' : selection
  const preset = BOARD_THEME_PRESETS[presetId] ?? BOARD_THEME_PRESETS.kaya_teahouse
  return {
    ...preset,
    selection,
    effectiveId: preset.id,
    customImageDataUrl: null,
    imageVeilAlpha: 0,
  }
}

export function loadCustomBoardImage(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): string | null {
  try {
    const raw = storage?.getItem(CUSTOM_BOARD_IMAGE_KEY) ?? null
    if (!raw || !raw.startsWith('data:image/')) return null
    return raw
  } catch {
    return null
  }
}

export function saveCustomBoardImage(
  dataUrl: string | null,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.localStorage,
): { saved: boolean } {
  try {
    if (!dataUrl) {
      storage?.removeItem(CUSTOM_BOARD_IMAGE_KEY)
      return { saved: true }
    }
    storage?.setItem(CUSTOM_BOARD_IMAGE_KEY, dataUrl)
    return { saved: true }
  } catch {
    return { saved: false }
  }
}

/**
 * Center-crop any user-uploaded image to a 768x768 square and compress as JPEG
 * so 3D board textures stay crisp while keeping localStorage usage lightweight (~60-150 KB).
 */
export async function cropAndCompressBoardImage(
  file: Blob,
  maxSize = 768,
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, error: '请选择 JPG、PNG 或 WebP 格式的图片文件' }
  }
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('decode'))
      el.src = objectUrl
    })
    const sw = img.naturalWidth || img.width
    const sh = img.naturalHeight || img.height
    if (sw < 16 || sh < 16) {
      return { ok: false, error: '图片尺寸过小，请选择更清晰的图片' }
    }
    const side = Math.min(sw, sh)
    const sx = Math.floor((sw - side) / 2)
    const sy = Math.floor((sh - side) / 2)
    const target = Math.min(maxSize, side)

    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = target
    const ctx = canvas.getContext('2d')
    if (!ctx) return { ok: false, error: '当前浏览器不支持画布压缩' }
    ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
    return { ok: true, dataUrl }
  } catch {
    return { ok: false, error: '图片读取失败，请更换一张图片重试' }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
