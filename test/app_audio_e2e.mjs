// Teste (só Windows 11): som de UM aplicativo na transmissão do desktop.
// Um Chrome toca um tom de 440 Hz numa janela "DaTelaTom". O DaTela A transmite essa janela com som,
// o DaTela B assiste e mede o que chega: precisa ter som, e o som tem que ser quase só 440 Hz
// (o resto do PC — música, Discord — não pode vazar).
// Uso: node test/relay.mjs  +  node build.mjs --test  +  node test/app_audio_e2e.mjs
import { _electron as electron, chromium } from 'playwright-core'
import path from 'node:path'
import { writeFileSync } from 'node:fs'
import os from 'node:os'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const tonePage = path.join(os.tmpdir(), 'datela-tom.html')
writeFileSync(tonePage, '<!doctype html><title>DaTelaTom</title><body style="background:#2a6">tom 440 Hz</body>')

const srv = await chromium.launchServer({ executablePath: CHROME, headless: false, args: ['--autoplay-policy=no-user-gesture-required', '--app=file:///' + tonePage.replace(/\\/g, '/')] })
const tone = await chromium.connect(srv.wsEndpoint())
const tp = await tone.newPage(); await tp.goto('file:///' + tonePage.replace(/\\/g, '/'))
await tp.evaluate(() => { const ac = new AudioContext(); const o = ac.createOscillator(); const g = ac.createGain(); g.gain.value = 0.2; o.frequency.value = 440; o.connect(g).connect(ac.destination); o.start() })

const exe = path.resolve('node_modules/electron/dist/electron.exe')
const launch = async (profile, name) => {
  const app = await electron.launch({ executablePath: exe, args: [path.resolve('.')], env: { ...process.env, TELINHA_PROFILE: 'test-' + profile + '-' + Date.now() } })
  const win = await app.firstWindow()
  win.on('pageerror', e => console.log(name, 'PAGEERROR', e.message))
  win.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(name, m.type(), m.text()) })
  await win.waitForFunction(() => window.__telinha && window.desktop)
  await win.evaluate(n => { localStorage.setItem('telinha:name', JSON.stringify(n)) }, name)
  await win.reload()
  await win.waitForFunction(() => window.__telinha)
  return { app, win }
}

const A = await launch('a', 'Ana')
const B = await launch('b', 'Bruno')
const pa = await A.win.evaluate(() => __telinha.me.pin)
await B.win.evaluate(p => __telinha.addFriend(p), pa)
await B.win.waitForSelector('.friend.online', { timeout: 30000 })

// A: abre o seletor, aba Aplicativos, escolhe a janela do tom, som ligado
await A.win.evaluate(() => { __telinha.S.audio = true })
await A.win.click('#goLiveBtn')
await A.win.waitForSelector('#goLiveModal[open]')
await A.win.click('.tabs-seg button[data-tab="window"]')
await A.win.waitForFunction(() => [...document.querySelectorAll('#sourceGrid .source')].some(e => e.textContent.includes('DaTelaTom')), null, { timeout: 15000 })
console.log('rótulo do som:', await A.win.textContent('#audioLabel'))
await A.win.click('#sourceGrid .source:has-text("DaTelaTom")')
await A.win.click('#goLiveConfirm')
await A.win.waitForFunction(() => __telinha.host.stream, null, { timeout: 15000 })
console.log('A transmitindo; trilhas:', await A.win.evaluate(() => __telinha.host.stream.getTracks().map(t => t.kind + ':' + (t.constructor.name))))

await B.win.evaluate(p => __telinha.watch(p), pa)
await B.win.waitForFunction(p => __telinha.conns.get(p)?.audio, pa, { timeout: 30000 })
await B.win.waitForTimeout(2500)

// B: mede pico e quanto da energia está em 440 Hz
const res = await B.win.evaluate(async p => {
  const c = __telinha.conns.get(p)
  const ctx = c.audio.gain.context
  const an = ctx.createAnalyser(); an.fftSize = 8192
  c.audio.gain.connect(an)
  const td = new Float32Array(an.fftSize); const fd = new Float32Array(an.frequencyBinCount)
  let peak = 0; let ratio = 0
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 100))
    an.getFloatTimeDomainData(td); for (const v of td) peak = Math.max(peak, Math.abs(v))
    an.getFloatFrequencyData(fd)
    const bin = Math.round(440 / (ctx.sampleRate / an.fftSize))
    let tot = 0; let tone = 0
    fd.forEach((db, k) => { const pw = Math.pow(10, db / 10); tot += pw; if (Math.abs(k - bin) <= 3) tone += pw })
    ratio = Math.max(ratio, tot ? tone / tot : 0)
  }
  return { peak: +peak.toFixed(3), energiaEm440Hz: +(ratio * 100).toFixed(1) + '%' }
}, pa)
console.log('B recebeu:', JSON.stringify(res))

await A.win.evaluate(() => __telinha.stopShare())
await A.app.close(); await B.app.close(); await tone.close(); await srv.close()
