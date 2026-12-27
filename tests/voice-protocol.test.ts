import { describe, expect, it } from 'vitest'
import {
  ALL_VOICE_ACTIONS,
  buildCapabilities,
  formatCoord,
  isValidPostMessageCommand,
  parseCoord,
  parseUtterance,
  VOICE_PROTOCOL_VERSION,
  VOICE_UTTERANCE_ACTIONS,
} from '../src/voice/protocol'

describe('gomoku.voice.v1 coordinate helpers', () => {
  it('round-trips algebraic coordinates and 0-indexed row/col', () => {
    expect(parseCoord('H8')).toEqual({ r: 7, c: 7 })
    expect(parseCoord('h8')).toEqual({ r: 7, c: 7 })
    expect(parseCoord('A15')).toEqual({ r: 0, c: 0 })
    expect(parseCoord('O1')).toEqual({ r: 14, c: 14 })
    expect(parseCoord({ r: 7, c: 7 })).toEqual({ r: 7, c: 7 })
    expect(formatCoord(7, 7)).toBe('H8')
    expect(formatCoord(0, 0)).toBe('A15')
    expect(formatCoord(14, 14)).toBe('O1')
  })

  it('rejects out-of-bounds and malformed coordinates', () => {
    expect(parseCoord('P8')).toBeNull()
    expect(parseCoord('A0')).toBeNull()
    expect(parseCoord('A16')).toBeNull()
    expect(parseCoord('H')).toBeNull()
    expect(parseCoord({ r: -1, c: 5 })).toBeNull()
    expect(parseCoord({ r: 15, c: 0 })).toBeNull()
    expect(parseCoord({ r: 1.5, c: 2 })).toBeNull()
  })
})

