'use strict'

// Fills the form from the main process, then sends one run and shows what the tool says.

const jobSelect = document.getElementById('job')
const sourceInput = document.getElementById('source')
const outputInput = document.getElementById('output')
const labelInput = document.getElementById('label')
const runButton = document.getElementById('run')
const toolsLine = document.getElementById('tools')
const getToolsButton = document.getElementById('get-tools')
const dolphinRow = document.getElementById('dolphin-row')
const dolphinInput = document.getElementById('dolphin')
const pickDolphinButton = document.getElementById('pick-dolphin')
const subtitle = document.getElementById('subtitle')
const status = document.getElementById('status')
const log = document.getElementById('log')

let jobs = []
let toolState = {}
let running = false
let getting = false

const LOADER_HINT = 'Pick a folder of platform folders: megadrive, snes, psx and so on, with the games inside.'
const RVZ_HINT = 'Pick a GameCube or Wii disc image. If DolphinTool is not found, choose DolphinTool.exe above.'

function say(text, kind = '') {
  status.textContent = text
  status.className = `status ${kind}`
  status.hidden = text.length === 0
}

function currentJob() {
  return jobs.find((job) => job.id === jobSelect.value)
}

function missingTools() {
  return Object.entries(toolState).filter(([, value]) => !value).map(([name]) => name)
}

function describeTools() {
  const job = currentJob()
  const missing = missingTools()
  if (missing.length === 0) {
    getToolsButton.disabled = true
    getToolsButton.textContent = 'All tools ready'
  } else {
    getToolsButton.disabled = getting || running
    getToolsButton.textContent = getting ? 'Getting…' : 'Get tools'
  }
  if (job && job.id === 'loader-folder' && missing.length) return 'This job needs no tool.'
  if (missing.length === 0) return 'All the tools are ready.'
  return `Missing: ${missing.join(', ')}. Press Get tools, or put each one in the extension's tools folder or on the PATH.`
}

function append(text) {
  log.textContent += text
  log.scrollTop = log.scrollHeight
}

function showSourcePlan() {
  const job = currentJob()
  if (!job || !job.id.startsWith('loader') || !sourceInput.value) return
  window.netshellBuilder.plan(sourceInput.value).then((plan) => {
    if (!plan.ok) {
      say(plan.error || 'That folder could not be read.', 'bad')
      return
    }
    if (plan.unknown.length) {
      say(`Not a platform key: ${plan.unknown.join(', ')}.`, 'bad')
      return
    }
    if (plan.discs === 0) {
      say('That folder holds no game files inside a platform folder.', 'bad')
      return
    }
    say(`${plan.discs} disc${plan.discs === 1 ? '' : 's'} on ${plan.platforms.length} platform${plan.platforms.length === 1 ? '' : 's'}: ${plan.platforms.join(', ')}.`)
  })
}

async function start() {
  const state = await window.netshellBuilder.state()
  jobs = state.jobs
  toolState = state.tools
  jobSelect.replaceChildren(
    ...jobs.map((job) => {
      const option = document.createElement('option')
      option.value = job.id
      option.textContent = job.label
      return option
    }),
  )
  toolsLine.textContent = describeTools()
  subtitle.textContent = 'Pick a job, a source and an output folder'
  outputInput.value = state.output || ''
  labelInput.value = state.label || ''
  dolphinInput.value = state.dolphinTool || ''
  running = state.running
  runButton.disabled = running
}

jobSelect.addEventListener('change', () => {
  sourceInput.value = ''
  say('')
  toolsLine.textContent = describeTools()
  const job = currentJob()
  dolphinRow.hidden = !(job && job.id === 'rvz')
  if (job && job.id.startsWith('loader')) subtitle.textContent = LOADER_HINT
  else if (job && job.id === 'rvz') subtitle.textContent = RVZ_HINT
  else subtitle.textContent = 'Pick a source and an output folder'
})

pickDolphinButton.addEventListener('click', async () => {
  const result = await window.netshellBuilder.pickDolphin()
  if (result.ok) {
    dolphinInput.value = result.path
    say('DolphinTool is ready.', 'good')
  } else if (!result.cancelled) {
    say(result.error || 'That file could not be used.', 'bad')
  }
})

document.getElementById('pick-source').addEventListener('click', async () => {
  const result = await window.netshellBuilder.pickSource(jobSelect.value)
  if (result.ok) {
    sourceInput.value = result.path
    say('')
    showSourcePlan()
  } else if (!result.cancelled) {
    say(result.error || 'That source could not be used.', 'bad')
  }
})

document.getElementById('pick-output').addEventListener('click', async () => {
  const result = await window.netshellBuilder.pickOutput()
  if (result.ok) outputInput.value = result.path
  else if (!result.cancelled) say(result.error || 'That folder could not be used.', 'bad')
})

runButton.addEventListener('click', async () => {
  if (running) return
  log.textContent = ''
  say('')
  const result = await window.netshellBuilder.run({
    job: jobSelect.value,
    source: sourceInput.value,
    output: outputInput.value,
    label: labelInput.value,
  })
  if (!result.ok) say(result.error || 'That build could not start.', 'bad')
})

getToolsButton.addEventListener('click', async () => {
  if (getting || running) return
  getting = true
  log.textContent = ''
  say('Getting the tools…')
  toolsLine.textContent = describeTools()
  try {
    const result = await window.netshellBuilder.download()
    toolState = result.tools || toolState
    if (result.ok) {
      const names = (result.got || []).join(' and ')
      say(names ? `Got ${names}.` : 'All the tools were already here.', 'good')
    } else {
      say(result.error || 'A tool could not be fetched.', 'bad')
    }
  } catch (error) {
    say(String(error.message || error), 'bad')
  } finally {
    getting = false
    toolsLine.textContent = describeTools()
  }
})

window.netshellBuilder.onTools((value) => {
  toolState = value.tools || value
  if (value.dolphinTool) dolphinInput.value = value.dolphinTool
  toolsLine.textContent = describeTools()
})

window.netshellBuilder.onLog((text) => append(text))

window.netshellBuilder.onRunning(() => {
  running = true
  runButton.disabled = true
  say('Building…')
})

window.netshellBuilder.onDone((result) => {
  running = false
  runButton.disabled = false
  if (result.ok && result.folder) {
    say(`Wrote ${result.discs} disc${result.discs === 1 ? '' : 's'} into ${result.result}.`, 'good')
  } else if (result.ok) {
    const size = result.bytes < 1024 * 1024 ? `${Math.max(1, Math.round(result.bytes / 1024))} KB` : `${(result.bytes / (1024 * 1024)).toFixed(1)} MB`
    say(`Made ${result.result} (${size}).`, 'good')
  } else {
    say(result.error || 'The build failed.', 'bad')
  }
})

start()
