import './style.css'
import { evaluateAll, type Line, type RowResult } from './engine'
import { renderPlot } from './plot'
import { plain, showResult, typeset } from './format'

const STORE = 'db-scratchpad-v1'
const SAVED = 'db-scratchpad-saved-v1'
const LAYOUT = 'db-scratchpad-layout-v1'
const DUAL = 'db-scratchpad-dual-v1'

type State = { lines: Line[] }
type Layout = 'side' | 'stack'
type Sheet = State & { name: string; savedAt: number }

// A worked example so a fresh install has something to look at.
const EXAMPLE: Line[] = [
  { side: 'lin', text: 'Vh = 3.162 mV' },
  { side: 'log', text: 'M = -165 dB re 1 V/uPa' },
  { side: 'log', text: 'RL = Vh - M' },
  { side: 'log', text: 'NL = 108 (+) 103 (+) 106 dB re 1 uPa' },
  { side: 'log', text: 'SNR = RL - NL' },
  { side: 'log', text: 'margin = SNR - 6 dB' },
  { side: 'lin', text: 'f = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000] Hz' },
  { side: 'log', text: 'Nf = [100, 95, 88, 82, 76, 70, 65, 60, 55, 50] dB re 1 uPa^2/Hz' },
  { side: 'log', text: 'plot(f, Nf)' },
]

// ---------- storage ----------
function read<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '')
    return v ?? fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage full or blocked: keep working without saving
  }
}

let state: State = read<State | null>(STORE, null) ?? { lines: EXAMPLE.map(l => ({ ...l })) }
if (!Array.isArray(state.lines) || !state.lines.length) state = { lines: [{ side: 'log', text: '' }] }
let saved: Sheet[] = read<Sheet[]>(SAVED, [])
// Side by side on wide screens, stacked on phones, until the user picks one.
let layout: Layout = read<Layout | null>(LAYOUT, null) ?? (window.innerWidth < 600 ? 'stack' : 'side')
// Show imperial equivalents beside metric results.
let dual = read<boolean>(DUAL, false)

// The latest results, so tapping a mirror can fill in its editable formula.
let results: RowResult[] = []

// ---------- undo / redo ----------
// Snapshots of the whole state as JSON. Typing is grouped: one snapshot per pause.
const past: string[] = []
let future: string[] = []
let lastSnap = JSON.stringify(state)
let typingTimer = 0

function checkpoint() {
  clearTimeout(typingTimer)
  typingTimer = 0
  const now = JSON.stringify(state)
  if (now === lastSnap) return
  past.push(lastSnap)
  if (past.length > 200) past.shift()
  future = []
  lastSnap = now
  refreshButtons()
}
function checkpointSoon() {
  clearTimeout(typingTimer)
  typingTimer = window.setTimeout(checkpoint, 700)
}
function undo() {
  checkpoint()
  const prev = past.pop()
  if (prev === undefined) return
  future.push(lastSnap)
  restore(prev)
}
function redo() {
  checkpoint()
  const next = future.pop()
  if (next === undefined) return
  past.push(lastSnap)
  restore(next)
}
function restore(snap: string) {
  state = JSON.parse(snap)
  lastSnap = snap
  build()
}

