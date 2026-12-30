import { math, flat } from './math'
import { formulaKind, isConstant, labelled, linToLog, logToLin, NoMirror, pretty, ratioKind, withRef, type Vars } from './mirror'
import { imperial, kindOf, LOG, metric, standard, tidy, type Kind } from './units'
import type { PlotData } from './plot'

export type Side = 'log' | 'lin'
export type Line = { side: Side; text: string }
export type RowResult = {
  typedResult: string
  mirrorFormula: string
  mirrorResult: string
  mirrorEdit: string // the mirror as editable text, filled in when you tap that side
  error?: string
  plot?: PlotData
}

// Everything one pass over the lines needs: a scope per domain, and facts about each variable.
type Ctx = {
  lin: Map<string, any> // variable → linear value (with units)
  db: Map<string, any> // variable → dB level re its standard reference (plain numbers)
  vars: Vars
  dual: boolean // also show imperial equivalents
}

const fmt = (x: unknown) => math.format(x, { precision: 4 })
const fmtDb = (x: unknown) => math.format(x, { notation: 'fixed', precision: 2 })
const forEach = (x: any, f: (v: any) => any) => (math.isMatrix(x) ? math.map(x, f) : f(x))

// ---------- levels ----------
// k·log10 of a value relative to its standard reference (2 Pa → 126.02 for k = 20).
const level = (x: any, k: number) => forEach(x, v => k * Math.log10(standard(v).value))

// "dB re 1 uPa / V", or just "dB" for a plain ratio.
function dbLabel(x: any) {
  const { units } = standard(flat(x)[0])
  return units ? `dB re 1 ${units}` : 'dB'
}

// A level relative to a chosen reference: 2.818e5 uPa re 20 uPa → 82.98 dB.
// Pressures may use a squared reference and the other way round: uPa^2 re 20 uPa works too.
function reLevel(x: any, ref: string, kind: Kind) {
  const r = math.evaluate(ref)
  return forEach(x, v => {
    if (typeof v === 'number' && typeof r === 'number') return LOG[kind] * Math.log10(v / r)
    if (math.isUnit(v) && math.isUnit(r)) {
      const ratio = (a: any, b: any) => Math.log10(standard(a).value / standard(b).value)
      const squared = (u: any) => math.pow(u, 2) as any
      if (v.equalBase(r)) return LOG[kind] * ratio(v, r)
      if (v.equalBase(squared(r))) return LOG[kind] * ratio(v, squared(r))
      if (squared(v).equalBase(r)) return (LOG[kind] / 2) * ratio(squared(v), r)
    }
    throw new Error(`the units don’t match the reference ${ref}`)
  })
}

// ---------- display ----------
// A linear value: metric, plus imperial when the toggle is on. keep = true leaves the units
// alone because the user asked for them with "to". Plain ratios show both readings.
function showLin(x: any, kind: Kind | null, c: Ctx, keep = false) {
  if (typeof x === 'number' && kind) {
    const [a, p] = kind === 'amp' ? [x, x * x] : [Math.sqrt(x), x]
    return kind === 'amp'
      ? `${fmt(a)} amplitude ratio  (${fmt(p)} power ratio)`
      : `${fmt(p)} power ratio  (${fmt(a)} amplitude ratio)`
  }
  const main = keep ? x : metric(x)
  const imp = c.dual ? imperial(main) : null
  return imp ? `${fmt(main)}  (${fmt(imp)})` : fmt(main)
}

// A dB result, plus its level re the imperial unit when the toggle is on:
// 109.00 dB re 1 uPa  (-87.77 dB re 1 psi)
function showDb(db: any, label: string, x: any, kind: Kind, c: Ctx) {
  const main = `${fmtDb(db)} ${label}`
  const ref = label.match(/^dB re (.+)$/)
  if (!c.dual || !ref || !math.isUnit(x)) return main
  const imp = imperial(math.evaluate(ref[1]))
  if (!imp) return main
  const impRef = `1 ${imp.formatUnits()}`
  return `${main}  (${fmtDb(reLevel(x, impRef, kind))} dB re ${impRef})`
}

