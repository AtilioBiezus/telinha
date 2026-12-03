// DaTela — processo principal do Electron
// Cuida da janela, bandeja, seletor de tela, atalhos globais, notificações e atualizações.
'use strict'

const {
  app, BrowserWindow, Tray, Menu, ipcMain, desktopCapturer, session, globalShortcut,
  Notification, nativeImage, shell, screen
} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

// Perfil separado (útil para rodar duas cópias no mesmo PC para teste: TELINHA_PROFILE=b)
if (process.env.TELINHA_PROFILE) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Telinha-' + process.env.TELINHA_PROFILE))
} else {
  // O app se chamava Telinha: manter a mesma pasta de dados (PIN, amigos, configurações) depois da troca para DaTela
  app.setPath('userData', path.join(app.getPath('appData'), 'Telinha'))
}

// Não deixar o Windows/Chromium "economizar" a captura quando o jogo cobre a janela ou ela está minimizada
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
// Captura via Windows Graphics Capture (melhor para jogos em DirectX)
app.commandLine.appendSwitch('enable-features', 'AllowWgcScreenCapturer,AllowWgcWindowCapturer')

const ASSETS = path.join(__dirname, 'assets')
const RENDERER = process.env.TELINHA_RENDERER || path.join(__dirname, '..', 'renderer-dist', 'index.html')
const startHidden = process.argv.includes('--hidden')

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

app.setAppUserModelId('com.telinha.app')

let win = null
let tray = null
let quitting = false
let pendingSource = null // fonte escolhida no seletor, usada no próximo getDisplayMedia
let liveState = { live: false, title: '' }
let prefs = { minimizeToTray: true, notifications: true }
let trayHintShown = false
const popouts = new Map() // frameName -> BrowserWindow

const img = name => nativeImage.createFromPath(path.join(ASSETS, name))

function showWindow () {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow () {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    width: Math.min(1360, width - 80),
    height: Math.min(860, height - 60),
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'DaTela',
    icon: img('icon.png'),
    backgroundColor: '#1e1f22',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1a1b1e', symbolColor: '#b5bac1', height: 34 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false
    }
  })

  win.loadFile(RENDERER, { search: process.env.TELINHA_QUERY || '' })
  win.once('ready-to-show', () => { if (!startHidden) win.show() })

  win.on('close', e => {
    if (quitting || !prefs.minimizeToTray) return
    e.preventDefault()
    win.hide()
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true
      new Notification({
        title: 'O DaTela continua aberto',
        body: 'Ela fica na bandeja (perto do relógio) pra avisar quando alguém entrar ao vivo.',
        icon: img('icon.png'), silent: true
      }).show()
    }
  })
  win.on('closed', () => { win = null })

  // Links externos abrem no navegador; janelas "pop-out" de transmissão abrem como janelas do app.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (frameName && frameName.startsWith('pop-')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 720, height: 430, minWidth: 320, minHeight: 200,
          title: 'DaTela', icon: img('icon.png'), backgroundColor: '#000000',
          autoHideMenuBar: true,
          webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true }
        }
      }
    }
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('did-create-window', (child, { frameName }) => {
    popouts.set(frameName, child)
    child.setMenuBarVisibility(false)
    child.on('closed', () => {
      popouts.delete(frameName)
      win?.webContents.send('popout-closed', frameName)
    })
  })

  // Seletor de tela próprio: o renderer escolhe a fonte antes de chamar getDisplayMedia.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const sel = pendingSource
    pendingSource = null
    if (!sel) { callback({}); return }
    const result = { video: { id: sel.id, name: sel.name } }
    if (sel.audio && request.audioRequested) result.audio = 'loopback'
    callback(result)
  }, { useSystemPicker: false })

  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['media', 'display-capture', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission))
  })
}

// ---------- bandeja ----------
function buildTrayMenu () {
  return Menu.buildFromTemplate([
    { label: 'Abrir DaTela', click: showWindow },
    { type: 'separator' },
    liveState.live
      ? { label: 'Parar transmissão', click: () => win?.webContents.send('tray-action', 'stop') }
      : { label: 'Transmitir tela…', click: () => { showWindow(); win?.webContents.send('tray-action', 'golive') } },
    { label: 'Silenciar todas as telas', click: () => win?.webContents.send('tray-action', 'muteAll') },
    { type: 'separator' },
    { label: 'Sair do DaTela', click: () => { quitting = true; app.quit() } }
  ])
}

function updateTray () {
  if (!tray) return
  tray.setImage(img(liveState.live ? 'tray-live.png' : 'tray.png'))
  tray.setToolTip(liveState.live ? `DaTela — AO VIVO: ${liveState.title}` : 'DaTela')
  tray.setContextMenu(buildTrayMenu())
  if (win && process.platform === 'win32') {
    win.setOverlayIcon(liveState.live ? img('overlay-live.png') : null, liveState.live ? 'Ao vivo' : '')
  }
}

function createTray () {
  tray = new Tray(img('tray.png'))
  tray.on('click', showWindow)
  tray.on('double-click', showWindow)
  updateTray()
}

// ---------- IPC ----------
ipcMain.handle('get-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['window', 'screen'], thumbnailSize: { width: 400, height: 225 }, fetchWindowIcons: true
  })
  const displays = screen.getAllDisplays()
  return sources
    .filter(s => s.name && !/^DaTela$/.test(s.name))
    .map(s => {
      const isScreen = s.id.startsWith('screen:')
      let name = s.name
      if (isScreen) {
        const idx = displays.findIndex(d => String(d.id) === s.display_id)
        name = displays.length > 1 ? `Tela ${idx >= 0 ? idx + 1 : ''}`.trim() : 'Tela inteira'
      }
      return {
        id: s.id, name, isScreen,
        thumbnail: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL(),
        icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null
      }
    })
})

