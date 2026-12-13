'use strict'

// NetShell Disc Builder: makes a disc image that can be burnt or handed to an emulator, from a
// folder or from another image. It is a thin front end for three command-line tools:
//
//   xorriso      a folder to an ISO9660 + Joliet image (PS2, Dreamcast data discs, plain data)
//   extract-xiso a folder to an Xbox XISO
//   chdman       an ISO, CUE/BIN or GDI to CHD, and a CHD back to an ISO or a CUE/BIN
//
// The tools are not shipped in this repository. Each one is looked for in <extension>/tools first,
// then on the PATH; the window shows which are missing and the README says where each comes from.
//
// Nothing here downloads anything, and no job writes into its source folder: every result goes to
// the output folder the user picked.

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const core = require('./vendor/netshell-core')

const TOOLS = ['xorriso', 'extract-xiso', 'chdman', 'DolphinTool']
const DOLPHIN_PAGE = 'https://dolphin-emu.org/download/'

const JOBS = {
  // The one this extension is for: a folder of `<platform key>/<rom>` becomes a disc the disc
  // loader reads, with the root, emu and rom markers written for every game.
  loader: { label: 'Loader disc → ISO (xorriso)', kind: 'folder', tool: 'xorriso', output: 'iso' },
  'loader-folder': { label: 'Loader disc → folder', kind: 'folder', tool: '', output: 'folder' },
  iso: { label: 'Folder → ISO (xorriso)', kind: 'folder', tool: 'xorriso', output: 'iso' },
  xiso: { label: 'Folder → Xbox ISO (extract-xiso)', kind: 'folder', tool: 'extract-xiso', output: 'iso' },
  chd: { label: 'Disc image → CHD (chdman)', kind: 'file', tool: 'chdman', output: 'chd' },
  'chd-to-iso': { label: 'DVD CHD → ISO (chdman)', kind: 'file', tool: 'chdman', output: 'iso' },
  'chd-to-cue': { label: 'CD CHD → CUE/BIN (chdman)', kind: 'file', tool: 'chdman', output: 'cue' },
  rvz: { label: 'GameCube/Wii image → RVZ (DolphinTool)', kind: 'file', tool: 'DolphinTool', output: 'rvz' },
}

let mainWindow = null
let child = null

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json')
}

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}
  } catch {
    return {}
  }
}

function saveSettings(next) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2))
}

/**
 * The full path of a tool: the extension's own tools folder first, then the PATH.
 * A Cygwin or MSYS build of xorriso comes with its own small tree, so the usual
 * `usr/bin` place inside `tools/msys64` is looked in too.
 */
