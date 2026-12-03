// Gera as capturas de tela da Microsoft Store (1920×1080) sem mostrar nada do PC de verdade:
// a interface do desktop roda no Chrome com uma ponte `window.desktop` falsa, um "jogo" desenhado
// num canvas no lugar da tela capturada e três amigos fictícios conversando por um relay local.
//
// Uso:
//   node test/relay.mjs            (em outro terminal)
//   node build.mjs --test
//   (cd web && python -m http.server 8081)
//   node test/screenshots.mjs [caminho-do-chrome]
//   node build.mjs                 (volta o web/index.html de produção)
// Saída: store/screenshots/*.png
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'

const CHROME = process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const URL = 'http://localhost:8081/test.html'
const OUT = 'store/screenshots'
mkdirSync(OUT, { recursive: true })

// Roda dentro da página, antes do app: cena de jogo animada + ponte do desktop falsa.
const FAKE = () => {
  function drawGame (g, W, H, t) {
    const s = W / 1920
    const sky = g.createLinearGradient(0, 0, 0, H * 0.62)
    sky.addColorStop(0, '#1a1446'); sky.addColorStop(0.55, '#6b2f7a'); sky.addColorStop(1, '#f2875a')
    g.fillStyle = sky; g.fillRect(0, 0, W, H)
    g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(W * 0.5, H * 0.5, 150 * s, 0, Math.PI * 2); g.fill()
    const hills = [['#3b1f5c', 0.47, 90, 0.002], ['#2a1645', 0.53, 70, 0.004], ['#1b0f30', 0.6, 50, 0.007]]
    for (const [c, y, amp, sp] of hills) {
      g.fillStyle = c; g.beginPath(); g.moveTo(0, H)
      for (let x = 0; x <= W; x += 20 * s) g.lineTo(x, H * y - Math.abs(Math.sin((x / s) * 0.004 + t * sp)) * amp * s - Math.sin((x / s) * 0.011 + t * sp * 2) * amp * 0.4 * s)
      g.lineTo(W, H); g.fill()
    }
    // estrada em perspectiva
    const hy = H * 0.6
    g.fillStyle = '#14101f'; g.beginPath(); g.moveTo(W * 0.48, hy); g.lineTo(W * 0.52, hy); g.lineTo(W * 0.95, H); g.lineTo(W * 0.05, H); g.fill()
    g.strokeStyle = '#ff4fd8'; g.lineWidth = 6 * s
    g.beginPath(); g.moveTo(W * 0.48, hy); g.lineTo(W * 0.05, H); g.moveTo(W * 0.52, hy); g.lineTo(W * 0.95, H); g.stroke()
    g.fillStyle = '#ffe9a8'
    for (let i = 0; i < 12; i++) {
      const p = ((i / 12) + (t * 0.0012) % (1 / 12)) % 1
      const z = p * p; const y = hy + (H - hy) * z; const w = (4 + 18 * z) * s; const hgt = (6 + 60 * z) * s
      g.fillRect(W / 2 - w / 2, y, w, hgt)
    }
    // carro
    const cx = W / 2 + Math.sin(t * 0.0015) * 120 * s; const cy = H * 0.82
    g.fillStyle = '#00e1ff'; g.fillRect(cx - 130 * s, cy, 260 * s, 70 * s)
    g.fillStyle = '#0a7e99'; g.fillRect(cx - 90 * s, cy - 45 * s, 180 * s, 50 * s)
    g.fillStyle = '#ff3b6b'; g.fillRect(cx - 120 * s, cy + 20 * s, 40 * s, 16 * s); g.fillRect(cx + 80 * s, cy + 20 * s, 40 * s, 16 * s)
    g.fillStyle = '#05030a'; g.fillRect(cx - 140 * s, cy + 60 * s, 60 * s, 30 * s); g.fillRect(cx + 80 * s, cy + 60 * s, 60 * s, 30 * s)
    // HUD
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(40 * s, 40 * s, 330 * s, 120 * s); g.fillRect(W - 300 * s, 40 * s, 260 * s, 120 * s); g.fillRect(W - 380 * s, H - 170 * s, 340 * s, 130 * s)
    g.fillStyle = '#fff'; g.font = `bold ${44 * s}px Segoe UI, sans-serif`
    g.fillText('VOLTA 2/3', 70 * s, 100 * s)
    g.font = `${30 * s}px Segoe UI, sans-serif`; g.fillText('1:12.4' + (Math.floor(t / 100) % 10), 70 * s, 142 * s)
    g.font = `bold ${72 * s}px Segoe UI, sans-serif`; g.fillText('1º', W - 260 * s, 128 * s)
    g.font = `${28 * s}px Segoe UI, sans-serif`; g.fillText('de 8', W - 150 * s, 128 * s)
    g.font = `bold ${76 * s}px Segoe UI, sans-serif`; g.fillText(String(180 + Math.round(Math.sin(t * 0.002) * 12)), W - 350 * s, H - 70 * s)
    g.font = `${30 * s}px Segoe UI, sans-serif`; g.fillText('km/h', W - 180 * s, H - 70 * s)
  }
  function drawWindow (g, W, H, title, color) {
    g.fillStyle = '#f3f3f3'; g.fillRect(0, 0, W, H)
    g.fillStyle = color; g.fillRect(0, 0, W, H * 0.09)
    g.fillStyle = '#fff'; g.font = `${H * 0.05}px Segoe UI, sans-serif`; g.fillText(title, W * 0.03, H * 0.065)
    g.fillStyle = '#d6d6d6'
    for (let i = 0; i < 9; i++) g.fillRect(W * 0.05, H * (0.16 + i * 0.08), W * (0.4 + ((i * 37) % 50) / 100), H * 0.035)
  }
  const thumb = (fn) => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; fn(c.getContext('2d'), 320, 180); return c.toDataURL('image/png') }
  const icon = (color) => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.fillStyle = color; g.beginPath(); g.arc(16, 16, 14, 0, 7); g.fill(); return c.toDataURL() }

  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080
    const g = c.getContext('2d'); const t0 = performance.now()
    setInterval(() => drawGame(g, 1920, 1080, performance.now() - t0), 33)
    drawGame(g, 1920, 1080, 0)
    const vs = c.captureStream(30)
    const ac = new AudioContext(); const o = ac.createOscillator(); const gain = ac.createGain(); gain.gain.value = 0.02
    const d = ac.createMediaStreamDestination(); o.connect(gain).connect(d); o.start()
    return new MediaStream([...vs.getVideoTracks(), ...d.stream.getAudioTracks()])
  }
  const noop = () => {}
  let sources = null
  window.desktop = {
    isDesktop: true,
    getSources: async () => sources || (sources = [
      { id: 'screen:0', name: 'Tela 1', isScreen: true, thumbnail: thumb((g, W, H) => drawGame(g, W, H, 900)) },
      { id: 'window:1', name: 'Corrida Neon', isScreen: false, icon: icon('#ff4fd8'), thumbnail: thumb((g, W, H) => drawGame(g, W, H, 2400)) },
      { id: 'window:2', name: 'Editor de fotos', isScreen: false, icon: icon('#2f80ed'), thumbnail: thumb((g, W, H) => drawWindow(g, W, H, 'Editor de fotos', '#2f80ed')) },
      { id: 'window:3', name: 'Planilha de gastos da viagem', isScreen: false, icon: icon('#1e8e3e'), thumbnail: thumb((g, W, H) => drawWindow(g, W, H, 'Planilha de gastos', '#1e8e3e')) },
      { id: 'window:4', name: 'Anotações', isScreen: false, icon: icon('#f2a900'), thumbnail: thumb((g, W, H) => drawWindow(g, W, H, 'Anotações', '#f2a900')) }
    ]),
    selectSource: async () => true,
    setLive: noop, setPrefs: noop, showWindow: noop, flash: noop, notify: noop,
    setShortcuts: async () => ({ stream: true, mute: true }),
    setAutostart: async () => true,
    popoutOnTop: async () => true,
    appInfo: async () => ({ version: '1.0.0', packaged: true, store: true }),
    installUpdate: noop,
    onTrayAction: () => noop, onShortcut: () => noop, onNotificationClick: () => noop, onPopoutClosed: () => noop, onUpdateReady: () => noop
  }
}

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream']
})
async function person (name, color) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 })
  await ctx.addInitScript(FAKE)
  await ctx.addInitScript(([n, c]) => {
    if (!localStorage.getItem('telinha:name')) { localStorage.setItem('telinha:name', JSON.stringify(n)); localStorage.setItem('telinha:color', JSON.stringify(c)) }
  }, [name, color])
  const page = await ctx.newPage()
  page.on('pageerror', e => console.log(name, 'PAGEERROR', e.message))
  await page.goto(URL)
  await page.waitForFunction(() => window.__telinha?.me?.pin)
  return page
}
const shot = async (page, file) => { await page.addStyleTag({ content: '#toasts{display:none!important}' }); await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/${file}` }); console.log('ok', file) }

const ana = await person('Ana', '#ec4899')
const bruno = await person('Bruno', '#22c55e')
const eu = await person('Lucas', '#3b82f6')
const pinAna = await ana.evaluate(() => __telinha.me.pin)
const pinBruno = await bruno.evaluate(() => __telinha.me.pin)

await eu.evaluate(([a, b]) => { __telinha.addFriend(a); __telinha.addFriend(b) }, [pinAna, pinBruno])
await bruno.evaluate(a => __telinha.addFriend(a), pinAna)
await eu.waitForFunction(n => [...__telinha.conns.values()].filter(c => c.online).length === n, 2, { timeout: 30000 })

const sources = await ana.evaluate(() => window.desktop.getSources())
await ana.evaluate(s => __telinha.startShare(s), sources.find(s => s.name === 'Corrida Neon'))
await eu.waitForFunction(p => __telinha.conns.get(p)?.thumbUrl, pinAna, { timeout: 40000 })

// 1. Início: amigos, Ana ao vivo com miniatura
await shot(eu, '1-inicio.png')

// 2. Assistindo a Ana (Bruno também assiste, pra aparecer na lista de espectadores)
await bruno.evaluate(p => __telinha.watch(p), pinAna)
await eu.evaluate(p => __telinha.watch(p), pinAna)
await eu.waitForFunction(() => [...document.querySelectorAll('video')].some(v => v.videoWidth > 0 && !v.paused), null, { timeout: 30000 })
await ana.waitForFunction(() => __telinha.host.guests.size >= 2 && [...__telinha.host.guests.values()].filter(g => g.watching).length >= 2, null, { timeout: 20000 })
await eu.waitForTimeout(3000)
await shot(eu, '2-assistindo.png')

// 3. Seletor de tela estilo Discord (no PC do Bruno)
await bruno.click('#goLiveBtn')
await bruno.waitForSelector('#goLiveModal[open]')
await bruno.click('.tabs-seg button[data-tab="window"]')
await bruno.waitForSelector('#sourceGrid .source')
await bruno.click('#sourceGrid .source')
await shot(bruno, '3-seletor.png')

// 4. Configurações de transmissão
await eu.click('#settingsBtn')
await eu.click('[data-pane="stream"]')
await shot(eu, '4-configuracoes.png')

await browser.close()
