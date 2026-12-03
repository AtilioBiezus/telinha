// Teste do app desktop: duas cópias do Electron (perfis a e b) conversando por um relay local.
import { _electron as electron } from 'playwright-core'
import path from 'node:path'

const exe = path.resolve('node_modules/electron/dist/electron')
const launch = async (profile, name) => {
  const app = await electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', path.resolve('.')],
    env: { ...process.env, TELINHA_PROFILE: 'test-' + profile + '-' + Date.now() }
  })
  const win = await app.firstWindow()
  win.on('pageerror', e => console.log(name, 'PAGEERROR', e.message))
  win.on('console', m => { if (m.type() === 'error') console.log(name, 'console.error', m.text()) })
  await win.waitForFunction(() => window.__telinha && window.desktop)
  await win.evaluate(n => { localStorage.setItem('telinha:name', JSON.stringify(n)) }, name)
  await win.reload()
  await win.waitForFunction(() => window.__telinha)
  return { app, win }
}

const A = await launch('a', 'Ana')
const B = await launch('b', 'Bruno')
const pa = await A.win.evaluate(() => __telinha.me.pin)
console.log('PIN Ana', pa, '| desktop api:', await A.win.evaluate(() => Object.keys(window.desktop).length), 'funções')
await A.win.evaluate(() => { __telinha.S.audio = false }) // Linux de teste não tem áudio de sistema
await B.win.evaluate(p => __telinha.addFriend(p), pa)
await B.win.waitForSelector('.friend.online', { timeout: 30000 })
console.log('Bruno vê Ana online')

// seletor de tela estilo Discord
await A.win.click('#goLiveBtn')
await A.win.waitForSelector('#goLiveModal[open]')
await A.win.click('.tabs-seg button[data-tab="screen"]')
await A.win.waitForSelector('.source', { timeout: 15000 })
const sources = await A.win.$$eval('.source', els => els.map(e => e.textContent))
console.log('Fontes (Telas):', sources)
await A.win.screenshot({ path: 'test/E_picker.png' })
await A.win.click('.source')
await A.win.click('#goLiveConfirm')
await A.win.waitForSelector('#liveBar:not(.hidden)', { timeout: 15000 })
console.log('Ana ao vivo:', await A.win.textContent('#lbTitle'))

await B.win.waitForSelector('.friend.live', { timeout: 15000 })
await B.win.click('.friend.live .f-watch')
await B.win.waitForFunction(() => { const v = document.querySelector('.tile video'); return v && v.videoWidth > 0 }, null, { timeout: 20000 })
await new Promise(r => setTimeout(r, 3000))
console.log('Bruno recebendo:', await B.win.evaluate(() => { const v = document.querySelector('.tile video'); return [v.videoWidth, v.videoHeight] }))

// atalho global / tray: simula a ação de parar pela bandeja
await A.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('tray-action', 'stop'))
await A.win.waitForSelector('#liveBar.hidden', { state: 'attached', timeout: 10000 })
console.log('Parou pela bandeja OK')

// atalho: volta a transmitir a mesma fonte sem abrir nada
await A.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut', 'stream'))
await A.win.waitForSelector('#liveBar:not(.hidden)', { timeout: 15000 })
await B.win.waitForFunction(() => { const v = document.querySelector('.tile video'); return v && v.videoWidth > 0 && document.querySelector('.tile').classList.contains('playing') }, null, { timeout: 20000 })
console.log('Atalho reiniciou a transmissão e Bruno voltou a ver')

// pop-out
await B.win.hover('.tile')
const [pop] = await Promise.all([B.app.waitForEvent('window'), B.win.click('.tile .b-pop')])
await pop.waitForFunction(() => { const v = document.querySelector('video'); return v && v.videoWidth > 0 }, null, { timeout: 10000 })
console.log('Pop-out mostrando vídeo:', await pop.evaluate(() => document.querySelector('video').videoWidth))
const onTop = await B.win.evaluate(p => window.desktop.popoutOnTop('pop-' + p, true), pa)
console.log('Pop-out fixada no topo:', onTop)
await B.win.screenshot({ path: 'test/E_stage.png' })
await A.win.screenshot({ path: 'test/E_host.png' })

// configurações
await B.win.click('#settingsBtn')
await B.win.click('.set-nav button[data-pane="keys"]')
await B.win.screenshot({ path: 'test/E_settings.png' })
console.log('Atalhos registrados:', await B.win.evaluate(() => window.desktop.setShortcuts({ stream: 'CommandOrControl+Shift+F9', mute: '' })))

await A.app.close(); await B.app.close()
console.log('FIM')
