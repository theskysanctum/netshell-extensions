'use strict'

// Fills the form from the main process, then sends one run and shows what the tool says.

const jobSelect = document.getElementById('job')
const sourceInput = document.getElementById('source')
const outputInput = document.getElementById('output')
const labelInput = document.getElementById('label')
const runButton = document.getElementById('run')
const toolsLine = document.getElementById('tools')
const subtitle = document.getElementById('subtitle')
const status = document.getElementById('status')
const log = document.getElementById('log')

let jobs = []
let running = false

function say(text, kind = '') {
  status.textContent = text
  status.className = `status ${kind}`
  status.hidden = text.length === 0
}

function currentJob() {
  return jobs.find((job) => job.id === jobSelect.value)
}

function describeTools(found) {
  const missing = Object.entries(found).filter(([, value]) => !value).map(([name]) => name)
  if (missing.length === 0) return 'xorriso, extract-xiso and chdman are ready.'
  return `Missing: ${missing.join(', ')}. Put each one in the extension's tools folder, or on the PATH.`
}

function append(text) {
  log.textContent += text
  log.scrollTop = log.scrollHeight
}

async function start() {
  const state = await window.netshellBuilder.state()
  jobs = state.jobs
  jobSelect.replaceChildren(
    ...jobs.map((job) => {
      const option = document.createElement('option')
      option.value = job.id
      option.textContent = job.label
      return option
    }),
  )
  toolsLine.textContent = describeTools(state.tools)
  subtitle.textContent = 'Pick a job, a source and an output folder'
  outputInput.value = state.output || ''
  labelInput.value = state.label || ''
  running = state.running
  runButton.disabled = running
}

jobSelect.addEventListener('change', () => {
  sourceInput.value = ''
  const job = currentJob()
  if (!job) return
  const ready = toolsLine.textContent.startsWith('xorriso')
  if (!ready) toolsLine.textContent = describeTools({})
})

document.getElementById('pick-source').addEventListener('click', async () => {
  const result = await window.netshellBuilder.pickSource(jobSelect.value)
  if (result.ok) {
    sourceInput.value = result.path
    say('')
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

window.netshellBuilder.onLog((text) => append(text))

window.netshellBuilder.onRunning(() => {
  running = true
  runButton.disabled = true
  say('Building…')
})

window.netshellBuilder.onDone((result) => {
  running = false
  runButton.disabled = false
  if (result.ok) {
    const megabytes = (result.bytes / (1024 * 1024)).toFixed(1)
    say(`Made ${result.result} (${megabytes} MB).`, 'good')
  } else {
    say(result.error || 'The build failed.', 'bad')
  }
})

start()