function resolveTool(name) {
  const local = [
    path.join(__dirname, 'tools', `${name}.exe`),
    path.join(__dirname, 'tools', name),
    path.join(__dirname, 'tools', 'msys64', 'usr', 'bin', `${name}.exe`),
    path.join(__dirname, 'tools', 'cygwin64', 'bin', `${name}.exe`),
  ]
  for (const candidate of local) {
    if (fs.existsSync(candidate)) return candidate
  }
  const found = spawnSync('where', [name], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
  if (found && found.status === 0) {
    const first = String(found.stdout || '').split(/\r?\n/).map((line) => line.trim()).find(Boolean)
    if (first) return first
  }
  return ''
}

/**
 * DolphinTool comes with Dolphin, not on its own, so it is looked for in the tools folder, on the
 * PATH, and then at the path the user picked in the window.
 */
function resolveDolphinTool() {
  const found = resolveTool('DolphinTool')
  if (found) return found
  const saved = String(readSettings().dolphinTool || '')
  return saved && fs.existsSync(saved) ? saved : ''
}

function resolveAny(name) {
  return name === 'DolphinTool' ? resolveDolphinTool() : resolveTool(name)
}

function tools() {
  const found = {}
  for (const name of TOOLS) found[name] = resolveAny(name)
  return found
}

// --- Getting the tools --------------------------------------------------------------------------

// Each tool comes from its own project page, and the newest release is used.
const TOOL_SOURCES = {
  xorriso: { repo: 'dEajL3kA/xorriso-win32', asset: /\.zip$/i, form: 'msys' },
  // The release zip, not the debug one beside it.
  'extract-xiso': { repo: 'XboxDev/extract-xiso', asset: /win64_release\.zip$/i, form: 'exe' },
  chdman: { repo: 'mamedev/mame', asset: /b_x64\.exe$/i, form: 'mame' },
  // Dolphin has no GitHub releases; its own download page names the Windows file.
  DolphinTool: { form: 'dolphin' },
}

function toolsDir() {
  return path.join(__dirname, 'tools')
}

function sizeText(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

async function downloadFile(url, target) {
  const response = await fetch(url, { headers: { 'User-Agent': 'NetShell-Disc-Builder' } })
  if (!response.ok) throw new Error(`The download answered ${response.status}.`)
  const bytes = Buffer.from(await response.arrayBuffer())
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, bytes)
  return bytes.length
}

function runAndWait(file, args) {
  return new Promise((resolve, reject) => {
    const spawnChild = spawn(file, args, { windowsHide: true })
    let output = ''
    spawnChild.stdout.on('data', (chunk) => { output += String(chunk) })
    spawnChild.stderr.on('data', (chunk) => { output += String(chunk) })
    spawnChild.on('error', reject)
    spawnChild.on('close', (code) =>
      code === 0 ? resolve(output) : reject(new Error(`${path.basename(file)} stopped with code ${code}. ${output.slice(-300)}`)),
    )
  })
}

/** A zip is unpacked with PowerShell's own Expand-Archive; a MAME installer unpacks itself. */
async function releaseAsset(repo, pattern) {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { 'User-Agent': 'NetShell-Disc-Builder', Accept: 'application/vnd.github+json' },
  })
  if (!response.ok) throw new Error(`The release page answered ${response.status}.`)
  const release = await response.json()
  const asset = (release.assets || []).find((item) => pattern.test(item.name))
  if (!asset) throw new Error(`No download named like ${pattern} in ${repo}'s newest release.`)
  return { name: asset.name, url: asset.browser_download_url, size: asset.size }
}

function findFile(folder, name) {
  const entries = fs.readdirSync(folder, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(folder, entry.name)
    if (entry.isDirectory()) {
      const inside = findFile(full, name)
      if (inside) return inside
    } else if (entry.name.toLowerCase() === name.toLowerCase()) {
      return full
    }
  }
  return ''
}