// ---------- page ----------
const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
const ICONS = {
  undo: icon('M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11'),
  redo: icon('m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13'),
  stack: icon('M4 4.5h16v6H4zM4 13.5h16v6H4z'),
}

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="bar">
    <h1>dB ⇄ lin</h1>
    <nav class="tools">
      <button id="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ICONS.undo}</button>
      <button id="redo" title="Redo (Ctrl+Y)" aria-label="Redo">${ICONS.redo}</button>
      <button id="clear">Clear</button>
      <button id="sheets" aria-expanded="false">Saved</button>
      <button id="dual" title="Show imperial beside metric">Imperial</button>
      <button id="layout" title="Stack dB above linear" aria-label="Stacked layout">${ICONS.stack}<span>Stacked</span></button>
    </nav>
  </header>
  <section id="panel" hidden>
    <form id="save-form">
      <input id="save-name" placeholder="Name this calculation" aria-label="Calculation name" autocomplete="off">
      <button type="submit">Save</button>
    </form>
    <p class="hint" id="save-msg"></p>
    <ul id="sheet-list"></ul>
  </section>
  <div class="cols-head"><span>dB</span><span>Linear</span></div>
  <main id="rows"></main>
  <button id="add-line">Add line</button>
  <footer>
    <span><code>(+)</code> power sum</span>
    <span><code>to Pa</code> convert units</span>
    <span><code>re 20 uPa</code> change reference</span>
    <span><code>power(4)</code> power ratio</span>
    <span><code>plot(x, y)</code></span>
    <button id="reset">Load example</button>
  </footer>`

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const rowsEl = $<HTMLDivElement>('#rows')
const panel = $<HTMLElement>('#panel')

$('#layout').addEventListener('click', () => {
  layout = layout === 'stack' ? 'side' : 'stack'
  write(LAYOUT, layout)
  applyLayout()
})
function applyLayout() {
  app.classList.toggle('stacked', layout === 'stack')
  $('#layout').setAttribute('aria-pressed', String(layout === 'stack'))
}
applyLayout()
$('#dual').addEventListener('click', () => {
  dual = !dual
  write(DUAL, dual)
  update()
})
$('#undo').addEventListener('click', undo)
$('#redo').addEventListener('click', redo)
$('#clear').addEventListener('click', () => {
  state.lines = [{ side: 'log', text: '' }]
  checkpoint()
  build()
  focusLine(0, 'log')
})
$('#reset').addEventListener('click', () => {
  state.lines = EXAMPLE.map(l => ({ ...l }))
  checkpoint()
  build()
})
$('#add-line').addEventListener('click', () => {
  const side = state.lines[state.lines.length - 1]?.side ?? 'log'
  state.lines.push({ side, text: '' })
  checkpoint()
  build()
  focusLine(state.lines.length - 1, side)
})
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey)) return
  const k = e.key.toLowerCase()
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
  else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo() }
})

// ---------- saved calculations ----------
$('#sheets').addEventListener('click', () => {
  panel.hidden = !panel.hidden
  $('#sheets').setAttribute('aria-expanded', String(!panel.hidden))
  if (!panel.hidden) renderSheets()
})
$('#save-form').addEventListener('submit', e => {
  e.preventDefault()
  const nameEl = $<HTMLInputElement>('#save-name')
  const name = nameEl.value.trim() || `Calculation ${new Date().toLocaleString()}`
  const sheet: Sheet = { name, savedAt: Date.now(), lines: state.lines.map(l => ({ ...l })) }
  const existing = saved.findIndex(s => s.name === name)
  if (existing >= 0) saved.splice(existing, 1)
  saved.unshift(sheet)
  write(SAVED, saved)
  nameEl.value = ''
  $('#save-msg').textContent = existing >= 0 ? `Replaced “${name}”.` : `Saved “${name}”.`
  renderSheets()
})

function renderSheets() {
  const list = $<HTMLUListElement>('#sheet-list')
  list.innerHTML = ''
  if (!saved.length) {
    list.innerHTML = '<li class="hint">Nothing saved yet. Name the current calculation above and press Save.</li>'
    return
  }
  saved.forEach((s, i) => {
    const li = document.createElement('li')
    li.innerHTML = `<span class="sheet-name"></span><span class="hint"></span>
      <button data-act="load">Open</button><button data-act="del">Delete</button>`
    li.querySelector('.sheet-name')!.textContent = s.name
    li.querySelector('.hint')!.textContent =
      `${s.lines.length} lines · ${new Date(s.savedAt).toLocaleDateString()}`
    li.querySelector('[data-act="load"]')!.addEventListener('click', () => {
      state = { lines: s.lines.map(l => ({ ...l })) }
      checkpoint()
      build()
      panel.hidden = true
      $('#sheets').setAttribute('aria-expanded', 'false')
    })
    const del = li.querySelector<HTMLButtonElement>('[data-act="del"]')!
    del.addEventListener('click', () => {
      // Two taps to delete, since there is no undo for saved calculations.
      if (del.dataset.armed) {
        saved.splice(i, 1)
        write(SAVED, saved)
        renderSheets()
      } else {
        del.dataset.armed = '1'
        del.textContent = 'Tap again'
        del.classList.add('danger')
      }
    })
    list.append(li)
  })
}

// ---------- rows ----------
// Rebuild every row. Only needed when lines are added or removed.
function build() {
  rowsEl.innerHTML = ''
  state.lines.forEach((line, i) => {
    const row = document.createElement('div')
    row.className = 'row'
    const cell = (side: Line['side'], label: string) => `<div class="cell" data-side="${side}">
        <div class="field"><div class="ghost"></div>
          <textarea rows="1" enterkeyhint="enter" aria-label="Line ${i + 1}, ${label}"></textarea></div>
        <div class="out"></div></div>`
    row.innerHTML = `<div class="n"><span>${i + 1}</span><button class="del" aria-label="Delete line ${i + 1}">×</button></div>
      ${cell('log', 'dB')}${cell('lin', 'linear')}`

    row.querySelector('.del')!.addEventListener('click', () => {
      state.lines.splice(i, 1)
      if (!state.lines.length) state.lines.push({ side: 'log', text: '' })
      checkpoint()
      build()
    })

    for (const cell of row.querySelectorAll<HTMLDivElement>('.cell')) {
      const side = cell.dataset.side as Line['side']
      const input = cell.querySelector('textarea')!
      input.spellcheck = false
      input.autocapitalize = 'off'
      input.autocomplete = 'off'
      input.setAttribute('autocorrect', 'off')
      input.value = line.side === side ? line.text : ''

      // Tapping anywhere in a cell (its result too) puts the cursor in its input.
      cell.addEventListener('click', e => {
        if (e.target !== input) input.focus()
      })

      // Tapping the mirror side fills it with the mirrored formula as real, editable text.
      // Nothing changes until you type; leaving without typing puts the mirror back.
      input.addEventListener('focus', () => {
        const edit = results[i]?.mirrorEdit
        if (line.side !== side && line.text.trim() && edit) {
          input.value = edit
          fit(cell)
          requestAnimationFrame(() => input.setSelectionRange(edit.length, edit.length))
        }
      })
      input.addEventListener('blur', () => {
        if (line.side !== side) input.value = ''
        fit(cell)
      })

      // Typing on a side makes that side the "typed" one for this line.
      input.addEventListener('input', () => {
        line.side = side
        line.text = plain(input.value)
        const other = side === 'log' ? 'lin' : 'log'
        row.querySelector<HTMLTextAreaElement>(`[data-side="${other}"] textarea`)!.value = ''
        update()
        checkpointSoon()
      })

      const newLine = (e: Event) => {
        e.preventDefault()
        state.lines.splice(i + 1, 0, { side, text: '' })
        checkpoint()
        build()
        focusLine(i + 1, side)
      }
      // Some phone keyboards send no Enter key, only a "line break" input.
      input.addEventListener('beforeinput', e => {
        if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') newLine(e)
      })
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          newLine(e)
        } else if (e.key === 'Backspace' && input.value === '' && state.lines.length > 1) {
          e.preventDefault()
          state.lines.splice(i, 1)
          checkpoint()
          build()
          focusLine(Math.max(0, i - 1), side)
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          focusLine(i + (e.key === 'ArrowUp' ? -1 : 1), side)
        }
      })
    }
    rowsEl.append(row)
  })
  update()
}

function focusLine(i: number, side: Line['side']) {
  const row = rowsEl.querySelectorAll('.row')[i]
  row?.querySelector<HTMLTextAreaElement>(`[data-side="${side}"] textarea`)?.focus()
}

function refreshButtons() {
  $<HTMLButtonElement>('#undo').disabled = past.length === 0 && JSON.stringify(state) === lastSnap
  $<HTMLButtonElement>('#redo').disabled = future.length === 0
}

// Re-evaluate everything and repaint the results (runs on every keystroke).
function update() {
  $('#dual').setAttribute('aria-pressed', String(dual))
  results = evaluateAll(state.lines, dual)
  rowsEl.querySelectorAll<HTMLDivElement>('.row').forEach((row, i) => paint(row, state.lines[i], results[i]))
  write(STORE, state)
  refreshButtons()
}

// The ghost sits behind the text box. It shows the mirrored formula when the box is empty,
// and otherwise holds a hidden copy of the text, so the box grows to fit long formulas.
function fit(cell: HTMLDivElement) {
  const ghost = cell.querySelector<HTMLDivElement>('.ghost')!
  const text = cell.querySelector('textarea')!.value
  ghost.classList.toggle('sizer', text !== '')
  if (text) ghost.textContent = text
  else typeset(ghost, cell.dataset.hint ?? '')
}

function paint(row: HTMLDivElement, line: Line, r: RowResult) {
  const empty = line.text.trim() === ''
  for (const cell of row.querySelectorAll<HTMLDivElement>('.cell')) {
    const typed = cell.dataset.side === line.side
    cell.classList.toggle('typed', typed)
    const out = cell.querySelector<HTMLDivElement>('.out')!
    const error = typed && !!r.error
    out.classList.toggle('err', error)
    if (error) out.textContent = r.error!
    else showResult(out, typed ? r.typedResult : r.error || r.plot ? '' : r.mirrorResult)
    if (empty) cell.dataset.hint = cell.dataset.side === 'log' ? 'Type in dB' : 'or in linear units'
    else cell.dataset.hint = typed || r.error ? '' : r.mirrorFormula
    fit(cell)
  }
  row.classList.toggle('has-plot', !!r.plot)
  row.querySelector('.plots')?.remove()
  if (r.plot) row.append(renderPlot(r.plot))
}

build()