// ---------- reading a line ----------
// "p re 20 uPa" → expr "p", ref "20 uPa". ("re(" is math.js's real-part function.)
function splitRe(text: string) {
  const m = text.match(/(?<![\w])(?:dB\s+)?re\s+(.+)$/)
  return m ? { expr: text.slice(0, m.index), ref: m[1].trim() } : { expr: text, ref: null }
}

// "NL = 108 (+) 103 dB" → "NL = psum((108), (103))"
function readLog(text: string) {
  const expr = text.replace(/(?<![\w])dB\b/g, ' ').replace(/\(\+\)/g, '⊕')
  if (!expr.includes('⊕')) return expr
  const eq = expr.indexOf('=')
  const terms = expr.slice(eq + 1).split('⊕').map(t => `(${t.trim()})`)
  return `${expr.slice(0, eq + 1)} psum(${terms.join(', ')})`
}

// In math.js, min and sec are functions first, so gal/min needs the unit's long name.
const readUnits = (text: string) =>
  text.replace(/\b(min|sec)\b(?!\s*\()/g, w => (w === 'min' ? 'minute' : 'second'))

// "x = …" → name "x" and the right-hand side; a bare expression has no name.
function splitAssign(expr: string) {
  const node = math.parse(expr) as any
  return node.isAssignmentNode
    ? { name: node.object.name as string, rhs: node.value }
    : { name: null, rhs: node }
}

function store(name: string | null, db: any, x: any, kind: Kind, c: Ctx) {
  if (!name) return
  c.db.set(name, db)
  c.lin.set(name, x)
  c.vars.set(name, { kind, hasUnits: math.isUnit(flat(x)[0]), isList: math.isMatrix(x) })
}

// ---------- a line typed on the dB side ----------
function evalLog(text: string, c: Ctx, r: RowResult) {
  const { expr, ref } = splitRe(text)
  const { name, rhs } = splitAssign(readLog(expr))
  const prefix = name ? `${name} = ` : ''
  const typed = rhs.evaluate(c.db)

  // A constant with "re" is measured from that reference (-165 dB re 1 V/uPa), and the
  // reference's units say whether it's an amplitude or a power. On a formula, "re" only
  // changes what is shown (RL re 20 uPa).
  const constant = isConstant(rhs, c.vars)
  const tag = constant ? ref : null
  const kind = tag ? (kindOf(math.evaluate(tag)) ?? 'amp') : formulaKind(rhs, c.vars)

  let x: any
  try {
    let node = logToLin(rhs, kind, c.vars)
    if (tag) node = withRef(node, tag)
    x = tidy(node.evaluate(c.lin))
    r.mirrorFormula = prefix + pretty(node)
    // On the linear side, 2 * TL becomes TL^2. Label it so it still reads as an amplitude.
    const readsAs = kindOf(x) ?? ratioKind(node, c.vars) ?? 'amp'
    r.mirrorEdit = prefix + (readsAs === kind ? node : labelled(node, kind)).toString()
  } catch (e) {
    if (!(e instanceof NoMirror)) throw e
    const ratio = forEach(typed, L => 10 ** (L / LOG[kind]))
    x = tag ? tidy(math.multiply(ratio, math.evaluate(tag))) : ratio
    r.mirrorFormula = `${e.message} (value only)`
    r.mirrorEdit = prefix + math.format(x, { precision: 10 })
  }

  const label = ref ? `dB re ${ref}` : dbLabel(x)
  const shown = ref && !tag ? reLevel(x, ref, kind) : typed
  r.typedResult = `= ${showDb(shown, label, x, kind, c)}`
  r.mirrorResult = `= ${showLin(x, kind, c)}`
  store(name, tag ? level(x, LOG[kind]) : typed, x, kind, c)
}

// ---------- a line typed on the linear side ----------
function evalLin(text: string, c: Ctx, r: RowResult) {
  const { expr, ref } = splitRe(text)
  const { name, rhs } = splitAssign(expr)
  const prefix = name ? `${name} = ` : ''
  const x = tidy(rhs.evaluate(c.lin))

  let top = rhs
  while (top.isParenthesisNode) top = top.content

  // Units decide amplitude or power; a plain ratio takes after the variables it came from.
  // Writing amp(…) or power(…) around the line overrides both.
  const label = top.isFunctionNode && (top.fn.name === 'amp' || top.fn.name === 'power')
  const known = (label ? null : kindOf(x)) ?? ratioKind(top, c.vars)
  const kind = known ?? 'amp'
  const db = level(x, LOG[kind])
  const keep = top.isOperatorNode && top.fn === 'to'
  r.typedResult = `= ${showLin(x, known, c, keep)}`

  if (flat(x).some(v => standard(v).value < 0)) {
    r.mirrorFormula = 'a negative value has no dB level'
  } else {
    // "to" and "re" change the reference shown, never the level that is stored.
    const view = ref ?? (keep && math.isUnit(flat(x)[0]) ? `1 ${flat(x)[0].formatUnits()}` : null)
    const refLabel = view ? `dB re ${view}` : dbLabel(x)
    r.mirrorResult = `= ${showDb(view ? reLevel(x, view, kind) : db, refLabel, x, kind, c)}`
    if (typeof x === 'number' && !known) r.mirrorResult += `  (${fmtDb(level(x, 10))} dB as a power ratio)`

    // Editable text: a constant keeps its reference ("Vh = -50 dB re 1 V"); a formula needs
    // none, because its variables carry their units.
    const asValue = `${prefix}${math.format(db, { precision: 8 })} ${dbLabel(x)}`
    try {
      const node = linToLog(rhs, LOG[kind], c.vars, level)
      r.mirrorFormula = prefix + pretty(node)
      r.mirrorEdit = isConstant(rhs, c.vars) ? asValue : prefix + node.toString()
    } catch (e) {
      if (!(e instanceof NoMirror)) throw e
      r.mirrorFormula = e.message
      r.mirrorEdit = asValue
    }
  }
  store(name, db, x, kind, c)
}

// plot(x, y): x from the linear scope, y in both domains.
function makePlot(xName: string, yName: string, c: Ctx): PlotData {
  for (const v of [xName, yName]) if (!c.vars.has(v)) throw new Error(`unknown variable ${v}`)
  const [xs, ys] = [flat(c.lin.get(xName)), flat(c.lin.get(yName))]
  const db = flat(c.db.get(yName))
  if (xs.length !== ys.length) throw new Error(`${xName} has ${xs.length} values but ${yName} has ${ys.length}`)
  const unit = (v: any) => (math.isUnit(v) ? v.formatUnits() : '')
  const numbers = (vs: any[]) => vs.map(v => (math.isUnit(v) ? v.toNumber(unit(vs[0])) : v) as number)
  return {
    x: numbers(xs),
    db,
    lin: numbers(ys),
    xUnit: unit(xs[0]),
    linUnit: unit(ys[0]),
    dbLabel: dbLabel(ys[0]),
  }
}

export function evaluateAll(lines: Line[], dual = false): RowResult[] {
  const c: Ctx = { lin: new Map(), db: new Map(), vars: new Map(), dual }
  return lines.map(line => {
    const r: RowResult = { typedResult: '', mirrorFormula: '', mirrorResult: '', mirrorEdit: '' }
    const text = readUnits(line.text.trim())
    if (!text) return r
    try {
      const p = text.match(/^plot\(\s*(\w+)\s*,\s*(\w+)\s*\)$/)
      if (p) r.plot = makePlot(p[1], p[2], c)
      else if (line.side === 'log') evalLog(text, c, r)
      else evalLin(text, c, r)
    } catch (e) {
      r.error = (e as Error).message
    }
    return r
  })
}
