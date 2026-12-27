import { describe, expect, it } from 'vitest'
import {
  CUSTOM_BOARD_IMAGE_KEY,
  defaultCustomBoard,
  isStoneContrastLow,
  loadCustomBoardImage,
  resolveEffectiveBoardTheme,
  sanitizeCustomBoard,
  saveCustomBoardImage,
} from '../src/game/themes'

describe('board themes', () => {
  it('resolves auto mode to each ruleset default 3D board theme', () => {
    const custom = defaultCustomBoard()
    expect(resolveEffectiveBoardTheme('auto', 'classic_skill', custom).effectiveId).toBe('kaya_teahouse')
    expect(resolveEffectiveBoardTheme('auto', 'hearthstone', custom).effectiveId).toBe('tavern_hearth')
    expect(resolveEffectiveBoardTheme('auto', 'yugioh', custom).effectiveId).toBe('duel_obsidian')
  })

  it('respects explicit preset overrides across all rulesets', () => {
    const custom = defaultCustomBoard()
    const resolved = resolveEffectiveBoardTheme('jade_ink', 'yugioh', custom)
    expect(resolved.effectiveId).toBe('jade_ink')
    expect(resolved.pattern).toBe('jade_paper')
    expect(resolved.customImageDataUrl).toBeNull()
  })

  it('resolves custom theme inheriting baseTheme atmosphere and custom overrides', () => {
    const custom = sanitizeCustomBoard({
      baseTheme: 'duel_obsidian',
      pattern: 'obsidian',
      boardColor: '#121824',
      gridColor: '#55ddff',
      frameColor: '#0e131e',
      blackStoneColor: '#223355',
      whiteStoneColor: '#fff5d0',
      stoneFinish: 'metallic',
      imageVeilAlpha: 0.45,
    })
    const img = 'data:image/jpeg;base64,AAAA'
    const resolved = resolveEffectiveBoardTheme('custom', 'classic_skill', custom, img)
    expect(resolved.effectiveId).toBe('custom')
    expect(resolved.id).toBe('duel_obsidian')
    expect(resolved.gridColor).toBe('#55ddff')
    expect(resolved.stoneFinish).toBe('metallic')
    expect(resolved.customImageDataUrl).toBe(img)
    expect(resolved.imageVeilAlpha).toBe(0.45)
  })

  it('sanitizes invalid custom board fields safely', () => {
    const d = defaultCustomBoard()
    const s = sanitizeCustomBoard({
      baseTheme: 'nonexistent',
      pattern: 'rainbow',
      boardColor: 'not-a-hex',
      gridColor: '#ABCDEF',
      stoneFinish: 'plastic',
      imageVeilAlpha: 99,
    })
    expect(s.baseTheme).toBe(d.baseTheme)
    expect(s.pattern).toBe(d.pattern)
    expect(s.boardColor).toBe(d.boardColor)
    expect(s.gridColor).toBe('#abcdef')
    expect(s.stoneFinish).toBe(d.stoneFinish)
    expect(s.imageVeilAlpha).toBe(0.7)
  })

  it('detects low contrast between black and white stone colors', () => {
    expect(isStoneContrastLow('#1e212a', '#f3ede0')).toBe(false)
    expect(isStoneContrastLow('#555555', '#686868')).toBe(true)
  })

  it('isolates custom image persistence and survives quota errors', () => {
    const mem = new Map<string, string>()
    const okStore = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    }
    expect(saveCustomBoardImage('data:image/png;base64,XYZ', okStore).saved).toBe(true)
    expect(mem.has(CUSTOM_BOARD_IMAGE_KEY)).toBe(true)
    expect(loadCustomBoardImage(okStore)).toBe('data:image/png;base64,XYZ')
    saveCustomBoardImage(null, okStore)
    expect(loadCustomBoardImage(okStore)).toBeNull()

    const brokenStore = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('denied') },
    }
    expect(saveCustomBoardImage('data:image/png;base64,BIG', brokenStore).saved).toBe(false)
  })
})
