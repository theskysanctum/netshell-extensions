'use strict'

// Draws every disc the scan found, under the collection folder that holds it, and starts a disc
// that has no problem. A disc that cannot start says why on its own card.

const list = document.getElementById('discs')
const empty = document.getElementById('empty')
const status = document.getElementById('status')
const subtitle = document.getElementById('subtitle')

let busy = false

function say(text, kind = '') {
  status.textContent = text
  status.className = `status ${kind}`
  status.hidden = text.length === 0
}

function card(disc) {
  const element = document.createElement('article')
  element.className = 'disc'

  const head = document.createElement('div')
  head.className = 'disc-head'
  const drive = document.createElement('span')
  drive.className = 'drive'
  const place = disc.collection ? `${disc.drive} / ${disc.collection}` : disc.drive
  drive.textContent = disc.label ? `${place} · ${disc.label}` : place
  head.append(drive)
  if (disc.emulator) {
    const emulator = document.createElement('span')
    emulator.className = 'chip'
    emulator.textContent = disc.emulator
    head.append(emulator)
  }
  element.append(head)

  const title = document.createElement('h2')
  title.textContent = disc.rom || disc.name || 'No rom named'
  element.append(title)

  const line = document.createElement('p')
  line.className = 'meta'
  line.textContent = disc.platform ? `${disc.platform} (${disc.key})` : disc.key ? `Unknown key: ${disc.key}` : 'No emu file'
  element.append(line)

  if (disc.error) {
    const problem = document.createElement('p')
    problem.className = 'problem'
    problem.textContent = disc.error
    element.append(problem)
  }

  const button = document.createElement('button')
  button.textContent = 'Start'
  button.disabled = Boolean(disc.error)
  button.addEventListener('click', async () => {
    if (busy) return
    busy = true
    button.disabled = true
    say(`Starting ${disc.rom}…`)
    const result = await window.netshellDisc.start({ slug: disc.slug, romPath: disc.romPath, folder: disc.folder })
    busy = false
    if (result && result.ok) {
      say(`Started ${disc.rom} in ${result.emulator}.`, 'good')
    } else {
      say((result && result.error) || 'That disc could not start.', 'bad')
      button.disabled = false
    }
  })
  element.append(button)
  return element
}

/** A heading per collection folder, in the order the discs were found. */
function sections(discs) {
  const groups = new Map()
  for (const disc of discs) {
    const key = `${disc.drive}\u0000${disc.collection}`
    if (!groups.has(key)) groups.set(key, { drive: disc.drive, name: disc.collection, discs: [] })
    groups.get(key).discs.push(disc)
  }

  const nodes = []
  for (const group of groups.values()) {
    if (group.name) {
      const heading = document.createElement('h2')
      heading.className = 'collection'
      heading.textContent = group.drive === 'Folder' ? group.name : `${group.drive} / ${group.name}`
      nodes.push(heading)
    }
    for (const disc of group.discs) nodes.push(card(disc))
  }
  return nodes
}

async function refresh(quiet = false) {
  if (!quiet) say('Reading the drives…')
  const state = await window.netshellDisc.scan()
  const discs = (state && state.discs) || []
  list.replaceChildren(...sections(discs))
  empty.hidden = discs.length > 0
  subtitle.textContent = discs.length
    ? `${discs.length} disc${discs.length === 1 ? '' : 's'} found · ${state.emulators} emulator${state.emulators === 1 ? '' : 's'} installed`
    : 'No disc found'
  if (!quiet) say('')
}

document.getElementById('refresh').addEventListener('click', () => refresh())

refresh()
// A drive coming or going is the only thing that rescans by itself; the rest is the button and
// this window getting the focus, so a big drive is not walked every few seconds.
window.addEventListener('focus', () => {
  if (!busy) refresh(true)
})
window.netshellDisc.onChanged(() => {
  if (!busy) refresh(true)
})