describe('gomoku.voice.v1 parseUtterance()', () => {
  it('recognizes all 13 skills across all 3 rulesets including homophones and filler words', () => {
    const cases: Array<[string, string]> = [
      ['飞沙走石', 'sandstorm'],
      ['请帮我发动飞砂走石吧！', 'sandstorm'],
      ['连落两子', 'sandstorm'],
      ['力拔山兮', 'capture'],
      ['快用力拔山溪', 'capture'],
      ['时光倒流', 'rewind_seal'],
      ['来个时间倒流', 'rewind_seal'],
      ['幸运币涌动', 'hs_surge'],
      ['开个幸运币', 'hs_surge'],
      ['变形术易帜', 'hs_polymorph'],
      ['给它变羊吧', 'hs_polymorph'],
      ['冰霜新星', 'hs_frost_seal'],
      ['放一个冰霜星星', 'hs_frost_seal'],
      ['圣盾庇佑', 'hs_divine_shield'],
      ['给我套个圣盾', 'hs_divine_shield'],
      ['奥术智慧', 'hs_arcane_intellect'],
      ['帮我抽两张牌', 'hs_arcane_intellect'],
      ['烈焰风暴', 'hs_flamestrike'],
      ['来一发火焰风暴', 'hs_flamestrike'],
      ['盖放圣防护罩', 'ygo_set_trap'],
      ['来个神圣防护罩', 'ygo_set_trap'],
      ['死者苏生', 'ygo_reborn'],
      ['发动死者复苏', 'ygo_reborn'],
      ['旋风破阵', 'ygo_cyclone'],
      ['发动大旋风', 'ygo_cyclone'],
      ['盖放洗脑陷阱', 'ygo_mind_trap'],
      ['发动洗脑陷阱', 'ygo_mind_trap'],
      ['来个策反陷阱', 'ygo_mind_trap'],
    ]

    for (const [text, expectedSkillId] of cases) {
      const res = parseUtterance(text, 'classic_skill')
      expect(res.ok, `Expected "${text}" to match ${expectedSkillId}`).toBe(true)
      if (res.ok) {
        expect(res.command).toEqual({ action: 'skill.cast', skillId: expectedSkillId })
      }
    }
  })

  it('resolves generic slot phrases against active ruleset', () => {
    const hs = parseUtterance('发动二技能', 'hearthstone')
    expect(hs.ok).toBe(true)
    if (hs.ok) {
      expect(hs.command).toEqual({ action: 'skill.cast', slot: 2, skillId: 'hs_polymorph' })
    }

    const ygo = parseUtterance('第三个技能', 'yugioh')
    expect(ygo.ok).toBe(true)
    if (ygo.ok) {
      expect(ygo.command).toEqual({ action: 'skill.cast', slot: 3, skillId: 'ygo_cyclone' })
    }

    const ygo4 = parseUtterance('发动四技能', 'yugioh')
    expect(ygo4.ok).toBe(true)
    if (ygo4.ok) {
      expect(ygo4.command).toEqual({ action: 'skill.cast', slot: 4, skillId: 'ygo_mind_trap' })
    }

    const hs5 = parseUtterance('用第五张牌', 'hearthstone')
    expect(hs5.ok).toBe(true)
    if (hs5.ok) {
      expect(hs5.command).toEqual({ action: 'skill.cast', slot: 5, skillId: 'hs_arcane_intellect' })
    }
  })

  it('blocks negations and questions (P0 safety guard)', () => {
    const blocked = [
      '不要放飞沙走石',
      '别用力拔山兮',
      '先不暂停',
      '不要悔棋',
      '飞沙走石是什么效果？',
      '力拔山兮几费',
      '现在能放冰霜新星吗',
      '能悔棋吗',
      '切换俯视视角好不好',
    ]
    for (const phrase of blocked) {
      const res = parseUtterance(phrase, 'classic_skill')
      expect(res.ok, `Expected "${phrase}" to be blocked`).toBe(false)
      if (!res.ok) expect(res.reason).toBe('negated_or_question')
    }
  })

  it('prioritizes cancel intent over skill names, while preserving 取消静音 as unmute', () => {
    const cancelSkill = parseUtterance('取消力拔山兮', 'classic_skill')
    expect(cancelSkill.ok).toBe(true)
    if (cancelSkill.ok) expect(cancelSkill.command).toEqual({ action: 'skill.cancel' })

    const cancelPlain = parseUtterance('取消选格', 'classic_skill')
    expect(cancelPlain.ok).toBe(true)
    if (cancelPlain.ok) expect(cancelPlain.command).toEqual({ action: 'skill.cancel' })

    const unmute = parseUtterance('取消静音', 'classic_skill')
    expect(unmute.ok).toBe(true)
    if (unmute.ok) expect(unmute.command).toEqual({ action: 'audio.set_mute', muted: false })
  })

  it('rejects ambiguous utterances mentioning multiple skills', () => {
    const twoSkills = parseUtterance('用飞沙走石还是力拔山兮', 'classic_skill')
    expect(twoSkills.ok).toBe(false)
    if (!twoSkills.ok) expect(twoSkills.reason).toBe('ambiguous_skills')

    const twoSlots = parseUtterance('放一技能或二技能', 'classic_skill')
    expect(twoSlots.ok).toBe(false)
    if (!twoSlots.ok) expect(twoSlots.reason).toBe('ambiguous_skills')
  })

  it('parses safe auxiliary commands (camera, theme, mute, pause/resume)', () => {
    const cam = parseUtterance('切换为俯视视角', 'classic_skill')
    expect(cam.ok && cam.command).toEqual({ action: 'camera.set_preset', preset: 'top' })

    const camNext = parseUtterance('换个视角', 'classic_skill')
    expect(camNext.ok && camNext.command).toEqual({ action: 'camera.set_preset', preset: 'next' })

    const theme = parseUtterance('换成水墨青玉', 'classic_skill')
    expect(theme.ok && theme.command).toEqual({ action: 'theme.set', theme: 'jade_ink' })

    const mute = parseUtterance('全部静音', 'classic_skill')
    expect(mute.ok && mute.command).toEqual({ action: 'audio.set_mute', muted: true })

    const pause = parseUtterance('暂停对局', 'classic_skill')
    expect(pause.ok && pause.command).toEqual({ action: 'match.pause' })

    const resume = parseUtterance('继续游戏', 'classic_skill')
    expect(resume.ok && resume.command).toEqual({ action: 'match.resume' })

    const undo = parseUtterance('悔棋', 'classic_skill')
    expect(undo.ok && undo.command).toEqual({ action: 'match.undo' })

    const undo2 = parseUtterance('请帮我撤回上一步', 'classic_skill')
    expect(undo2.ok && undo2.command).toEqual({ action: 'match.undo' })
  })

  it('never maps free speech to board.place, match.start, match.restart, or match.surrender', () => {
    const forbidden = ['落子H8', '下天元', '放在H8', '重新开始', '再来一局', '开始新对局', '认输', '我投降了']
    for (const phrase of forbidden) {
      const res = parseUtterance(phrase, 'classic_skill')
      expect(res.ok, `Expected "${phrase}" not to trigger high-risk actions`).toBe(false)
    }
  })

  it('uses ASR alternatives when primary fails as unrecognized, but never overrides negation', () => {
    const recovered = parseUtterance('非杀走时', 'classic_skill', ['飞沙走石'])
    expect(recovered.ok).toBe(true)
    if (recovered.ok) expect(recovered.command).toEqual({ action: 'skill.cast', skillId: 'sandstorm' })

    const negated = parseUtterance('不要飞沙走石', 'classic_skill', ['飞沙走石'])
    expect(negated.ok).toBe(false)
    if (!negated.ok) expect(negated.reason).toBe('negated_or_question')
  })
})

describe('gomoku.voice.v1 capabilities and postMessage validation', () => {
  it('builds complete protocol capabilities across all 3 rulesets', () => {
    const caps = buildCapabilities()
    expect(caps.protocol).toBe(VOICE_PROTOCOL_VERSION)
    expect(caps.actions).toEqual(ALL_VOICE_ACTIONS)
    expect(caps.voiceUtteranceActions).toEqual(VOICE_UTTERANCE_ACTIONS)
    expect(caps.rulesets.classic_skill.skills).toHaveLength(3)
    expect(caps.rulesets.hearthstone.skills).toHaveLength(6)
    expect(caps.rulesets.yugioh.skills).toHaveLength(4)
  })

  it('validates postMessage command envelopes strictly', () => {
    expect(
      isValidPostMessageCommand({
        protocol: VOICE_PROTOCOL_VERSION,
        kind: 'command',
        requestId: 'req-1',
        command: { action: 'state.get' },
      }),
    ).toBe(true)
    expect(isValidPostMessageCommand({ protocol: 'other', kind: 'command', requestId: '1', command: { action: 'state.get' } })).toBe(false)
    expect(isValidPostMessageCommand({ protocol: VOICE_PROTOCOL_VERSION, kind: 'response', requestId: '1', command: { action: 'state.get' } })).toBe(false)
    expect(isValidPostMessageCommand({ protocol: VOICE_PROTOCOL_VERSION, kind: 'command', requestId: '', command: { action: 'state.get' } })).toBe(false)
  })
})
