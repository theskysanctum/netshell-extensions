'use strict'

// NetStar Disc Loader: reads a disc in a drive and starts its ROM with the emulator its platform asks for.
//
// A folder counts as a disc when it holds three files:
//
//   root   marks the folder as a disc this loader owns; its content is not read
//   emu    the platform key, in NetStar Shell's ROM folder scheme (psx, saturn, gamecube, ...)
//   rom    one line: the ROM file, relative to the disc folder
//
// A drive is read whole: each drive's root and every folder under it are checked, so a disc can sit
// at the root or inside folders. Discs that share a folder form a collection, and that folder's
// path is the collection's name.
//
// The key picks the emulator through netstar-core, which detects what is installed and maps the
// platform to its own emulator or to a RetroArch core. Nothing here starts a download or reads the
// web: the disc is the only source.
//
// NETSTAR_DISC_ROOT points the scan at one folder instead of the drives, so the format can be
// tried without a disc. It is a test seam, not a setting.

const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const core = require('./vendor/netstar-core')

const MARKER = 'root'
const EMU_FILE = 'emu'
const ROM_FILE = 'rom'
// A disc sits a folder or two down; a deep or huge tree must not hold the window.
const MAX_DEPTH = 4
const MAX_FOLDERS = 2000

let mainWindow = null

/** The first line of a small text file, or '' when there is none. */
function firstLine(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0] || ''
  } catch {
    return ''
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile()
  } catch {
    return false
  }
}

function isDirectory(target) {
  try {
    return fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

/**
 * Every drive on this PC with its volume label; a folder instead when the test seam is set.
 * A network drive (type 4) is skipped: it is not a disc, and a drive that is away can hold the
 * scan for seconds.
 */
function drives() {
  const fixed = String(process.env.NETSTAR_DISC_ROOT || '').trim()
  if (fixed) return [{ root: path.resolve(fixed), label: '', test: true }]

  let text = ''
  try {
    text = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', "[System.IO.DriveInfo]::GetDrives() | ForEach-Object { '{0}|{1}|{2}' -f $_.Name.Substring(0,2), $_.DriveType, $_.VolumeLabel }"],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 },
    )
  } catch {
    return []
  }

  const found = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z]:)\|([^|]*)\|(.*)$/.exec(line.trim())
    if (!match) continue
    if (match[2].trim() === 'Network') continue
    found.push({ root: `${match[1]}\\`, label: match[3].trim(), test: false })
  }
  return found
}

/**
 * The folders NetStar Shell installs emulators in: the shared emulators folder from gaming.json, one
 * level into it, and the folder itself. That file is the one Settings → Advanced writes, so an
 * emulator the launcher already uses is found here too. The default matches NetStar Shell's own.
 */
function netStarEmulatorRoots() {
  const file = path.join(app.getPath('appData'), 'netstar-shell', 'gaming.json')
  let saved = {}
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8')) || {}
  } catch {
    saved = {}
  }
  const root = String(saved.emulatorsRoot || '').trim() || path.join(os.homedir(), 'NetStar Shell', 'Emulators')

  const roots = []
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory()) roots.push(path.join(root, entry.name))
    }
  } catch {
    // Nothing installed there yet: the folder below is still worth a look.
  }
  roots.push(root)
  return roots
}

/** The emulator each platform opens in, as NetStar Shell's own registry keeps it; null when unset. */
function netStarRegistry() {
  const file = path.join(app.getPath('appData'), 'NetStar ROMs', 'emulators.json')
  try {
    return fs.existsSync(file) ? core.EmulatorRegistry.load(file) : null
  } catch {
    return null
  }
}

/** One disc read from its folder, with the collection folder that holds it. */
function readDisc(drive, folder, found, registry) {
  const key = firstLine(path.join(folder, EMU_FILE))
  const rom = firstLine(path.join(folder, ROM_FILE))
  const platform = key ? core.platforms.find(key) : null
  const romPath = rom ? path.join(folder, rom) : ''
  const launcher = platform ? core.library.launcherFor(platform.slug, { registry, found }) : null
  // The drive root is no collection; a folder below it names the collection its discs share.
  const atRoot = path.resolve(folder) === path.resolve(drive.root)
  const parent = atRoot ? '' : path.relative(drive.root, path.dirname(folder))

  const problems = []
  if (!key) problems.push('The emu file is missing or empty.')
  else if (!platform) problems.push(`"${key}" is not a platform key NetStar Shell knows.`)
  else if (!launcher) problems.push(`No emulator for ${platform.name} yet. Install one, or RetroArch.`)
  if (!rom) problems.push('The rom file is missing or empty.')
  else if (!fs.existsSync(romPath)) problems.push(`${rom} is not in the disc folder.`)

  return {
    drive: drive.test ? 'Folder' : drive.root.slice(0, 2),
    label: drive.label,
    collection: parent === '' || parent === '.' ? '' : parent.split(path.sep).join(' / '),
    folder,
    name: path.basename(folder),
    key,
    slug: platform ? platform.slug : '',
    platform: platform ? platform.name : '',
    rom,
    romPath,
    emulator: launcher ? core.library.launcherName(launcher) : '',
    error: problems.join(' '),
  }
}

