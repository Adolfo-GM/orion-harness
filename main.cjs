// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
'use strict'
const {
  app,
  BrowserWindow,
  Menu,
  ipcMain,
  dialog,
  session,
  protocol,
  safeStorage,
  shell,
  nativeImage,
} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
// No application web content is loaded from a remote location.

app.setName('Orion Harness')
app.setAppUserModelId('com.orionlabs.harness')
app.enableSandbox()
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
protocol.registerSchemesAsPrivileged([
  { scheme: 'orion', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const origin = 'orion://app/index.html'
let main,
  workspace,
  dirty = false,
  confirmed = false
const iconPath = path.join(__dirname, 'assets', process.platform === 'win32' ? 'orion.ico' : 'orion.png')
function emit(e) {
  if (main && !main.isDestroyed() && !main.webContents.isDestroyed()) main.webContents.send('orion:event', e)
}

async function init() {
  const { Workspace } = await import('./lib/workspace.mjs')
  const data = app.getPath('userData')
  const assets = path.join(__dirname, 'assets')
  const llama = app.isPackaged
    ? path.join(process.resourcesPath, 'llama')
    : process.env.ORION_LLAMA_DIR ||
      path.resolve(__dirname, '..', 'bin', process.platform + '-' + process.arch)
  const mime = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript',
    css: 'text/css',
    png: 'image/png',
    woff2: 'font/woff2',
  }
  const permitted = new Map()
  for (const name of [
    'index.html',
    'styles.css',
    'surfaces.css',
    'app.js',
    'inter.woff2',
    'ibm.woff2',
    'pixel.woff2',
  ])
    permitted.set('/' + name, path.join(__dirname, 'ui', name))
  for (const name of ['mark.png', 'night.png', 'traveler.png', 'orion.png'])
    permitted.set('/' + name, path.join(assets, name))
  protocol.handle('orion', async req => {
    const url = new URL(req.url)
    const file = permitted.get(url.pathname)
    if (url.hostname !== 'app' || !file || req.method !== 'GET')
      return new Response('Not found', { status: 404 })
    return new Response(await fs.promises.readFile(file), {
      headers: {
        'Content-Type': mime[path.extname(file).slice(1)],
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      },
    })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.on('will-download', event => event.preventDefault())
  const choose = async options => {
    const { canceled, filePaths } = await dialog.showOpenDialog(main, options)
    return canceled ? [] : filePaths
  }
  workspace = new Workspace({
    data,
    version: app.getVersion(),
    vault: safeStorage,
    llama,
    emit,
    protectedPaths: [data, __dirname, process.resourcesPath, path.dirname(process.execPath), llama],
    pickFolders: () =>
      choose({
        title: 'Choose project folders',
        buttonLabel: 'Add folders',
        properties: ['openDirectory', 'multiSelections', 'createDirectory'],
      }),
    pickModels: () =>
      choose({
        title: 'Open a trusted GGUF model',
        buttonLabel: 'Add model',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'GGUF models', extensions: ['gguf'] }],
      }),
    openLink: url => shell.openExternal(url),
    confirmLink: async url =>
      (
        await dialog.showMessageBox(main, {
          type: 'question',
          message: 'Open this link in your browser?',
          detail: url,
          buttons: ['Cancel', 'Open link'],
          defaultId: 0,
          cancelId: 0,
        })
      ).response === 1,
  })
  await workspace.store.init()
  ipcMain.handle('orion:action', async (event, op, args) => {
    if (
      !main ||
      event.sender !== main.webContents ||
      event.senderFrame !== main.webContents.mainFrame ||
      event.senderFrame.url !== origin
    )
      return { error: 'Untrusted window.' }
    try {
      if (op === 'window') {
        switch (args.action) {
          case 'min':
            main.minimize()
            break
          case 'max':
            main.isMaximized() ? main.unmaximize() : main.maximize()
            break
          case 'close':
            main.close()
            break
          case 'dirty':
            dirty = !!args.value
            break
          default:
            throw Error('Invalid window action.')
        }
        return { value: true }
      }
      return { value: await workspace.dispatch(op, args) }
    } catch (e) {
      return { error: e.message || 'Action failed.' }
    }
  })
  if (process.platform === 'darwin') {
    app.dock.setIcon(nativeImage.createFromPath(path.join(assets, 'orion.png')))
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        {
          label: 'View',
          submenu: [
            { role: 'resetZoom' },
            { role: 'zoomIn' },
            { role: 'zoomOut' },
            { role: 'togglefullscreen' },
          ],
        },
        { role: 'windowMenu' },
      ]),
    )
  } else Menu.setApplicationMenu(null)
  main = new BrowserWindow({
    title: 'Orion Harness',
    width: 1340,
    height: 870,
    minWidth: 850,
    minHeight: 610,
    backgroundColor: '#050506',
    icon: iconPath,
    show: false,
    frame: process.platform === 'darwin',
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 18, y: 18 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  })
  main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  main.webContents.on('will-navigate', e => e.preventDefault())
  main.webContents.on('will-attach-webview', e => e.preventDefault())
  main.webContents.on('render-process-gone', () => workspace?.shutdown())
  main.on('maximize', () => emit({ type: 'maximized', value: true }))
  main.on('unmaximize', () => emit({ type: 'maximized', value: false }))
  main.on('close', event => {
    if (confirmed || (!dirty && !workspace.runs.size && ![...workspace.terminals.values()].some(t => t.job)))
      return
    event.preventDefault()
    dialog
      .showMessageBox(main, {
        type: 'question',
        message: 'Close Orion Harness?',
        detail: 'Active work will stop and unsaved editor changes will be lost.',
        buttons: ['Keep open', 'Close'],
        cancelId: 0,
        defaultId: 0,
      })
      .then(({ response }) => {
        if (response === 1) {
          confirmed = true
          main.close()
        }
      })
  })
  main.on('closed', () => {
    main = null
    workspace?.shutdown()
  })
  main.once('ready-to-show', () => main.show())
  await main.loadURL(origin)
}
const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()
else {
  app.on('second-instance', () => {
    if (main) {
      if (main.isMinimized()) main.restore()
      main.show()
      main.focus()
    }
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => workspace?.shutdown())
  app
    .whenReady()
    .then(init)
    .catch(e => {
      dialog.showErrorBox('Orion Harness could not start', e.message)
      app.quit()
    })
}