// ---------- som de um aplicativo só (Windows 11 / build 20348+) ----------
// Ao transmitir uma JANELA com som, captura só o som do programa dono dela (e dos processos filhos),
// em vez do som do PC inteiro, que levaria junto a call do Discord e daria eco pra quem assiste.
// O PCM (16 bits, estéreo, 48 kHz) vai pro renderer por IPC e vira uma trilha de áudio da transmissão.
let appAudio = null
let windowPidFn = null
function appAudioSupported () {
  return process.platform === 'win32' && Number(os.release().split('.')[2] || 0) >= 20348
}
function windowPid (sourceId) {
  const m = /^window:(\d+):/.exec(sourceId)
  if (!m || !appAudioSupported()) return 0
  try {
    if (!windowPidFn) {
      const koffi = require('koffi')
      const fn = koffi.load('user32.dll').func('uint32 __stdcall GetWindowThreadProcessId(uintptr hWnd, _Out_ uint32 *pid)')
      windowPidFn = hwnd => { const out = [0]; fn(hwnd, out); return out[0] }
    }
    return windowPidFn(Number(m[1])) || 0
  } catch { return 0 }
}
function stopAppAudio () {
  if (!appAudio) return
  try { appAudio.stop() } catch {}
  appAudio = null
}
function startAppAudio (pid, wc) {
  stopAppAudio()
  const { LoopbackCapture } = require('loopback-capture')
  const cap = new LoopbackCapture()
  cap.start(pid, chunk => { if (!wc.isDestroyed()) wc.send('app-audio', chunk) })
  appAudio = cap
}

ipcMain.handle('select-source', (e, sel) => {
  stopAppAudio()
  pendingSource = sel && sel.id ? { id: String(sel.id), name: String(sel.name || ''), audio: !!sel.audio } : null
  // sel.appAudio: o renderer consegue montar a trilha a partir do PCM (MediaStreamTrackGenerator)
  if (!pendingSource || !pendingSource.audio || !sel.appAudio || !pendingSource.id.startsWith('window:')) return { appAudio: false }
  const pid = windowPid(pendingSource.id)
  if (!pid || pid === process.pid) return { appAudio: false, fallback: true }
  try {
    startAppAudio(pid, e.sender)
    pendingSource.audio = false // o getDisplayMedia pega só o vídeo; o som vem daqui
    return { appAudio: true }
  } catch (err) {
    return { appAudio: false, fallback: true, error: String(err && err.message || err) }
  }
})
ipcMain.on('stop-app-audio', stopAppAudio)

ipcMain.on('set-live', (_e, s) => { liveState = { live: !!s.live, title: String(s.title || '') }; updateTray() })
ipcMain.on('set-prefs', (_e, p) => { prefs = { ...prefs, ...p } })
ipcMain.on('show-window', showWindow)
ipcMain.on('flash', () => { if (win && !win.isFocused()) win.flashFrame(true) })

ipcMain.on('notify', (_e, n) => {
  if (!Notification.isSupported()) return
  const notif = new Notification({ title: String(n.title || 'DaTela'), body: String(n.body || ''), icon: img('icon.png'), silent: true })
  notif.on('click', () => { showWindow(); win?.webContents.send('notification-click', n.tag || null) })
  notif.show()
})

ipcMain.handle('set-shortcuts', (_e, map) => {
  globalShortcut.unregisterAll()
  const result = {}
  for (const [name, accel] of Object.entries(map || {})) {
    if (!accel) { result[name] = true; continue }
    try {
      result[name] = globalShortcut.register(accel, () => win?.webContents.send('shortcut', name))
    } catch { result[name] = false }
  }
  return result
})

ipcMain.handle('set-autostart', (_e, on) => {
  if (!app.isPackaged || process.windowsStore) return false
  app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] })
  return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
})

ipcMain.handle('popout-on-top', (_e, frameName, on) => {
  const w = popouts.get(frameName)
  if (!w) return false
  w.setAlwaysOnTop(!!on, 'screen-saver')
  return w.isAlwaysOnTop()
})

ipcMain.handle('app-info', () => ({ version: app.getVersion(), packaged: app.isPackaged, store: !!process.windowsStore, appAudio: appAudioSupported() }))
ipcMain.on('install-update', () => { quitting = true; try { require('electron-updater').autoUpdater.quitAndInstall() } catch {} })

// ---------- atualizações automáticas (via GitHub Releases, se configurado) ----------
function setupUpdates () {
  if (!app.isPackaged || process.windowsStore) return // na Microsoft Store quem atualiza é a própria Store
  const cfg = path.join(process.resourcesPath, 'app-update.yml')
  if (!fs.existsSync(cfg) || fs.readFileSync(cfg, 'utf8').includes('SEU_USUARIO_GITHUB')) return
  try {
    const { autoUpdater } = require('electron-updater')
    autoUpdater.autoDownload = true
    autoUpdater.on('update-downloaded', info => win?.webContents.send('update-ready', info.version))
    autoUpdater.on('error', () => {})
    autoUpdater.checkForUpdates().catch(() => {})
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000)
  } catch {}
}

// ---------- ciclo de vida ----------
app.on('second-instance', showWindow)
app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => { globalShortcut.unregisterAll(); stopAppAudio() })
app.on('window-all-closed', () => { if (quitting || !prefs.minimizeToTray) app.quit() })

app.whenReady().then(() => {
  createWindow()
  createTray()
  setupUpdates()
})