/** Every disc under one drive, the drive's own root folder included, grouped by collection. */
function discsUnder(drive, found, registry) {
  const discs = []
  let budget = MAX_FOLDERS

  const walk = (folder, depth) => {
    if (budget <= 0) return
    budget -= 1
    if (isFile(path.join(folder, MARKER))) discs.push(readDisc(drive, folder, found, registry))

    if (depth >= MAX_DEPTH) return
    let entries = []
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return
    }
    for (const entry of entries) {
      if (budget <= 0) return
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (entry.name.startsWith('.')) continue
      walk(path.join(folder, entry.name), depth + 1)
    }
  }

  walk(drive.root, 0)
  return discs
}

/**
 * What tells the window that a drive came or went: the drive roots themselves, and whether each
 * root carries the disc marker. A letter or marker that differs is a change, so a disc pushed into
 * a drive that keeps its letter is seen too. This is a handful of checks, not a scan.
 */
function watchSignature() {
  const fixed = String(process.env.NETSTAR_DISC_ROOT || '').trim()
  if (fixed) {
    const root = path.resolve(fixed)
    return `${root}|${isFile(path.join(root, MARKER)) ? 1 : 0}`
  }

  const parts = []
  for (let code = 65; code <= 90; code += 1) {
    const root = `${String.fromCharCode(code)}:\\`
    if (!fs.existsSync(root)) continue
    parts.push(`${root}${isFile(path.join(root, MARKER)) ? '*' : ''}`)
  }
  return parts.join(' ')
}

let lastSignature = ''

function scan() {
  lastSignature = watchSignature()
  // RetroArch and the rest are looked for in NetStar Shell's emulators folder as well as the usual places.
  const found = core.wiring.detectEmulators({ extraRoots: netStarEmulatorRoots() })
  const registry = netStarRegistry()
  const discs = []
  for (const drive of drives()) {
    if (!isDirectory(drive.root)) continue
    discs.push(...discsUnder(drive, found, registry))
  }
  return { discs, emulators: found.length }
}

/** A path without its trailing separators, so a drive root "H:\\" matches "H:\\folder". */
function trimRoot(value) {
  return path.resolve(value).replace(/[\\/]+$/, '')
}

/** Starts the ROM of one disc, held to the folder that still carries the marker. */
function start(payload) {
  const slug = String((payload && payload.slug) || '')
  const romPath = String((payload && payload.romPath) || '')
  const folder = String((payload && payload.folder) || '')
  try {
    if (!core.platforms.find(slug)) throw new Error('That disc does not name a platform NetStar Shell knows.')
    const disc = trimRoot(folder)
    const resolved = path.resolve(romPath)
    if (!resolved.startsWith(`${disc}${path.sep}`) || !isFile(path.join(disc, MARKER))) {
      throw new Error('That disc is not in the drive any more.')
    }
    const onDrive = drives().some((drive) => {
      const root = trimRoot(drive.root)
      return disc === root || disc.startsWith(`${root}${path.sep}`)
    })
    if (!onDrive) throw new Error('That disc is not in the drive any more.')
    // The launch gets the same emulators the card showed: without them the core would look only in
    // the usual program folders and call a known emulator missing.
    const found = core.wiring.detectEmulators({ extraRoots: netStarEmulatorRoots() })
    const result = core.library.launchFile({ slug, romPath: resolved, registry: netStarRegistry(), found })
    return { ok: true, emulator: result.emulator }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

// --- The window -----------------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 820,
    height: 600,
    minWidth: 620,
    minHeight: 460,
    title: 'Disc Loader',
    backgroundColor: '#06070a',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mainWindow.loadFile(path.join(__dirname, 'index.html'))
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  ipcMain.handle('disc:scan', () => scan())
  ipcMain.handle('disc:start', (_event, payload) => start(payload))
  createWindow()
  lastSignature = watchSignature()
  // A drive coming or going is the only thing that rescans on its own. The scan itself is on the
  // button, on the window's focus, and after a start.
  setInterval(() => {
    if (!mainWindow) return
    const now = watchSignature()
    if (now === lastSignature) return
    lastSignature = now
    mainWindow.webContents.send('disc:changed')
  }, 5000)
  app.on('activate', () => {
    if (!mainWindow) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
