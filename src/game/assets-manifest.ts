/**
 * Central 3D prop asset manifest.
 * Local prototype serves GLB models from `public/assets/models/`;
 * when synced to Manus Webdev storage later, only these URLs need updating.
 */
export const PROP_MODELS = {
  bowlBlack: './assets/models/stone-bowl-black.glb',
  bowlWhite: './assets/models/stone-bowl-white.glb',
  lantern: './assets/models/skill-lantern.glb',
  totem: './assets/models/skill-totem.glb',
} as const

export type PropModelKey = keyof typeof PROP_MODELS

/**
 * Chinese dramatic shout-out voice clips for every prototype skill, trap trigger, and 5-in-a-row win.
 * Served from `public/assets/audio/voice/` (mono 24kHz 96kbps MP3, ~270 KB total).
 */
export const VOICE_CLIPS = {
  sandstorm: './assets/audio/voice/feisha.mp3',
  capture: './assets/audio/voice/liba.mp3',
  rewind_seal: './assets/audio/voice/shiguang.mp3',
  hs_surge: './assets/audio/voice/hs_coin.mp3',
  hs_polymorph: './assets/audio/voice/hs_polymorph.mp3',
  hs_frost_seal: './assets/audio/voice/hs_frostnova.mp3',
  ygo_set_trap: './assets/audio/voice/ygo_set_trap.mp3',
  ygo_trap_trigger: './assets/audio/voice/ygo_trap_trigger.mp3',
  ygo_reborn: './assets/audio/voice/ygo_reborn.mp3',
  ygo_cyclone: './assets/audio/voice/ygo_mst.mp3',
  win_five: './assets/audio/voice/win_five.mp3',
} as const

export type VoiceClipKey = keyof typeof VOICE_CLIPS
