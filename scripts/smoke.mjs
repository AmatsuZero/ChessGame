// End-to-end smoke test for 万象技能五子棋: builds must already exist in dist/ (`pnpm build`).
// Serves dist/, boots the 3D prototype across mainstream browsers (Chromium, Firefox, WebKit/Safari) and mobile
// profiles (iOS Safari, Android/iOS WeChat MicroMessenger WebView), verifying CJK fonts, Title, Lobby rulesets,
// 3D raycast stone placement, camera drag-orbit, skill/trap casting, reload snapshot restore, disconnect/reconnect,
// Voice Protocol, Track 3 ruleset depth, pointercancel safety, and zero HUD/modal overlap across desktop & mobile.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, firefox, webkit } from 'playwright'

function readArg(flag, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${flag}=`))
  return hit ? hit.slice(flag.length + 3) : fallback
}

const browserName = readArg('browser', process.env.SMOKE_BROWSER ?? 'chromium')
const profile = readArg('profile', process.env.SMOKE_PROFILE ?? 'all')
if (!['chromium', 'firefox', 'webkit'].includes(browserName)) {
  console.error(`smoke: FAIL — unsupported browser "${browserName}" (use chromium|firefox|webkit)`)
  process.exit(1)
}
if (!['all', 'desktop', 'mobile', 'wechat', 'mobile-wechat'].includes(profile)) {
  console.error(`smoke: FAIL — unsupported profile "${profile}" (use all|desktop|mobile|wechat|mobile-wechat)`)
  process.exit(1)
}

const UA_IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const UA_IOS_WECHAT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x18003237) NetType/WIFI Language/zh_CN'
const UA_ANDROID_WECHAT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 XWEB/1260053 MMWEBSDK/20240504 MicroMessenger/8.0.50'

let url
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })

const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', '0', '--host', '127.0.0.1', '--bypass-lock'],
  { stdio: ['ignore', 'pipe', 'pipe'] },
)
let previewOutput = ''
for (const stream of [server.stdout, server.stderr]) {
  stream.setEncoding('utf8')
  stream.on('data', chunk => { previewOutput = (previewOutput + chunk).slice(-4000) })
}
server.on('error', error => { previewOutput += String(error) })
let browser
const guard = setTimeout(() => fail('timed out'), 360_000)

async function launchBrowser(name) {
  if (name === 'firefox') {
    return firefox.launch({
      firefoxUserPrefs: {
        'webgl.force-enabled': true,
        'webgl.disabled': false,
        'layers.acceleration.force-enabled': true,
      },
    })
  }
  if (name === 'webkit') {
    return webkit.launch()
  }
  const args = ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader']
  return chromium.launch({ args }).catch(() => chromium.launch({ args, channel: 'chrome' }))
}

function cleanup() {
  clearTimeout(guard)
  try {
    server.kill('SIGTERM')
  } catch {}
}

async function fail(msg) {
  console.error(`smoke: FAIL — ${msg}`)
  await browser?.close().catch(() => {})
  cleanup()
  process.exit(1)
}

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    if (server.exitCode !== null) break
    url ??= previewOutput.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
    try {
      if (url && (await fetch(url)).ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error(`preview server did not start${previewOutput.trim() ? `\n${previewOutput.trim()}` : ''}`)
}

async function openGame(context, errors) {
  const page = await context.newPage()
  watchErrors(page, errors)
  await page.goto(url)
  await page.waitForSelector('[data-screen="title"].is-active', { timeout: 30_000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    if (document.documentElement.lang !== 'zh-CN') {
      throw new Error(`Expected zh-CN single-language document, got ${document.documentElement.lang}`)
    }
    const expected = 'ManusCC0 Sans CJK SC'
    for (const selector of ['.logo-text', '.tagline']) {
      const family = getComputedStyle(document.querySelector(selector)).fontFamily
      if (!family.startsWith(`"${expected}"`) && !family.startsWith(expected + ',')) {
        throw new Error(`Unexpected game font: ${family}`)
      }
    }
    if (![...document.fonts].some(face => face.family.replaceAll('"', '').replaceAll("'", '') === expected && face.status === 'loaded')) {
      throw new Error(`Bundled font did not load: ${expected}`)
    }
  })
  await page.waitForTimeout(700)
  return page
}

function watchErrors(page, errors) {
  const redact = value => value.replace(/([?&]token=)[^&\s"']+/g, '$1[redacted]')
  page.on('console', m => m.type() === 'error' && errors.push(redact(m.text())))
  page.on('pageerror', e => errors.push(redact(String(e))))
  page.on('response', r => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${redact(r.url())}`))
}

const getState = page =>
  page.evaluate(() => {
    const { game, ui, audio, save } = window.__game
    return {
      mode: game.mode,
      screen: ui.screen,
      theme: {
        selection: save.data.boardTheme,
        activeId: game.world.activeThemeId,
        hasCustomImage: game.world.hasCustomImage,
        customGridColor: save.data.customBoard.gridColor,
      },
      audio: {
        state: audio.state,
        loadedVoices: audio.loadedVoices,
      },
      match: {
        ruleset: game.match.ruleset,
        matchMode: game.match.matchMode,
        phase: game.match.phase,
        winner: game.match.winner,
        moveCount: game.match.moveCount,
        currentPlayer: game.match.currentPlayer,
        traps: game.match.traps.length,
        score: game.match.score,
        elapsed: game.match.elapsed,
      },
      cam: {
        yaw: game.cam.targetYaw,
        pitch: game.cam.targetPitch,
        fov: game.cam.camera.fov,
        preset: game.cam.preset,
      },
    }
  })

async function projectCell(page, r, c) {
  return page.evaluate(
    ({ r, c }) => {
      const { game } = window.__game
      const world = game.world.cellToWorld(r, c)
      return game.project(world)
    },
    { r, c },
  )
}

async function assertHudLayout(page, label) {
  const issues = await page.evaluate(selectors => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const boxes = []
    const problems = []
    const turnHead = document.querySelector('.hud-turn-head')
    if (turnHead && turnHead.scrollWidth > turnHead.clientWidth + 1) problems.push('turn label or move count overflows its card')
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (!el || el.hidden) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
        problems.push(`${sel} clipped outside ${vw}x${vh}: [${r.left.toFixed(0)},${r.top.toFixed(0)},${r.right.toFixed(0)},${r.bottom.toFixed(0)}]`)
      }
      boxes.push({ sel, r })
    }
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i].r
        const b = boxes[j].r
        if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1) {
          problems.push(`${boxes[i].sel} overlaps ${boxes[j].sel}`)
        }
      }
    }
    return problems
  }, [
    '.hud-turn-card',
    '.hud-clock',
    '.hud-sync',
    '.hud-voice-btn',
    '.hud-audio-btn',
    '.hud-cam-btn',
    '.hud-pause',
    '.hud-target-bar.is-active',
    '.hud-action-strip',
    '.hud-skill-dock',
  ])
  if (issues.length) throw new Error(`${label} HUD layout failed:\n  ${issues.join('\n  ')}`)
}