/** The newest Windows x64 package that Dolphin's download page names. */
async function dolphinPackage() {
  const response = await fetch(DOLPHIN_PAGE, { headers: { 'User-Agent': 'NetShell-Disc-Builder' } })
  if (!response.ok) throw new Error(`Dolphin's download page answered ${response.status}.`)
  const page = await response.text()
  const match = page.match(/https:\/\/dl\.dolphin-emu\.org\/releases\/[^"'\s]+?-x64\.7z/i)
  if (!match) throw new Error("Dolphin's download page did not name a Windows x64 package.")
  return { name: path.basename(match[0]), url: match[0] }
}

/** A .7z is opened by Windows' own tar, and by 7-Zip if tar cannot do it. */
async function unpack7z(file, out) {
  fs.mkdirSync(out, { recursive: true })
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
  const tries = [[tar, ['-xf', file, '-C', out]]]
  for (const sevenZip of ['C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe']) {
    tries.push([sevenZip, ['x', '-y', `-o${out}`, file]])
  }
  let last = ''
  for (const [tool, args] of tries) {
    if (!fs.existsSync(tool)) continue
    try {
      await runAndWait(tool, args)
      return
    } catch (error) {
      last = String(error.message || error)
    }
  }
  throw new Error(`The .7z could not be opened. ${last || 'No tar or 7-Zip was found.'}`)
}

async function installTool(name, log) {
  const source = TOOL_SOURCES[name]
  if (!source) throw new Error(`${name} has no download here.`)

  const work = fs.mkdtempSync(path.join(os.tmpdir(), `netshell-get-${name.replace(/[^a-z0-9]/gi, '')}-`))
  try {
    if (source.form === 'dolphin') {
      const pack = await dolphinPackage()
      log(`Getting ${pack.name} from dolphin-emu.org.\n`)
      const bytes = await downloadFile(pack.url, path.join(work, pack.name))
      log(`Downloaded ${sizeText(bytes)}.\n`)
      const out = path.join(work, 'dolphin')
      await unpack7z(path.join(work, pack.name), out)
      const found = findFile(out, 'DolphinTool.exe')
      if (!found) throw new Error('DolphinTool.exe was not in the Dolphin package.')
      fs.copyFileSync(found, path.join(toolsDir(), 'DolphinTool.exe'))
      return
    }

    const asset = await releaseAsset(source.repo, source.asset)
    log(`Getting ${asset.name} (${sizeText(asset.size)}) from ${source.repo}.\n`)
    const file = path.join(work, asset.name)
    const bytes = await downloadFile(asset.url, file)
    log(`Downloaded ${sizeText(bytes)}.\n`)

    if (source.form === 'mame') {
      const out = path.join(work, 'mame')
      fs.mkdirSync(out, { recursive: true })
      await runAndWait(file, ['-y', `-o${out}`])
      const found = findFile(out, `${name}.exe`)
      if (!found) throw new Error('chdman.exe was not in the MAME archive.')
      fs.copyFileSync(found, path.join(toolsDir(), `${name}.exe`))
      return
    }

    const out = path.join(work, 'unpacked')
    fs.mkdirSync(out, { recursive: true })
    await runAndWait('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath '${file}' -DestinationPath '${out}' -Force`,
    ])

    if (source.form === 'exe') {
      const found = findFile(out, `${name}.exe`)
      if (!found) throw new Error(`${name}.exe was not in the zip.`)
      fs.copyFileSync(found, path.join(toolsDir(), `${name}.exe`))
      return
    }

    // An MSYS build needs its DLLs and an etc/fstab two folders above usr/bin.
    const target = path.join(toolsDir(), 'msys64')
    fs.mkdirSync(path.join(target, 'usr', 'bin'), { recursive: true })
    fs.mkdirSync(path.join(target, 'etc'), { recursive: true })
    for (const entry of fs.readdirSync(out)) {
      if (/\.(exe|dll)$/i.test(entry)) fs.copyFileSync(path.join(out, entry), path.join(target, 'usr', 'bin', entry))
    }
    fs.writeFileSync(path.join(target, 'etc', 'fstab'), 'none / cygdrive binary,posix=0,noacl,user 0 0\n')
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

async function downloadTools() {
  const missing = TOOLS.filter((name) => !resolveAny(name))
  if (missing.length === 0) return { ok: true, got: [], tools: tools() }
  const got = []
  const failed = []
  for (const name of missing) {
    try {
      await installTool(name, (text) => send('builder:log', text))
      if (!resolveAny(name)) throw new Error('It was unpacked, but it is not in the tools folder.')
      got.push(name)
      send('builder:log', `${name} is ready.\n`)
    } catch (error) {
      failed.push(`${name}: ${String(error.message || error)}`)
      send('builder:log', `${name} failed: ${String(error.message || error)}\n`)
    }
  }
  send('builder:tools', { tools: tools(), dolphinTool: resolveDolphinTool() })
  if (failed.length) return { ok: false, error: failed.join(' '), got, tools: tools() }
  return { ok: true, got, tools: tools() }
}

/**
 * Some Windows builds of xorriso are Cygwin or MSYS programs, and they want their own
 * form of path: /c/tmp/x for MSYS, /cygdrive/c/tmp/x for Cygwin. The DLL beside the tool
 * tells which one it is. Any other tool keeps the path as Windows gives it.
 */
function pathStyle(tool) {
  const folder = path.dirname(tool)
  if (fs.existsSync(path.join(folder, 'msys-2.0.dll'))) return 'msys'
  if (fs.existsSync(path.join(folder, 'cygwin1.dll'))) return 'cygwin'
  return ''
}

function toolPath(tool, target) {
  const style = pathStyle(tool)
  if (!style) return target
  const absolute = path.resolve(target)
  const drive = absolute.slice(0, 1).toLowerCase()
  const rest = absolute.slice(2).replace(/\\/g, '/')
  return style === 'msys' ? `/${drive}${rest}` : `/cygdrive/${drive}${rest}`
}

function send(channel, payload) {
  if (mainWindow) mainWindow.webContents.send(channel, payload)
}

/** A safe base name for the result: the source's own name, without its extension. */
function baseName(source, kind) {
  return kind === 'folder' ? path.basename(path.resolve(source)) : path.basename(source, path.extname(source))
}

function safeLabel(text) {
  const cleaned = String(text || '').toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
  return cleaned.slice(0, 32) || 'DISC'
}

// Joliet holds 64 characters in a name; a longer disc folder is refused before a build starts.
const JOLIET_NAME_LIMIT = 64

/**
 * What a loader disc source holds: one folder per platform key, and one or more ROM files in it.
 * The key is checked against the platform table, so a typo is said here rather than at the loader.
 */
function planLoader(source) {
  const discs = []
  const unknown = []
  const tooLong = []
  let entries = []
  try {
    entries = fs.readdirSync(source, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    throw new Error('That folder cannot be read.')
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const platform = core.platforms.find(entry.name)
    if (!platform) {
      unknown.push(entry.name)
      continue
    }

    let files = []
    try {
      files = fs
        .readdirSync(path.join(source, entry.name), { withFileTypes: true })
        .filter((file) => file.isFile() && !file.name.startsWith('.'))
        .map((file) => file.name)
        .sort((a, b) => a.localeCompare(b))
    } catch {
      files = []
    }

    for (const file of files) {
      const name = path.basename(file, path.extname(file))
      if (name.length > JOLIET_NAME_LIMIT) tooLong.push(`${entry.name}/${file}`)
      discs.push({
        key: platform.slug,
        platform: platform.name,
        file,
        name,
        source: path.join(source, entry.name, file),
      })
    }
  }

  return { discs, unknown, tooLong }
}

/** The disc loader's own shape: <key>/<game>/root, emu, rom and the ROM file itself. */
function writeLoaderTree(plan, target) {
  for (const disc of plan.discs) {
    const folder = path.join(target, disc.key, disc.name)
    fs.mkdirSync(folder, { recursive: true })
    fs.copyFileSync(disc.source, path.join(folder, disc.file))
    fs.writeFileSync(path.join(folder, 'root'), 'disc\n')
    fs.writeFileSync(path.join(folder, 'emu'), `${disc.key}\n`)
    fs.writeFileSync(path.join(folder, 'rom'), `${disc.file}\n`)
  }
  return plan.discs.length
}

/** The command line for a job, or an Error with a sentence the window can show. */
function commandFor(job, source, outputDir, label) {
  const spec = JOBS[job]
  const tool = spec.tool === 'DolphinTool' ? resolveDolphinTool() : resolveTool(spec.tool)
  if (!tool) {
    throw new Error(
      spec.tool === 'DolphinTool'
        ? 'DolphinTool is not here. Choose DolphinTool.exe from your Dolphin folder, or put it in the tools folder.'
        : `${spec.tool} is not here. Put it in the tools folder of this extension, or on the PATH.`,
    )
  }
  if (!fs.existsSync(source)) throw new Error('That source is not there any more.')
  const name = baseName(source, spec.kind)
  const asToolPath = (target) => toolPath(tool, target)
  const args = []
  let result

  if (job === 'iso') {
    result = path.join(outputDir, `${name}.iso`)
    args.push('-as', 'mkisofs', '-iso-level', '3', '-J', '-R', '-V', safeLabel(label || name), '-o', asToolPath(result), asToolPath(source))
  } else if (job === 'xiso') {
    result = path.join(outputDir, `${name}.iso`)
    args.push('-c', asToolPath(source), asToolPath(result))
  } else if (job === 'chd') {
    result = path.join(outputDir, `${name}.chd`)
    const extension = path.extname(source).toLowerCase()
    // A CD image is a CUE or a GDI; everything else is treated as a DVD image (an ISO).
    args.push(extension === '.cue' || extension === '.gdi' ? 'createcd' : 'createdvd', '-i', asToolPath(source), '-o', asToolPath(result))
  } else if (job === 'chd-to-iso') {
    result = path.join(outputDir, `${name}.iso`)
    args.push('extractdvd', '-i', asToolPath(source), '-o', asToolPath(result))
  } else if (job === 'chd-to-cue') {
    result = path.join(outputDir, `${name}.cue`)
    args.push('extractcd', '-i', asToolPath(source), '-o', asToolPath(result))
  } else if (job === 'rvz') {
    // The block size, compression and level are the ones Dolphin suggests for RVZ.
    result = path.join(outputDir, `${name}.rvz`)
    args.push('convert', '-i', asToolPath(source), '-o', asToolPath(result), '-f', 'rvz', '-c', 'zstd', '-l', '5', '-b', '131072')
  } else {
    throw new Error('That job is not one this builder knows.')
  }

  return { tool, args, result }
}

function run(payload) {
  if (child) return { ok: false, error: 'A build is already running. Wait for it to end.' }
  const job = String((payload && payload.job) || '')
  const source = String((payload && payload.source) || '')
  const outputDir = path.resolve(String((payload && payload.output) || ''))
  const label = String((payload && payload.label) || '')
  if (!JOBS[job]) return { ok: false, error: 'Pick a job first.' }
  if (!source) return { ok: false, error: 'Pick a source first.' }
  if (!outputDir || !fs.existsSync(outputDir)) return { ok: false, error: 'Pick an output folder first.' }

  let command
  let staging = ''
  if (job === 'loader' || job === 'loader-folder') {
    let plan
    try {
      plan = planLoader(source)
    } catch (error) {
      return { ok: false, error: String(error.message || error) }
    }
    if (plan.unknown.length) {
      return { ok: false, error: `These folders are not platform keys: ${plan.unknown.join(', ')}. Use the key of the platform, such as psx, snes or megadrive.` }
    }
    if (plan.tooLong.length) {
      return { ok: false, error: `These names are over ${JOLIET_NAME_LIMIT} characters, which a disc cannot hold: ${plan.tooLong.join(', ')}.` }
    }
    if (plan.discs.length === 0) {
      return { ok: false, error: 'That folder holds no game files inside a platform folder.' }
    }

    if (job === 'loader-folder') {
      const target = path.join(outputDir, `${path.basename(path.resolve(source))}-disc`)
      if (fs.existsSync(target)) {
        return { ok: false, error: `${target} is already there. Remove it, or pick another output folder.` }
      }
      try {
        const count = writeLoaderTree(plan, target)
        const settings = readSettings()
        saveSettings({ ...settings, lastOutput: outputDir, label })
        send('builder:done', { ok: true, result: target, bytes: 0, discs: count, folder: true })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: `The disc folder could not be written: ${String(error.message || error)}` }
      }
    }

    try {
      command = commandFor('iso', source, outputDir, label)
    } catch (error) {
      return { ok: false, error: String(error.message || error) }
    }
    // The tree is staged outside the source and outside the output, then the ISO is built from it.
    staging = fs.mkdtempSync(path.join(os.tmpdir(), 'netshell-loader-'))
    try {
      writeLoaderTree(plan, staging)
    } catch (error) {
      fs.rmSync(staging, { recursive: true, force: true })
      return { ok: false, error: `The disc tree could not be written: ${String(error.message || error)}` }
    }
    const from = toolPath(command.tool, source)
    const to = toolPath(command.tool, staging)
    command.args = command.args.map((arg) => (arg === from ? to : arg))
  } else {
    try {
      command = commandFor(job, source, outputDir, label)
    } catch (error) {
      return { ok: false, error: String(error.message || error) }
    }
  }

  const settings = readSettings()
  saveSettings({ ...settings, lastOutput: outputDir, label })

  send('builder:log', `> ${path.basename(command.tool)} ${command.args.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)).join(' ')}\n`)
  send('builder:running', { job, result: command.result })

  child = spawn(command.tool, command.args, { cwd: outputDir, windowsHide: true })
  const forward = (chunk) => send('builder:log', String(chunk))
  child.stdout.on('data', forward)
  child.stderr.on('data', forward)
  child.on('error', (error) => {
    child = null
    if (staging) fs.rmSync(staging, { recursive: true, force: true })
    send('builder:done', { ok: false, error: String(error.message || error), result: command.result })
  })
  child.on('close', (code) => {
    child = null
    if (staging) fs.rmSync(staging, { recursive: true, force: true })
    const made = fs.existsSync(command.result)
    if (code === 0 && made) {
      const bytes = fs.statSync(command.result).size
      send('builder:done', { ok: true, result: command.result, bytes })
    } else {
      send('builder:done', {
        ok: false,
        error: code === 0 ? 'The tool finished but wrote no file.' : `The tool stopped with code ${code}.`,
        result: command.result,
      })
    }
  })
  return { ok: true }
}

// --- The window -----------------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 880,
    height: 660,
    minWidth: 680,
    minHeight: 520,
    title: 'Disc Builder',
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
  ipcMain.handle('builder:state', () => {
    const settings = readSettings()
    return {
      jobs: Object.entries(JOBS).map(([id, spec]) => ({ id, label: spec.label, kind: spec.kind, tool: spec.tool })),
      tools: tools(),
      dolphinTool: resolveDolphinTool(),
      output: settings.lastOutput || '',
      label: settings.label || '',
      running: Boolean(child),
    }
  })

  ipcMain.handle('builder:pick-source', async (_event, job) => {
    const spec = JOBS[job]
    if (!spec) return { ok: false, error: 'Pick a job first.' }
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: spec.kind === 'folder' ? 'Choose the folder to build' : 'Choose the disc image',
      properties: spec.kind === 'folder' ? ['openDirectory'] : ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
    return { ok: true, path: path.resolve(result.filePaths[0]) }
  })

  ipcMain.handle('builder:pick-output', async () => {
    const settings = readSettings()
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Choose the output folder',
      buttonLabel: 'Use this folder',
      defaultPath: settings.lastOutput || app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
    const folder = path.resolve(result.filePaths[0])
    saveSettings({ ...settings, lastOutput: folder })
    return { ok: true, path: folder }
  })

  ipcMain.handle('builder:run', (_event, payload) => run(payload))
  ipcMain.handle('builder:download', () => downloadTools())
  ipcMain.handle('builder:pick-dolphin', async () => {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Choose DolphinTool.exe from your Dolphin folder',
      properties: ['openFile'],
      filters: [{ name: 'DolphinTool', extensions: ['exe'] }],
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
    const chosen = path.resolve(result.filePaths[0])
    if (path.basename(chosen).toLowerCase() !== 'dolphintool.exe') {
      return { ok: false, error: 'That is not DolphinTool.exe. It sits beside Dolphin.exe in the Dolphin folder.' }
    }
    const settings = readSettings()
    saveSettings({ ...settings, dolphinTool: chosen })
    return { ok: true, path: resolveDolphinTool() }
  })
  ipcMain.handle('builder:plan', (_event, source) => {
    if (!source || !fs.existsSync(String(source))) return { ok: false, error: 'Pick a source first.' }
    try {
      const plan = planLoader(String(source))
      return {
        ok: true,
        discs: plan.discs.length,
        platforms: [...new Set(plan.discs.map((disc) => disc.key))],
        unknown: plan.unknown,
        tooLong: plan.tooLong,
      }
    } catch (error) {
      return { ok: false, error: String(error.message || error) }
    }
  })
  ipcMain.handle('builder:open-folder', (_event, folder) => {
    if (folder && fs.existsSync(folder)) shell.openPath(folder)
    return { ok: true }
  })

  createWindow()
  app.on('activate', () => {
    if (!mainWindow) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
