import type { MathNode } from 'mathjs'
import { math } from './math'
import { kindOf, LOG, type Kind } from './units'

// What the mirror needs to know about each variable the user has defined.
export type Vars = Map<string, { kind: Kind; hasUnits: boolean; isList: boolean }>

// math.js node constructors (typed loosely to keep this file readable)
const M = math as any
const op = (o: string, fn: string, args: MathNode[]): MathNode => new M.OperatorNode(o, fn, args)
const num = (x: number): MathNode => new M.ConstantNode(Number(x.toPrecision(6)))
const call = (name: string, args: MathNode[]): MathNode => new M.FunctionNode(new M.SymbolNode(name), args)
const unwrap = (n: any): any => (n.isParenthesisNode ? unwrap(n.content) : n)

// Thrown when a formula has no tidy equivalent in the other domain.
export class NoMirror extends Error {}

const uses = (node: MathNode, test: (n: any) => boolean) => {
  let found = false
  node.traverse((n: any) => {
    if (test(n)) found = true
  })
  return found
}

// True when an expression uses none of the user's variables (only numbers, units, functions).
export const isConstant = (node: MathNode, vars: Vars) => !uses(node, n => n.isSymbolNode && vars.has(n.name))

// Show element-wise operators the way an engineer would write them.
export const pretty = (node: MathNode) =>
  node.toString().replace(/\.\*/g, '*').replace(/\.\//g, '/').replace(/\.\^/g, '^')

// ---------- choosing amplitude or power ----------
// A dB formula becomes a power if any variable with units is a power, else an amplitude.
// Plain ratios only decide when nothing has units.
export function formulaKind(node: MathNode, vars: Vars): Kind {
  const used = [...vars].filter(([name]) => uses(node, n => n.isSymbolNode && n.name === name)).map(([, v]) => v)
  const deciding = used.some(v => v.hasUnits) ? used.filter(v => v.hasUnits) : used
  return deciding.some(v => v.kind === 'pow') ? 'pow' : 'amp'
}

// The kind of a plain ratio, from how it was made: RL / NL is an amplitude ratio,
// (RL / NL)^2 a power ratio. A bare number says nothing: null.
export function ratioKind(node: MathNode, vars: Vars): Kind | null {
  const n = unwrap(node)
  const rec = (x: MathNode) => ratioKind(x, vars)
  if (n.isSymbolNode) {
    if (vars.has(n.name)) return vars.get(n.name)!.kind
    try {
      return kindOf(math.unit(n.name))
    } catch {
      return null // a constant such as pi
    }
  }
  if (n.isFunctionNode) {
    if (n.fn.name === 'amp') return 'amp'
    if (n.fn.name === 'power') return 'pow'
    const k = n.args.length ? rec(n.args[0]) : null
    return n.fn.name === 'sqrt' && k === 'pow' ? 'amp' : k
  }
  if (!n.isOperatorNode) return null
  const k = rec(n.args[0])
  if (n.fn === 'to') return k
  if (n.fn === 'pow' || n.fn === 'dotPow') {
    const e = isConstant(n.args[1], vars) ? Math.abs(n.args[1].evaluate()) : 1
    if (k === 'amp' && e === 2) return 'pow'
    return k === 'pow' && e === 0.5 ? 'amp' : k
  }
  const kinds = n.args.map(rec)
  return kinds.includes('pow') ? 'pow' : kinds.includes('amp') ? 'amp' : null
}

// ---------- dB formula → linear formula ----------
// a + b → a·b,  a − b → a/b,  c·a → a^c,  L → 10^(L/20) or 10^(L/10),
// a (+) b → sqrt(a^2 + b^2) for amplitudes, a + b for powers
export function logToLin(node: MathNode, kind: Kind, vars: Vars): MathNode {
  // Vectors need the element-wise operators; single values read better without the dots.
  const isList = uses(node, n => n.isArrayNode || (n.isSymbolNode && !!vars.get(n.name)?.isList))
  const mul = (a: MathNode, b: MathNode) => (isList ? op('.*', 'dotMultiply', [a, b]) : op('*', 'multiply', [a, b]))
  const div = (a: MathNode, b: MathNode) => (isList ? op('./', 'dotDivide', [a, b]) : op('/', 'divide', [a, b]))
  const pow = (a: MathNode, c: number) =>
    isList ? op('.^', 'dotPow', [a, num(c)]) : op('^', 'pow', [a, num(c)])

  const build = (x: MathNode, want: Kind): MathNode => {
    const n = unwrap(x)
    const rec = (y: MathNode) => build(y, want)
    const root = (y: MathNode) => (isList && n.args.length > 1 ? pow(y, 0.5) : call('sqrt', [y]))

    if (n.isSymbolNode && vars.has(n.name)) {
      const kind = vars.get(n.name)!.kind
      if (kind === want) return n
      return want === 'pow' ? pow(n, 2) : isList ? pow(n, 0.5) : call('sqrt', [n])
    }
    if (n.isArrayNode) return new M.ArrayNode(n.items.map(rec))
    const L = constantLevel(n, vars)
    if (L !== null) return op('^', 'pow', [num(10), op('/', 'divide', [num(L), num(LOG[want])])])

    if (n.isOperatorNode) {
      const [a, b] = n.args
      switch (n.fn) {
        case 'add':
          return mul(rec(a), rec(b))
        case 'subtract':
          return div(rec(a), rec(b))
        case 'unaryMinus':
          return div(num(1), rec(a))
        case 'unaryPlus':
          return rec(a)
        case 'multiply':
          if (isConstant(a, vars)) return pow(rec(b), a.evaluate())
          if (isConstant(b, vars)) return pow(rec(a), b.evaluate())
          break
        case 'divide':
          if (isConstant(b, vars)) return pow(rec(a), 1 / b.evaluate())
          break
      }
    }
    if (n.isFunctionNode) {
      const name = n.fn.name
      if (name === 'psum' || name === 'psub') {
        // Levels combine as powers, whatever the kind of the result.
        const parts: MathNode[] = n.args.map((y: MathNode) => build(y, 'pow'))
        const total =
          name === 'psub'
            ? op('-', 'subtract', parts)
            : parts.length === 1
              ? call('sum', parts)
              : parts.reduce((s, p) => op('+', 'add', [s, p]))
        return want === 'pow' ? total : root(total)
      }
      if (name === 'amp' || name === 'power') return rec(n.args[0])
    }
    throw new NoMirror(`no linear form for ${n.toString()}`)
  }
  return build(node, kind)
}

// Multiply a linear expression by its reference: 10 ^ (-165 / 20) * 1 V/uPa
export const withRef = (node: MathNode, ref: string) => op('*', 'multiply', [node, math.parse(ref)])

// Label a formula amp(…) or power(…), for when its units alone would say otherwise.
export const labelled = (node: MathNode, kind: Kind) => call(kind === 'amp' ? 'amp' : 'power', [node])

// The dB number of a constant (-165, or a typed formula like 20*log10(3.162e-3)), or null.
// Power sums are left alone so their mirror shows each term.
function constantLevel(n: any, vars: Vars): number | null {
  if (!isConstant(n, vars)) return null
  if (uses(n, m => m.isFunctionNode && (m.fn.name === 'psum' || m.fn.name === 'psub'))) return null
  try {
    const v = n.evaluate()
    return typeof v === 'number' ? v : null
  } catch {
    return null
  }
}

// ---------- linear formula → dB formula ----------
// Writes k·log10(node) using the variables' dB levels. Powers and roots only change k:
// 10·log10(p^2) = 20·log10(p), which is just p's level.
export function linToLog(
  node: MathNode,
  k: number,
  vars: Vars,
  level: (value: any, k: number) => any, // k·log10 of a value, relative to its standard reference
): MathNode {
  const n = unwrap(node)
  const rec = (x: MathNode, kx = k) => linToLog(x, kx, vars, level)
  const scale = (x: MathNode, c: number) =>
    c === 1 ? x : c === -1 ? op('-', 'unaryMinus', [x]) : op('*', 'multiply', [num(c), x])
  // a ± b, written tidily: a - 5 rather than a + -5, and nothing for ± 0
  const join = (a: MathNode, b: any, sign: 1 | -1): MathNode => {
    if (b.isConstantNode && b.value === 0) return a
    if (b.isConstantNode && b.value < 0) return join(a, num(-b.value), sign === 1 ? -1 : 1)
    return sign === 1 ? op('+', 'add', [a, b]) : op('-', 'subtract', [a, b])
  }

  if (n.isSymbolNode && vars.has(n.name)) return scale(n, k / LOG[vars.get(n.name)!.kind])
  if (isConstant(n, vars)) {
    const L = level(n.evaluate(), k)
    return math.isMatrix(L) ? new M.ArrayNode((L.toArray() as number[]).map(num)) : num(L)
  }
  // A sum adds powers only under 10·log10. Adding amplitudes assumes they are in phase.
  const sumOnly = (name: string, args: MathNode[]) => {
    if (Math.abs(k) !== 10) throw new NoMirror('in-phase sum: no simple dB form')
    return scale(call(name, args.map(x => rec(x, 10))), k / 10)
  }
  if (n.isOperatorNode) {
    const [a, b] = n.args
    switch (n.fn) {
      case 'multiply':
      case 'dotMultiply':
        return join(rec(a), rec(b), 1)
      case 'divide':
      case 'dotDivide':
        return join(rec(a), rec(b), -1)
      case 'pow':
      case 'dotPow':
        if (isConstant(b, vars)) return rec(a, k * b.evaluate())
        break
      case 'add':
        return sumOnly('psum', [a, b])
      case 'subtract':
        return sumOnly('psub', [a, b])
      case 'to':
        return rec(a) // a unit conversion keeps the value; only the reference shown changes
    }
  }
  if (n.isFunctionNode) {
    const name = n.fn.name
    if (name === 'sqrt') return rec(n.args[0], k / 2)
    if (name === 'sum' && n.args.length === 1) return sumOnly('psum', [n.args[0]])
    if (name === 'amp' || name === 'power') return rec(n.args[0])
  }
  throw new NoMirror(`no dB form for ${n.toString()}`)
}