async function assertModalFits(page, screenSelector, label) {
  const issues = await page.evaluate(sel => {
    const modal = document.querySelector(`${sel} .modal`)
    if (!modal) return [`missing modal for ${sel}`]
    const r = modal.getBoundingClientRect()
    const problems = []
    if (modal.scrollWidth > modal.clientWidth + 1) problems.push(`horizontal overflow (${modal.scrollWidth} > ${modal.clientWidth})`)
    if (r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) {
      problems.push(`modal clipped outside ${window.innerWidth}x${window.innerHeight}`)
    }
    return problems
  }, screenSelector)
  if (issues.length) throw new Error(`${label} modal failed:\n  ${issues.join('\n  ')}`)
}

async function assertVisibleInViewport(page, selector, label) {
  const box = await page.locator(selector).boundingBox()
  const { width, height } = page.viewportSize()
  if (!box || box.x < 0 || box.y < 0 || box.x + box.width > width + 1 || box.y + box.height > height + 1) {
    throw new Error(`${label} clipped outside ${width}x${height}: ${JSON.stringify(box)}`)
  }
}

try {
  await waitForServer()
  console.log(`smoke: starting browser=${browserName} profile=${profile} out=${out}`)
  browser = await launchBrowser(browserName)
  const errors = []
  let shotCount = 0
  const snap = async (p, file) => {
    await p.screenshot({ path: `${out}/${file}` })
    shotCount += 1
  }

  // 1. Desktop 1280x720: Title -> Lobby (Yu-Gi-Oh + 2P) -> 3D Board raycast placement + trap + camera orbit + reload restore
  if (profile === 'all' || profile === 'desktop') {
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' })
  const page = await openGame(desktop, errors)
  await snap(page, '01-title.png')

  // Open Lobby and verify ruleset & mode selection
  await page.click('[data-action="open-lobby"]')
  await page.waitForSelector('[data-screen="lobby"].is-active')
  await page.waitForTimeout(350)
  await assertModalFits(page, '[data-screen="lobby"]', 'desktop-lobby')

  // Verify auto ruleset-linked 3D theme previews in Lobby
  const lobbyDefault = await getState(page)
  if (lobbyDefault.theme.activeId !== 'kaya_teahouse') {
    throw new Error(`Expected kaya_teahouse on classic_skill/auto, got ${lobbyDefault.theme.activeId}`)
  }
  // Track 3 Lobby options: Classic forbidden-move toggle + AI difficulty & side selectors
  await page.click('[data-setting="botDifficulty"] button[data-value="master"]')
  await page.click('[data-setting="humanSide"] button[data-value="2"]')
  await page.click('[data-lobby-toggle="forbiddenMoves"]')
  await page.waitForTimeout(200)
  await assertModalFits(page, '[data-screen="lobby"]', 'desktop-lobby-track3-options')
  await snap(page, '19-track3-lobby-options.png')
  // Reset Lobby choices back to standard/Black/no-forbidden for following checks
  await page.click('[data-setting="botDifficulty"] button[data-value="standard"]')
  await page.click('[data-setting="humanSide"] button[data-value="1"]')
  await page.click('[data-lobby-toggle="forbiddenMoves"]')

  await page.click('.ruleset-card[data-ruleset="hearthstone"]')
  await page.waitForTimeout(260)
  const forbiddenHiddenOnHs = await page.locator('.lobby-forbidden-row.is-hidden').count()
  if (forbiddenHiddenOnHs !== 1) throw new Error('Expected .lobby-forbidden-row to hide on Hearthstone')
  if ((await getState(page)).theme.activeId !== 'tavern_hearth') {
    throw new Error(`Expected tavern_hearth on hearthstone/auto, got ${(await getState(page)).theme.activeId}`)
  }
  await page.click('.ruleset-card[data-ruleset="yugioh"]')
  await page.click('[data-setting="matchMode"] button[data-value="local_2p"]')
  await page.waitForTimeout(260)
  const botOptsHiddenOn2p = await page.locator('.lobby-bot-options.is-hidden').count()
  if (botOptsHiddenOn2p !== 1) throw new Error('Expected .lobby-bot-options to hide on local_2p')
  if ((await getState(page)).theme.activeId !== 'duel_obsidian') {
    throw new Error(`Expected duel_obsidian on yugioh/auto, got ${(await getState(page)).theme.activeId}`)
  }
  await snap(page, '02-lobby.png')

  // Test Custom Board Studio: quick palette, color tweak, real PNG image upload, Esc draft restore, Apply, and reload persistence!
  await page.click('[data-screen="lobby"] [data-action="open-board-studio"]')
  await page.waitForSelector('[data-screen="board-studio"].is-active')
  await page.waitForTimeout(350)
  await assertModalFits(page, '[data-screen="board-studio"]', 'desktop-board-studio')
  await page.click('[data-studio-preset="sakura"]')
  await page.evaluate(() => {
    const el = document.querySelector('input[name="studio_gridColor"]')
    el.value = '#6b2748'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  // Generate a colorful 160x120 PNG data buffer in-browser so cropAndCompressBoardImage runs end-to-end
  const pngBase64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 120
    const ctx = c.getContext('2d')
    const grad = ctx.createLinearGradient(0, 0, 160, 120)
    grad.addColorStop(0, '#f7c8dc')
    grad.addColorStop(0.5, '#fae6ef')
    grad.addColorStop(1, '#d8b4fe')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 160, 120)
    ctx.fillStyle = '#e05780'
    ctx.beginPath()
    ctx.arc(80, 60, 32, 0, Math.PI * 2)
    ctx.fill()
    return c.toDataURL('image/png').split(',')[1]
  })
  await page.setInputFiles('.studio-file', {
    name: 'sakura-board.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngBase64, 'base64'),
  })
  await page.waitForTimeout(450)
  const studioState = await getState(page)
  if (studioState.theme.activeId !== 'custom' || !studioState.theme.hasCustomImage) {
    throw new Error(`Expected custom studio preview with image, got ${JSON.stringify(studioState.theme)}`)
  }
  await snap(page, '14-board-studio.png')

  // Escape without Apply keeps customBoard draft saved, but restores prior active theme (auto -> duel_obsidian)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="lobby"].is-active')
  await page.waitForTimeout(260)
  const afterEscStudio = await getState(page)
  if (afterEscStudio.theme.selection !== 'auto' || afterEscStudio.theme.activeId !== 'duel_obsidian' || afterEscStudio.theme.customGridColor !== '#6b2748') {
    throw new Error(`Esc from studio should restore prior theme while keeping draft: ${JSON.stringify(afterEscStudio.theme)}`)
  }

  // Re-open Studio and Apply -> verify reload persistence of custom theme + custom image!
  await page.click('[data-screen="lobby"] [data-action="open-board-studio"]')
  await page.waitForSelector('[data-screen="board-studio"].is-active')
  await page.waitForTimeout(250)
  await page.click('[data-action="apply-board-studio"]')
  await page.waitForSelector('[data-screen="lobby"].is-active')
  await page.waitForTimeout(260)
  await page.reload()
  await page.waitForSelector('[data-screen="title"].is-active', { timeout: 30_000 })
  await page.waitForTimeout(450)
  const afterCustomReload = await getState(page)
  if (afterCustomReload.theme.selection !== 'custom' || afterCustomReload.theme.activeId !== 'custom' || !afterCustomReload.theme.hasCustomImage) {
    throw new Error(`Custom board theme + image did not persist across reload: ${JSON.stringify(afterCustomReload.theme)}`)
  }
  await snap(page, '15-theme-custom.png')
  console.log('smoke: Custom Board Studio + PNG upload + reload persistence OK')

  // Switch back to Lobby -> auto + Yu-Gi-Oh! (duel_obsidian) for main gameplay test
  await page.click('[data-action="open-lobby"]')
  await page.waitForSelector('[data-screen="lobby"].is-active')
  await page.click('[data-screen="lobby"] [data-theme="auto"]')
  await page.click('.ruleset-card[data-ruleset="yugioh"]')
  await page.click('[data-setting="matchMode"] button[data-value="local_2p"]')
  await page.waitForTimeout(260)

  await page.click('[data-action="start-lobby-match"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(500)
  await assertHudLayout(page, 'desktop-hud')

  // Test Yu-Gi-Oh trap placement via HUD skill dock + real 3D board mouse click!
  await page.click('.skill-btn[data-skill="ygo_set_trap"]')
  await page.waitForSelector('.hud-target-bar.is-active')
  await assertHudLayout(page, 'desktop-hud-targeting')
  const trapPt = await projectCell(page, 7, 8)
  await page.mouse.click(trapPt.x, trapPt.y)
  await page.waitForTimeout(350)

  // Now Black places center stone at (7, 7) via real 3D click
  const centerPt = await projectCell(page, 7, 7)
  await page.mouse.click(centerPt.x, centerPt.y)
  await page.waitForTimeout(450)
  const afterTrapAndStone = await getState(page)
  if (afterTrapAndStone.match.moveCount !== 1 || afterTrapAndStone.match.traps !== 1) {
    throw new Error(`Expected 1 stone and 1 set trap, got ${JSON.stringify(afterTrapAndStone.match)}`)
  }
  if (afterTrapAndStone.audio.loadedVoices < 11) {
    throw new Error(`Expected all 11 skill/victory voice clips preloaded, got ${afterTrapAndStone.audio.loadedVoices}`)
  }
  if (afterTrapAndStone.audio.state === 'uninitialized') {
    throw new Error(`Expected Web Audio context initialized after interaction, got ${afterTrapAndStone.audio.state}`)
  }
  if (browserName === 'chromium' && afterTrapAndStone.audio.state !== 'running') {
    throw new Error(`Expected Web Audio context unlocked ('running') after interaction, got ${afterTrapAndStone.audio.state}`)
  }
  console.log(`smoke: audio OK (AudioContext=${afterTrapAndStone.audio.state}, voices=${afterTrapAndStone.audio.loadedVoices}/11)`)

  // Test smooth 3D camera drag-orbit
  const beforeOrbit = await getState(page)
  await page.mouse.move(640, 360)
  await page.mouse.down()
  await page.mouse.move(790, 320, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(350)
  const afterOrbit = await getState(page)
  if (Math.abs(afterOrbit.cam.yaw - beforeOrbit.cam.yaw) < 0.25) {
    throw new Error(`Camera drag-orbit did not rotate yaw (${beforeOrbit.cam.yaw} -> ${afterOrbit.cam.yaw})`)
  }

  // White steps onto Black's trap -> bounced!
  const trapPt2 = await projectCell(page, 7, 8)
  await page.mouse.click(trapPt2.x, trapPt2.y)
  await page.waitForTimeout(450)
  const afterTrigger = await getState(page)
  if (afterTrigger.match.traps !== 0 || afterTrigger.match.currentPlayer !== 1) {
    throw new Error(`Expected trap trigger to consume trap and hand turn back to Black, got ${JSON.stringify(afterTrigger.match)}`)
  }

  // Place two more stones so board looks lively in gameplay screenshot
  for (const [r, c] of [[6, 7], [6, 8], [8, 6]]) {
    const pt = await projectCell(page, r, c)
    await page.mouse.click(pt.x, pt.y)
    await page.waitForTimeout(260)
  }
  await snap(page, '03-gameplay-yugioh.png')

  // Test Hearthstone-style reload snapshot recovery!
  const movesBeforeReload = (await getState(page)).match.moveCount
  await page.reload()
  await page.waitForSelector('[data-screen="title"].is-active', { timeout: 30_000 })
  await page.waitForSelector('.resume-banner:not(.is-hidden)', { timeout: 5_000 })
  await page.waitForTimeout(450)
  await snap(page, '04-resume-title.png')
  await page.click('[data-action="resume-snapshot"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(350)
  const restored = await getState(page)
  if (restored.match.moveCount !== movesBeforeReload || restored.match.ruleset !== 'yugioh') {
    throw new Error(`Snapshot recovery mismatch: expected ${movesBeforeReload}/yugioh, got ${JSON.stringify(restored.match)}`)
  }
  console.log(`smoke: reload snapshot recovery OK (restored move ${restored.match.moveCount}, ruleset ${restored.match.ruleset})`)

  // Test Pause, Settings (no language selector!), Escape back to Pause, and Simulate Disconnect
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.waitForTimeout(300)
  await snap(page, '05-pause.png')

  await page.click('[data-screen="pause"] [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.waitForTimeout(300)
  const hasLocaleSwitch = await page.locator('[data-setting="locale"]').count()
  if (hasLocaleSwitch !== 0) throw new Error('Single-language zh-CN build must not display a language switcher')
  await snap(page, '06-settings.png')

  // Mid-match live theme switching via Settings: Jade Ink & Tavern Hearth without resetting match!
  await page.click('[data-screen="settings"] [data-theme="jade_ink"]')
  await page.waitForTimeout(320)
  if ((await getState(page)).theme.activeId !== 'jade_ink') {
    throw new Error(`Expected jade_ink mid-match switch, got ${(await getState(page)).theme.activeId}`)
  }
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.click('[data-screen="pause"] [data-action="resume"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(450)
  await snap(page, '12-theme-jade-ink.png')

  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.click('[data-screen="pause"] [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.click('[data-screen="settings"] [data-theme="tavern_hearth"]')
  await page.waitForTimeout(320)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.click('[data-screen="pause"] [data-action="resume"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(450)
  const afterMidMatchThemes = await getState(page)
  if (afterMidMatchThemes.theme.activeId !== 'tavern_hearth' || afterMidMatchThemes.match.moveCount !== movesBeforeReload) {
    throw new Error(`Mid-match theme switch altered match state: ${JSON.stringify(afterMidMatchThemes)}`)
  }
  await snap(page, '13-theme-tavern.png')
  console.log('smoke: all 4 curated 3D themes + mid-match switching OK')

  // Re-open Pause -> reset theme to auto for the rest of the checks
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.click('[data-screen="pause"] [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.click('[data-screen="settings"] [data-theme="auto"]')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.waitForTimeout(250)
  if ((await getState(page)).mode !== 'paused') throw new Error('Escape from Settings should stay paused')

  // Simulate Hearthstone-style disconnect & automatic retry reconnect
  await page.click('[data-screen="pause"] [data-action="simulate-disconnect"]')
  await page.waitForSelector('.reconnect-overlay.is-active', { timeout: 3_000 })
  await page.waitForTimeout(2100)
  const afterReconnect = await getState(page)
  if (afterReconnect.mode !== 'playing') throw new Error(`Expected playing after reconnect simulation, got ${afterReconnect.mode}`)

  // Track 2 E2E: Standardized AI Voice Control Protocol (gomoku.voice.v1), postMessage bridge & HUD voice popover
  const voiceCheck = await page.evaluate(async () => {
    const api = window.gomokuVoice
    if (!api || api.version !== 'gomoku.voice.v1') throw new Error('window.gomokuVoice missing or wrong version')
    const caps = api.getCapabilities()
    if (caps.actions.length < 15) throw new Error(`Expected 15 protocol actions, got ${caps.actions.length}`)
    // Guard check: match.start without force must reject while playing
    const blocked = api.execute({ action: 'match.start', ruleset: 'classic_skill', matchMode: 'local_2p' })
    if (blocked.ok || blocked.code !== 'MATCH_IN_PROGRESS') throw new Error(`Expected MATCH_IN_PROGRESS, got ${JSON.stringify(blocked)}`)
    // Forced start into classic_skill 2P + explicit board.place via protocol
    const started = api.execute({ action: 'match.start', ruleset: 'classic_skill', matchMode: 'local_2p', force: true })
    if (!started.ok) throw new Error(`Forced match.start failed: ${JSON.stringify(started)}`)
    const p1 = api.execute({ action: 'board.place', coord: 'H8' })
    const p2 = api.execute({ action: 'board.place', coord: 'H9' })
    if (!p1.ok || !p2.ok) throw new Error(`board.place failed: ${JSON.stringify([p1, p2])}`)
    // Give Black enough energy to demonstrate both targeted skill arming & instant skill casting
    window.__game.game.match.resources[1] = 6
    // Test postMessage bidirectional command -> correlated response
    const pmReply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('postMessage timeout')), 2000)
      const onMsg = ev => {
        if (ev.data?.protocol === 'gomoku.voice.v1' && ev.data?.kind === 'response' && ev.data?.requestId === 'smoke-pm-1') {
          clearTimeout(timer)
          window.removeEventListener('message', onMsg)
          resolve(ev.data)
        }
      }
      window.addEventListener('message', onMsg)
      window.postMessage(
        {
          protocol: 'gomoku.voice.v1',
          kind: 'command',
          requestId: 'smoke-pm-1',
          command: { action: 'voice.utterance', text: '俯视视角' },
        },
        '*',
      )
    })
    if (!pmReply.response?.ok || window.__game.game.cam.preset !== 'top') {
      throw new Error(`postMessage camera switch failed: ${JSON.stringify(pmReply)}`)
    }
    api.speak('经典视角')
    const st = api.getState({ includeBoard: true, includeHistory: true })
    return {
      blackStones: st.board?.black ?? [],
      whiteStones: st.board?.white ?? [],
      viewer: st.viewer,
    }
  })
  if (!voiceCheck.blackStones.includes('H8') || !voiceCheck.whiteStones.includes('H9')) {
    throw new Error(`Expected H8/H9 placed via gomoku.voice.v1, got ${JSON.stringify(voiceCheck)}`)
  }
  // Open HUD voice popover -> test quick skill chip ('力拔山兮') -> capture screenshot
  await page.click('.hud-voice-btn')
  await page.waitForSelector('.voice-popover.is-open')
  await page.waitForTimeout(260)
  await page.click('.voice-chip[data-utterance="力拔山兮"]')
  await page.waitForSelector('.hud-target-bar.is-active')
  await page.waitForTimeout(300)
  const voicePopFit = await page.evaluate(() => {
    const r = document.querySelector('.voice-popover').getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight }
  })
  if (voicePopFit.left < 0 || voicePopFit.right > voicePopFit.vw + 1 || voicePopFit.bottom > voicePopFit.vh + 1) {
    throw new Error(`Desktop voice popover clipped: ${JSON.stringify(voicePopFit)}`)
  }
  await snap(page, '17-voice-popover-desktop.png')

  // Type text commands in .voice-input (verifying typing 'p' / 'w' never pauses or breaks) -> cancel + cast 飞沙走石
  await page.fill('.voice-input', '取消选格')
  await page.click('.voice-send-btn')
  await page.waitForTimeout(200)
  await page.fill('.voice-input', '请帮我发动飞沙走石')
  await page.click('.voice-send-btn')
  await page.waitForTimeout(350)
  const afterVoiceCast = await page.evaluate(() => ({
    extraPlacements: window.__game.game.match.extraPlacements,
    activeSkillId: window.__game.game.activeSkillId,
    receipt: document.querySelector('.voice-receipt')?.textContent ?? '',
  }))
  if (afterVoiceCast.extraPlacements !== 1 || afterVoiceCast.activeSkillId !== null || !afterVoiceCast.receipt.includes('飞沙走石')) {
    throw new Error(`Voice text command cast failed: ${JSON.stringify(afterVoiceCast)}`)
  }
  // Escape closes voice popover without pausing match!
  await page.keyboard.press('Escape')
  await page.waitForTimeout(220)
  const afterEscVoice = await getState(page)
  if (afterEscVoice.mode !== 'playing' || (await page.locator('.voice-popover.is-open').count()) !== 0) {
    throw new Error(`Escape should close voice popover while staying in playing mode: ${JSON.stringify(afterEscVoice)}`)
  }
  console.log('smoke: Track 2 voice protocol (window.gomokuVoice + postMessage + HUD popover) OK')

  // Track 3 E2E: Hearthstone mini-deck/hand/Divine Shield/Undo + Yu-Gi-Oh 4-skill/White-vs-Black-AI/Battle Log redaction + Timeout + 2-click Surrender
  // 3A. Hearthstone vs Standard AI: verify 3-card opening hand, deck pill, Divine Shield golden halo, Battle Log drawer & Undo
  await page.evaluate(() => {
    const { game } = window.__game
    game.startMatch('hearthstone', 'vs_bot', { botDifficulty: 'standard', humanSide: 1 })
  })
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(400)
  const hsInit = await page.evaluate(() => ({
    deckVisible: !document.querySelector('.hud-deck-pill')?.classList.contains('is-hidden'),
    deckText: document.querySelector('.hud-deck-pill')?.textContent ?? '',
    dockCards: document.querySelectorAll('.hud-skill-dock .skill-btn').length,
    hand: [...window.__game.game.match.hands[1]],
  }))
  if (!hsInit.deckVisible || hsInit.dockCards !== 3 || hsInit.hand.length !== 3) {
    throw new Error(`Hearthstone opening hand/deck check failed: ${JSON.stringify(hsInit)}`)
  }
  // Place a stone at (7,7) and wait for AI reply, then cast Divine Shield + inspect Flamestrike preview + open Battle Log
  const hsCenter = await projectCell(page, 7, 7)
  await page.mouse.click(hsCenter.x, hsCenter.y)
  await page.waitForTimeout(1050)
  const afterHsBot = await page.evaluate(() => {
    const { game } = window.__game
    const m = game.match
    m.resources[1] = 8
    m.hands[1] = ['hs_surge', 'hs_divine_shield', 'hs_arcane_intellect', 'hs_flamestrike']
    game.selectSkill('hs_divine_shield')
    game.interactCell(7, 7)
    return {
      moveCount: m.moveCount,
      shieldTurns: m.shields['7,7'] ?? 0,
      currentPlayer: m.currentPlayer,
    }
  })
  if (afterHsBot.moveCount < 2 || afterHsBot.shieldTurns < 1) {
    throw new Error(`Hearthstone bot reply or Divine Shield failed: ${JSON.stringify(afterHsBot)}`)
  }
  await page.click('.hud-log-btn')
  await page.waitForSelector('.battle-log-drawer.is-open')
  await page.waitForTimeout(350)
  await assertHudLayout(page, 'desktop-track3-hearthstone')
  const hsDrawerFit = await page.evaluate(() => {
    const r = document.querySelector('.battle-log-drawer').getBoundingClientRect()
    const dock = document.querySelector('.hud-skill-dock').getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, dockTop: dock.top, vw: window.innerWidth, vh: window.innerHeight }
  })
  if (hsDrawerFit.left < -1 || hsDrawerFit.right > hsDrawerFit.vw + 1 || hsDrawerFit.bottom > hsDrawerFit.dockTop + 2) {
    throw new Error(`Hearthstone battle log drawer clipped or overlapped dock: ${JSON.stringify(hsDrawerFit)}`)
  }
  await snap(page, '20-track3-hearthstone-hand-log.png')

  // Test Undo restores previous state cleanly
  const beforeUndoMoves = (await getState(page)).match.moveCount
  await page.click('.hud-undo-btn')
  await page.waitForTimeout(300)
  const afterUndo = await page.evaluate(() => ({
    moveCount: window.__game.game.match.moveCount,
    shieldTurns: window.__game.game.match.shields['7,7'] ?? 0,
  }))
  if (afterUndo.shieldTurns !== 0 || afterUndo.moveCount > beforeUndoMoves) {
    throw new Error(`Undo did not revert Divine Shield / move cleanly: ${JSON.stringify(afterUndo)}`)
  }
  await page.click('[data-action="close-battle-log"]')
  await page.waitForTimeout(200)

  // 3B. Yu-Gi-Oh! White Human (humanSide: 2) vs Black Master AI: verify Black AI auto-opens, 4-skill dock, hidden trap redaction in Battle Log
  await page.evaluate(() => {
    const { game } = window.__game
    game.startMatch('yugioh', 'vs_bot', { botDifficulty: 'master', humanSide: 2 })
  })
  await page.waitForTimeout(1100)
  const ygoWhiteState = await page.evaluate(() => {
    const { game } = window.__game
    const m = game.match
    // Add a Black AI hidden trap at (5,5) to verify Battle Log redacts opponent trap coords for White human viewer
    m.history.push({
      turn: m.turnNumber,
      player: 1,
      kind: 'skill',
      coord: { r: 5, c: 5 },
      skillId: 'ygo_mind_trap',
      secretCoord: true,
      note: '黑方在 F10 盖放「洗脑陷阱」',
    })
    m.traps.push({ r: 5, c: 5, owner: 1, kind: 'mind_control' })
    m.resources[2] = 6
    game.selectSkill('ygo_mind_trap')
    game.interactCell(7, 8)
    return {
      moveCount: m.moveCount,
      currentPlayer: m.currentPlayer,
      dockCount: document.querySelectorAll('.hud-skill-dock .skill-btn').length,
      hasMindTrapBtn: Boolean(document.querySelector('.hud-skill-dock .skill-btn[data-skill="ygo_mind_trap"]')),
    }
  })
  if (ygoWhiteState.moveCount < 1 || ygoWhiteState.currentPlayer !== 2 || ygoWhiteState.dockCount !== 4 || !ygoWhiteState.hasMindTrapBtn) {
    throw new Error(`Yu-Gi-Oh White-human vs Black-AI check failed: ${JSON.stringify(ygoWhiteState)}`)
  }
  await page.click('.hud-log-btn')
  await page.waitForSelector('.battle-log-drawer.is-open')
  await page.waitForTimeout(350)
  const logRedactionText = await page.locator('.battle-log-list').innerText()
  if (logRedactionText.includes('F10')) {
    throw new Error(`Battle Log leaked opponent hidden trap coordinate F10! Log:\n${logRedactionText}`)
  }
  await assertHudLayout(page, 'desktop-track3-yugioh-4skills')
  await snap(page, '21-track3-yugioh-4skills-log.png')
  await page.click('[data-action="close-battle-log"]')
  await page.waitForTimeout(180)

  // 3C. Timeout auto-move + 2-click inline Surrender confirm -> Results screen
  const timeoutOk = await page.evaluate(() => {
    const { game } = window.__game
    const prevMoves = game.match.moveCount
    game.match.turnTimeLeft = 0.05
    game.step(0.1)
    return game.match.moveCount > prevMoves
  })
  if (!timeoutOk) throw new Error('Expected turn timeout auto-move to place a legal stone')
  await page.waitForTimeout(950)
  // Click Surrender once -> arms inline confirm without ending match
  await page.click('.hud-surrender-btn')
  await page.waitForTimeout(180)
  const armedSurrender = await page.evaluate(() => ({
    isConfirming: document.querySelector('.hud-surrender-btn')?.classList.contains('is-confirming') ?? false,
    phase: window.__game.game.match.phase,
  }))
  if (!armedSurrender.isConfirming || armedSurrender.phase !== 'playing') {
    throw new Error(`First Surrender click must arm confirm without ending match: ${JSON.stringify(armedSurrender)}`)
  }
  // Click Surrender second time -> executes surrender & opens Results!
  await page.click('.hud-surrender-btn')
  await page.waitForSelector('[data-screen="results"].is-active', { timeout: 5_000 })
  await page.waitForTimeout(350)
  const surrenderResult = await page.evaluate(() => ({
    endedBy: window.__game.game.match.endedBy,
    title: document.querySelector('.results-title')?.textContent ?? '',
  }))
  if (surrenderResult.endedBy !== 'surrender' || !surrenderResult.title.includes('认输')) {
    throw new Error(`Surrender results check failed: ${JSON.stringify(surrenderResult)}`)
  }
  // Return to HUD via "再来一局" before the 5-in-a-row victory test so Results screen transitions cleanly
  await page.click('[data-screen="results"] [data-action="restart"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(250)
  console.log('smoke: Track 3 (Hearthstone deck/hand/shield/undo + Yu-Gi-Oh 4-skill/White-vs-AI/log-redaction + timeout + 2-click surrender) OK')

  // Finish a real Classic Skill Gomoku 5-in-a-row win to test Results, Golden Win Beam, and Local Leaderboard
  await page.evaluate(() => {
    const { game } = window.__game
    game.startMatch('classic_skill', 'local_2p')
    game.match.resources[1] = 5
    game.selectSkill('sandstorm') // cast a skill for 3-star rating
    game.interactCell(7, 5)
    game.interactCell(7, 6) // Black extra placement
    game.interactCell(5, 5) // White
    game.interactCell(7, 7) // Black
    game.interactCell(5, 6) // White
    game.interactCell(7, 8) // Black
    game.interactCell(5, 7) // White
    game.interactCell(7, 9) // Black 5-in-a-row!
  })
  await page.waitForSelector('[data-screen="results"].is-active', { timeout: 8_000 })
  await page.waitForTimeout(900)
  const ended = await getState(page)
  if (ended.match.phase !== 'won' || ended.match.winner !== 1) {
    throw new Error(`Expected Black victory, got ${JSON.stringify(ended.match)}`)
  }
  const litStars = await page.locator('.results-stars .star.is-on').count()
  if (litStars !== 3) throw new Error(`Expected 3 stars on quick skill victory, got ${litStars}`)
  await snap(page, '07-results.png')

  // Save score locally and inspect Leaderboard
  await page.fill('.results-name', '棋圣测试')
  await page.click('[data-action="save-score"]')
  await page.waitForTimeout(250)
  await page.click('[data-screen="results"] [data-action="quit"]')
  await page.waitForSelector('[data-screen="title"].is-active')
  await page.click('[data-screen="title"] [data-action="leaderboard"]')
  await page.waitForSelector('[data-screen="leaderboard"].is-active')
  await page.waitForTimeout(300)
  await snap(page, '08-leaderboard.png')
  await desktop.close()

  // 1B. Track 4 Real-Time 2-Player Online Room E2E (2 independent browser contexts: Create -> ?room= Invite -> Live Sync -> Trap Redaction -> Reload Reconnect -> Live SSE Drop Recovery -> Surrender -> Swap-Sides Rematch)
  const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' })
  const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' })
  const hostPage = await openGame(hostCtx, errors)

  // Host creates a Yu-Gi-Oh! online room from Lobby
  await hostPage.click('[data-action="open-lobby"]')
  await hostPage.waitForSelector('[data-screen="lobby"].is-active')
  await hostPage.click('.ruleset-card[data-ruleset="yugioh"]')
  await hostPage.click('[data-setting="matchMode"] button[data-value="online_room"]')
  await hostPage.fill('.lobby-nick-input', '黑棋房主')
  await hostPage.waitForTimeout(200)
  await hostPage.click('[data-action="create-room"]')
  await hostPage.waitForSelector('[data-screen="hud"].is-active', { timeout: 10_000 })
  await hostPage.waitForSelector('.room-waiting-card.is-active', { timeout: 10_000 })
  await hostPage.waitForTimeout(350)
  const roomCode = (await hostPage.locator('.room-waiting-code').innerText()).trim()
  if (!/^[A-Z2-9]{6}$/.test(roomCode)) {
    throw new Error(`Expected 6-char online room code, got "${roomCode}"`)
  }
  await snap(hostPage, '24-track4-room-waiting.png')

  // Guest opens the shareable invite URL (?room=CODE) in a second browser context
  const guestPage = await guestCtx.newPage()
  watchErrors(guestPage, errors)
  await guestPage.goto(`${url}?room=${roomCode}`)
  await guestPage.waitForSelector('[data-screen="hud"].is-active', { timeout: 30_000 })
  await hostPage.waitForFunction(
    () => !document.querySelector('.room-waiting-card')?.classList.contains('is-active'),
    { timeout: 10_000 },
  )
  await hostPage.waitForTimeout(350)
  await assertHudLayout(hostPage, 'online-host-hud')
  await assertHudLayout(guestPage, 'online-guest-hud')

  // Host (Black) sets hidden Yu-Gi-Oh! trap at (7, 8) and places stone at (7, 7)
  await hostPage.click('.skill-btn[data-skill="ygo_set_trap"]')
  await hostPage.waitForSelector('.hud-target-bar.is-active')
  const hostTrapPt = await projectCell(hostPage, 7, 8)
  await hostPage.mouse.click(hostTrapPt.x, hostTrapPt.y)
  await hostPage.waitForFunction(() => window.__game.game.match.traps.length === 1, { timeout: 8_000 })

  const hostCenterPt = await projectCell(hostPage, 7, 7)
  await hostPage.mouse.click(hostCenterPt.x, hostCenterPt.y)

  // Guest (White) must see Black's stone at (7, 7) in real time AND must NOT receive Host's hidden trap!
  await guestPage.waitForFunction(() => window.__game.game.match.moveCount === 1, { timeout: 8_000 })
  const guestLiveCheck = await guestPage.evaluate(() => ({
    moveCount: window.__game.game.match.moveCount,
    currentPlayer: window.__game.game.match.currentPlayer,
    humanSide: window.__game.game.match.humanSide,
    centerCell: window.__game.game.match.board[7 * 15 + 7],
    visibleTraps: window.__game.game.match.traps.length,
    syncText: document.querySelector('[data-slot="syncText"]')?.textContent ?? '',
  }))
  if (
    guestLiveCheck.centerCell !== 1 ||
    guestLiveCheck.currentPlayer !== 2 ||
    guestLiveCheck.humanSide !== 2 ||
    guestLiveCheck.visibleTraps !== 0
  ) {
    throw new Error(`Online live sync or trap redaction failed on Guest: ${JSON.stringify(guestLiveCheck)}`)
  }
  await snap(guestPage, '25-track4-online-match.png')

  // Reloading the invite reclaims the saved seat and restores the board.
  await guestPage.reload()
  await guestPage.waitForSelector('[data-screen="hud"].is-active', { timeout: 30_000 })
  await guestPage.waitForFunction(
    () => window.__game.game.match.moveCount === 1 && window.__game.game.match.humanSide === 2,
    { timeout: 10_000 },
  )

  // Guest steps onto Host's hidden trap at (7, 8) -> bounced on BOTH clients!
  const guestTrapPt = await projectCell(guestPage, 7, 8)
  await guestPage.mouse.click(guestTrapPt.x, guestTrapPt.y)
  await hostPage.waitForFunction(
    () => window.__game.game.match.traps.length === 0 && window.__game.game.match.currentPlayer === 1,
    { timeout: 8_000 },
  )
  await guestPage.waitForFunction(() => window.__game.game.match.currentPlayer === 1, { timeout: 8_000 })

  // Test real SSE network drop + Hearthstone-style automatic reconnect on Host!
  await hostPage.evaluate(() => window.__game.roomClient.simulateNetworkDrop())
  await hostPage.waitForSelector('.reconnect-overlay.is-active', { timeout: 4_000 })
  await hostPage.waitForFunction(
    () =>
      window.__game.roomClient.connectionState === 'connected' &&
      !document.querySelector('.reconnect-overlay')?.classList.contains('is-active'),
    { timeout: 10_000 },
  )

  // Guest surrenders via 2-click HUD confirm -> BOTH clients enter Results screen!
  await guestPage.click('.hud-surrender-btn')
  await guestPage.waitForTimeout(160)
  await guestPage.click('.hud-surrender-btn')
  await hostPage.waitForSelector('[data-screen="results"].is-active', { timeout: 10_000 })
  await guestPage.waitForSelector('[data-screen="results"].is-active', { timeout: 10_000 })
  await hostPage.waitForTimeout(300)

  // Two-player swap-sides rematch handshake!
  await hostPage.click('[data-screen="results"] [data-action="restart"]')
  await guestPage.waitForSelector('[data-screen="results"] [data-action="restart"].is-rematch-invited', { timeout: 8_000 })
  await guestPage.waitForTimeout(250)
  await snap(guestPage, '26-track4-online-rematch.png')

  await guestPage.click('[data-screen="results"] [data-action="restart"]')
  await hostPage.waitForSelector('[data-screen="hud"].is-active', { timeout: 10_000 })
  await guestPage.waitForSelector('[data-screen="hud"].is-active', { timeout: 10_000 })
  await hostPage.waitForFunction(() => window.__game.game.match.humanSide === 2 && window.__game.game.match.moveCount === 0, {
    timeout: 8_000,
  })
  await guestPage.waitForFunction(() => window.__game.game.match.humanSide === 1 && window.__game.game.match.moveCount === 0, {
    timeout: 8_000,
  })

  // A remote move updates the host's board while its menu is open. The voice reply stays pending until the server confirms.
  await hostPage.click('.hud-pause')
  await hostPage.waitForSelector('[data-screen="pause"].is-active')
  const onlineVoice = await guestPage.evaluate(() => window.gomokuVoice.execute({ action: 'board.place', coord: 'H8' }))
  if (!onlineVoice.ok || onlineVoice.data?.phase !== 'pending') {
    throw new Error(`Expected a pending online voice action: ${JSON.stringify(onlineVoice)}`)
  }
  await hostPage.waitForFunction(() => window.__game.game.match.moveCount === 1 && window.__game.game.match.currentPlayer === 2, {
    timeout: 8_000,
  })
  if (await hostPage.evaluate(() => window.__game.game.mode) !== 'paused') {
    throw new Error('Online match update dismissed the open match menu')
  }
  await hostPage.click('[data-screen="pause"] [data-action="quit"]')
  await hostPage.waitForSelector('[data-screen="title"].is-active')
  await guestPage.waitForSelector('[data-screen="results"].is-active')
  const leaveResult = await guestPage.evaluate(() => {
    const { game, roomClient } = window.__game
    return { winner: game.match.winner, peer: roomClient.snapshot.players[2] }
  })
  if (leaveResult.winner !== 1 || leaveResult.peer !== null || !await guestPage.locator('[data-screen="results"] [data-action="restart"]').isDisabled()) {
    throw new Error(`Leaving an online game did not settle the result: ${JSON.stringify(leaveResult)}`)
  }
  console.log('smoke: online rooms (invite/live sync/trap privacy/reload/reconnect/rematch/leave) OK')
  await guestCtx.close()
  await hostCtx.close()
  }

  // 2. Mobile Portrait 390x844 & Landscape 844x390 (iOS Safari UA on WebKit, standard mobile touch on Chromium)
  if (profile === 'all' || profile === 'mobile' || profile === 'mobile-wechat') {
  const mobileCtxOpts = {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    locale: 'zh-CN',
    ...(browserName !== 'firefox' ? { isMobile: true } : {}),
    ...(browserName === 'webkit' ? { userAgent: UA_IOS_SAFARI } : {}),
  }
  const portrait = await browser.newContext(mobileCtxOpts)
  const pPage = await openGame(portrait, errors)
  const pBootMeta = await pPage.evaluate(() => ({
    quality: window.__game.save.data.quality,
    env: window.__game.env,
  }))
  if (pBootMeta.quality !== 'medium') {
    throw new Error(`Expected mobile first-run quality='medium', got ${JSON.stringify(pBootMeta)}`)
  }
  if (browserName === 'webkit' && (!pBootMeta.env.isIOS || !pBootMeta.env.isSafari)) {
    throw new Error(`Expected iOS Safari detection on WebKit mobile, got ${JSON.stringify(pBootMeta.env)}`)
  }
  await pPage.tap('[data-action="quick-play"]')
  await pPage.waitForSelector('[data-screen="hud"].is-active')
  await pPage.waitForTimeout(600)
  const pState = await getState(pPage)
  if (!(pState.cam.fov > 60)) throw new Error(`Expected widened portrait FOV, got ${pState.cam.fov.toFixed(1)}°`)
  await assertHudLayout(pPage, 'phone-portrait')
  // Verify pointercancel (e.g., iOS Safari / WeChat edge swipe-back) never accidentally drops a stone
  const pCenter = await projectCell(pPage, 7, 7)
  const cancelDropCount = await pPage.evaluate(({ x, y }) => {
    const canvas = document.querySelector('#game')
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 91, pointerType: 'touch', button: 0, clientX: x, clientY: y, bubbles: true }))
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 91, pointerType: 'touch', button: 0, clientX: x, clientY: y, bubbles: true }))
    return window.__game.game.match.moveCount
  }, pCenter)
  if (cancelDropCount !== 0) {
    throw new Error(`pointercancel accidentally placed a stone (moveCount=${cancelDropCount})`)
  }
  // Tap center cell to verify mobile touch placement + Bot reply
  await pPage.tap('#game', { position: { x: pCenter.x, y: pCenter.y } })
  await pPage.waitForTimeout(1000)
  const pAfter = await getState(pPage)
  if (pAfter.match.moveCount < 2) throw new Error(`Expected player move + Bot reply on mobile portrait, got ${pAfter.match.moveCount} moves`)
  await snap(pPage, '09-phone-portrait-hud.png')

  // Mobile portrait HUD voice popover fit & chip execution check
  await pPage.tap('.hud-voice-btn')
  await pPage.waitForSelector('.voice-popover.is-open')
  await pPage.waitForTimeout(260)
  await pPage.tap('.voice-chip[data-utterance="俯视视角"]')
  await pPage.waitForTimeout(320)
  const pVoiceCheck = await pPage.evaluate(() => {
    const r = document.querySelector('.voice-popover').getBoundingClientRect()
    return {
      preset: window.__game.game.cam.preset,
      left: r.left,
      right: r.right,
      bottom: r.bottom,
      vw: window.innerWidth,
      vh: window.innerHeight,
    }
  })
  if (pVoiceCheck.preset !== 'top' || pVoiceCheck.left < -1 || pVoiceCheck.right > pVoiceCheck.vw + 1 || pVoiceCheck.bottom > pVoiceCheck.vh + 1) {
    throw new Error(`Mobile portrait voice popover check failed: ${JSON.stringify(pVoiceCheck)}`)
  }
  await snap(pPage, '18-phone-portrait-voice.png')
  await pPage.tap('.voice-pop-close')
  await pPage.waitForTimeout(200)

  // Track 3 Mobile Portrait check: Hearthstone 5-card hand + action strip + Battle Log drawer fit
  await pPage.evaluate(() => {
    const { game } = window.__game
    game.startMatch('hearthstone', 'vs_bot', { botDifficulty: 'standard', humanSide: 1 })
    game.match.resources[1] = 7
    game.match.hands[1] = ['hs_surge', 'hs_divine_shield', 'hs_arcane_intellect', 'hs_polymorph', 'hs_flamestrike']
    game.interactCell(7, 7)
  })
  await pPage.waitForTimeout(950)
  await assertHudLayout(pPage, 'phone-portrait-track3-hs-5cards')
  await pPage.tap('.hud-log-btn')
  await pPage.waitForSelector('.battle-log-drawer.is-open')
  await pPage.waitForTimeout(300)
  const pLogFit = await pPage.evaluate(() => {
    const r = document.querySelector('.battle-log-drawer').getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight }
  })
  if (pLogFit.left < -1 || pLogFit.right > pLogFit.vw + 1 || pLogFit.bottom > pLogFit.vh + 1) {
    throw new Error(`Mobile portrait battle log drawer clipped: ${JSON.stringify(pLogFit)}`)
  }
  await snap(pPage, '22-track3-phone-portrait-hs.png')
  await pPage.tap('[data-action="close-battle-log"]')
  await pPage.waitForTimeout(180)

  await pPage.tap('.hud-pause')
  await pPage.waitForSelector('[data-screen="pause"].is-active')
  await pPage.tap('[data-screen="pause"] [data-action="settings"]')
  await pPage.waitForSelector('[data-screen="settings"].is-active')
  await pPage.waitForTimeout(350)
  await assertModalFits(pPage, '[data-screen="settings"]', 'phone-portrait-settings')
  await snap(pPage, '10-phone-portrait-settings.png')

  // Mobile portrait Custom Board Studio modal fit check
  await pPage.tap('[data-screen="settings"] [data-action="open-board-studio"]')
  await pPage.waitForSelector('[data-screen="board-studio"].is-active')
  await pPage.waitForTimeout(350)
  await assertModalFits(pPage, '[data-screen="board-studio"]', 'phone-portrait-studio')
  await snap(pPage, '16-phone-portrait-studio.png')

  // 3. Mobile Landscape 844x390
  const landscape = await browser.newContext({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    hasTouch: true,
    locale: 'zh-CN',
    ...(browserName !== 'firefox' ? { isMobile: true } : {}),
    ...(browserName === 'webkit' ? { userAgent: UA_IOS_SAFARI } : {}),
  })
  const lPage = await openGame(landscape, errors)
  await lPage.tap('[data-action="open-lobby"]')
  await lPage.waitForSelector('[data-screen="lobby"].is-active')
  await lPage.waitForTimeout(300)
  await assertModalFits(lPage, '[data-screen="lobby"]', 'phone-landscape-lobby')
  await lPage.tap('[data-action="start-lobby-match"]')
  await lPage.waitForSelector('[data-screen="hud"].is-active')
  await lPage.waitForTimeout(550)
  await assertHudLayout(lPage, 'phone-landscape')
  await snap(lPage, '11-phone-landscape-hud.png')

  // Reuse the two isolated mobile contexts for a cross-orientation room and a real touch move.
  await pPage.goto(url)
  await pPage.waitForSelector('[data-screen="title"].is-active')
  await pPage.tap('[data-action="open-lobby"]')
  await pPage.tap('[data-setting="matchMode"] [data-value="online_room"]')
  await pPage.tap('[data-action="create-room"]')
  await pPage.waitForSelector('.room-waiting-card.is-active')
  await pPage.waitForSelector('[data-screen="lobby"]', { state: 'hidden' })
  const mobileRoomCode = await pPage.locator('.room-waiting-code').innerText()
  await assertVisibleInViewport(pPage, '.room-waiting-card', 'mobile room invitation')
  await assertHudLayout(pPage, 'online-phone-portrait-waiting')
  await snap(pPage, '27-online-phone-portrait-waiting.png')

  await lPage.goto(url)
  await lPage.waitForSelector('[data-screen="title"].is-active')
  await lPage.tap('[data-action="open-lobby"]')
  await lPage.fill('.lobby-join-input', mobileRoomCode)
  await lPage.tap('[data-action="join-room"]')
  await lPage.waitForSelector('[data-screen="hud"].is-active')
  await lPage.waitForSelector('[data-screen="lobby"]', { state: 'hidden' })
  await pPage.waitForFunction(() => window.__game.roomClient.snapshot?.status === 'playing' && window.__game.roomClient.connectionState === 'connected')
  await assertHudLayout(pPage, 'online-phone-portrait')
  await assertHudLayout(lPage, 'online-phone-landscape')
  const mobileRoomCenter = await projectCell(pPage, 7, 7)
  await pPage.tap('#game', { position: mobileRoomCenter })
  await lPage.waitForFunction(() => window.__game.game.match.board[7 * 15 + 7] === 1)
  await snap(lPage, '28-online-phone-landscape-hud.png')
  await pPage.tap('.hud-pause')
  await pPage.tap('[data-screen="pause"] [data-action="quit"]')
  await pPage.waitForSelector('[data-screen="title"].is-active .resume-banner:not(.is-hidden)')
  if (!(await pPage.locator('.resume-meta').innerText()).includes('炉石')) {
    throw new Error('Opening and leaving an online room discarded the previous offline game')
  }
  console.log('smoke: mobile room join and touch move sync OK')
  await portrait.close()
  await landscape.close()
  }

  // 4. WeChat Mobile Built-in Browser (MicroMessenger) emulation check
  if (profile === 'all' || profile === 'wechat' || profile === 'mobile-wechat') {
    const wechatUa = browserName === 'webkit' ? UA_IOS_WECHAT : UA_ANDROID_WECHAT
    const wechat = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      locale: 'zh-CN',
      userAgent: wechatUa,
      ...(browserName !== 'firefox' ? { isMobile: true } : {}),
    })
    const wPage = await openGame(wechat, errors)
    const wxMeta = await wPage.evaluate(() => {
      document.dispatchEvent(new Event('WeixinJSBridgeReady'))
      return {
        env: window.__game.env,
        quality: window.__game.save.data.quality,
        audioState: window.__game.audio.state,
      }
    })
    if (!wxMeta.env.isWeChat || !wxMeta.env.isMobile || wxMeta.quality !== 'medium') {
      throw new Error(`WeChat mobile detection/quality check failed: ${JSON.stringify(wxMeta)}`)
    }
    await wPage.tap('[data-action="quick-play"]')
    await wPage.waitForSelector('[data-screen="hud"].is-active')
    await wPage.waitForTimeout(550)
    await assertHudLayout(wPage, 'wechat-mobile-hud')

    const wxCenter = await projectCell(wPage, 7, 7)
    await wPage.tap('#game', { position: { x: wxCenter.x, y: wxCenter.y } })
    await wPage.waitForTimeout(1000)
    const wxMoves = (await getState(wPage)).match.moveCount
    if (wxMoves < 2) {
      throw new Error(`Expected player move + Bot reply in WeChat mobile, got ${wxMoves}`)
    }

    // Verify Voice Popover works gracefully in WeChat (chips + text command without Web Speech API crashes)
    await wPage.tap('.hud-voice-btn')
    await wPage.waitForSelector('.voice-popover.is-open')
    await wPage.waitForTimeout(260)
    await wPage.tap('.voice-chip[data-utterance="俯视视角"]')
    await wPage.waitForTimeout(280)
    const wxVoice = await wPage.evaluate(() => ({
      preset: window.__game.game.cam.preset,
      statusText: document.querySelector('.voice-status')?.textContent ?? '',
    }))
    if (wxVoice.preset !== 'top' || !wxVoice.statusText.includes('微信内置浏览器')) {
      throw new Error(`WeChat voice quick chip or fallback copy failed: ${JSON.stringify(wxVoice)}`)
    }
    await snap(wPage, '23-wechat-mobile-hud.png')
    await wPage.tap('.voice-pop-close')
    await wPage.waitForTimeout(180)

    // Verify reload snapshot recovery inside WeChat WebView
    await wPage.reload()
    await wPage.waitForSelector('[data-screen="title"].is-active', { timeout: 30_000 })
    await wPage.waitForSelector('.resume-banner:not(.is-hidden)', { timeout: 5_000 })
    await wechat.close()
    console.log(`smoke: WeChat Mobile (${browserName === 'webkit' ? 'iOS WKWebView' : 'Android WebView'}) emulation OK`)
  }

  if (errors.length) throw new Error(`console/HTTP errors:\n  ${errors.join('\n  ')}`)
  await browser.close()
  cleanup()
  console.log(`smoke: OK (${browserName}/${profile}) — ${shotCount} screenshots written to ${out}/`)
} catch (err) {
  await fail(err?.message ?? String(err))
}
