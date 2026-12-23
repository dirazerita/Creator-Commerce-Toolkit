import path from 'node:path'
import { app, BrowserWindow, Menu, session, shell } from 'electron'
import { initRuntime } from './core/runtime'
import { openDb, closeDb } from './core/db'
import { seedBuiltinTemplates } from './core/templates'
import { markInterruptedJobs, onJobUpdate } from './core/jobs'
import { getSettings } from './core/settings'
import { broadcast } from './core/events'
import { handleMediaProtocol, registerMediaScheme } from './core/media-protocol'
import { registerAppIpc, checkUpdate } from './app-ipc'
import { installErrorReporter } from './core/error-report'
import { registerVideoModule } from './modules/video/ipc'
import { registerClipperModule } from './modules/clipper/ipc'
import { registerSellerModule } from './modules/seller/ipc'
import { runSmokeTest } from './smoke'

const isSmoke = process.argv.includes('--smoke-test')

if (!isSmoke && !app.requestSingleInstanceLock()) {
  app.quit()
}

registerMediaScheme()

function resourcesDir(): string {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources')
}

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#f6f7fb',
    title: 'Creator Commerce Toolkit',
    icon: path.join(resourcesDir(), 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })
  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const allowed = process.env.ELECTRON_RENDERER_URL && url.startsWith(process.env.ELECTRON_RENDERER_URL)
    if (!allowed && !url.startsWith('file://')) e.preventDefault()
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
}

async function bootstrap(): Promise<void> {
  if (isSmoke) {
    const userData = path.join(app.getPath('temp'), `cct-smoke-${Date.now()}`)
    app.setPath('userData', userData)
  }
  initRuntime({
    resourcesDir: resourcesDir(),
    userDataDir: app.getPath('userData'),
    isPackaged: app.isPackaged,
    appVersion: app.getVersion()
  })
  await openDb(path.join(app.getPath('userData'), 'data.sqlite'))
  seedBuiltinTemplates()
  markInterruptedJobs()
  initRuntime({
    resourcesDir: resourcesDir(),
    userDataDir: app.getPath('userData'),
    isPackaged: app.isPackaged,
    appVersion: app.getVersion(),
    whisperCustom: getSettings().whisperBinaryPath
  })

  if (isSmoke) {
    registerVideoModule()
    registerClipperModule()
    registerSellerModule()
    // Pengaman: smoke test tidak boleh menggantung selamanya di CI.
    setTimeout(() => {
      console.error('[smoke] waktu habis')
      app.exit(3)
    }, 15 * 60_000).unref()
    const code = await runSmokeTest()
    closeDb()
    app.exit(code)
    return
  }

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          process.env.ELECTRON_RENDERER_URL
            ? "default-src 'self' http://localhost:* ws://localhost:*; img-src 'self' data: blob: cct-media:; media-src 'self' blob: cct-media:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' http://localhost:*; font-src 'self' data:; connect-src 'self' cct-media: http://localhost:* ws://localhost:*"
            : "default-src 'self'; img-src 'self' data: blob: cct-media:; media-src 'self' blob: cct-media:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; connect-src 'self' cct-media:"
        ]
      }
    })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))

  handleMediaProtocol()
  registerAppIpc()
  registerVideoModule()
  registerClipperModule()
  registerSellerModule()
  onJobUpdate((job) => broadcast('jobs:update', job))
  Menu.setApplicationMenu(null)
  installErrorReporter()
  createWindow()
  if (getSettings().autoCheckUpdate) {
    setTimeout(() => {
      checkUpdate()
        .then((u) => u.hasUpdate && broadcast('app:event', { type: 'update', info: u }))
        .catch(() => undefined)
    }, 8000)
  }
}

app.whenReady().then(bootstrap).catch((err) => {
  console.error('Gagal memulai aplikasi', err)
  app.exit(1)
})

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.on('window-all-closed', () => {
  closeDb()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => closeDb())
