// Display typography only: nothing here changes a value or the text you typed.

// What you typed, in the plain characters math.js reads (µ → u, − → -, one line).
export const plain = (s: string) =>
  s.replace(/[µμ]/g, 'u').replace(/−/g, '-').replace(/\s*\n\s*/g, ' ')

const sup = (text: string) => {
  const el = document.createElement('sup')
  el.textContent = text.replace(/\s/g, '').replace(/-/g, '−')
  return el
}

// Write a formula or value into el, with real superscripts: 3.162e+11 uPa^2 → 3.162×10¹¹ µPa²
export function typeset(el: HTMLElement, text: string) {
  const s = text
    .replace(/\bu(?=(Pa|V|W|A|m|s)\b)/g, 'µ')
    .replace(/\bminute\b/g, 'min')
    .replace(/ \* /g, ' · ')
    .replace(/([A-Za-z]|\^-?\d+) \/ (?=[A-Zµa-z(])/g, '$1/')
  const re = /\b(\d[\d.]*)e([+-]?\d+)\b|\s?\^\s?(?:\(([^()]*)\)|(-?[\d.]+|\w+))/g
  el.replaceChildren()
  let at = 0
  for (const m of s.matchAll(re)) {
    el.append(s.slice(at, m.index))
    if (m[1]) el.append(`${m[1]}×10`, sup(m[2].replace('+', '')))
    else el.append(sup(m[3] ?? m[4]))
    at = m.index + m[0].length
  }
  el.append(s.slice(at))
}

const span = (className: string, text: string) => {
  const el = document.createElement('span')
  el.className = className
  typeset(el, text)
  return el
}

// "= 109.00 dB re 1 uPa  (-87.77 dB re 1 psi)" → big value, quiet unit, imperial on its own line
export function showResult(el: HTMLElement, text: string) {
  el.replaceChildren()
  const [, main, imperial] = text.match(/^= (.*?)(?: {2}\((.*)\))?$/) ?? []
  if (!main) return
  const [, value, unit] = main.match(/^(-?[\d.]+(?:e[+-]?\d+)?)\s*(.*)$/) ?? []
  if (value) {
    el.append(span('value', value.replace('-', '−').replace('e−', 'e-')))
    if (unit) el.append(span('unit', unit))
  } else {
    el.append(span('list', main))
  }
  if (imperial) el.append(span('imperial', imperial))
}
