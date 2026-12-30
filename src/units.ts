import { math, flat } from './math'

// Amplitudes (V, uPa, m) take 20·log10; powers (W, uPa^2, Hz) take 10·log10.
export type Kind = 'amp' | 'pow'
export const LOG = { amp: 20, pow: 10 }

type Part = { name: string; power: number }

// "uPa * V^-1": the unit string math.js expects in x.to(...)
const unitString = (ps: Part[]) => ps.map(p => (p.power === 1 ? p.name : `${p.name}^${p.power}`)).join(' * ')

// A unit's parts, renamed and with repeats combined: uPa / (V uPa) → V^-1
function partsOf(u: any, rename: (p: any) => Part): Part[] {
  const total = new Map<string, number>()
  for (const p of u.units) {
    const { name, power } = rename(p)
    total.set(name, (total.get(name) ?? 0) + power)
  }
  return [...total].filter(([, power]) => Math.abs(power) > 1e-9).map(([name, power]) => ({ name, power }))
}

// Apply f to a unit, or to every unit in a vector. Plain numbers pass through.
const each = (x: any, f: (u: any) => any): any =>
  math.isMatrix(x) ? math.map(x, (v: any) => each(v, f)) : math.isUnit(x) ? f(x) : x

// Cancel repeated units and keep the prefixes as typed. All cancelled → a plain number.
export const tidy = (x: any) =>
  each(x, (u: any) => {
    const spelled = new Map<string, string>() // base name → first spelling, with its prefix
    const ps = partsOf(u, p => {
      const name = spelled.get(p.unit.name) ?? p.prefix.name + p.unit.name
      spelled.set(p.unit.name, name)
      return { name, power: p.power }
    })
    return ps.length ? u.to(unitString(ps)) : u.value
  })

// ---------- amplitude or power? ----------
const POWERS = ['W', 'J', 'Hz', 's', 'W/m^2', 'J/m^2']
const DIRECT = new Set(['W', 'watt', 'J', 'joule', 'BTU', 'Hz', 'hertz', 's', 'sec', 'second', 'min', 'minute', 'hr', 'hour'])
const isMultiple = (x: number, of: number) => Math.abs(x / of - Math.round(x / of)) < 1e-9

// W, J, Hz and s are powers, and so is anything squared (uPa^2, V^2/Hz). The rest are
// amplitudes (V, uPa/V, V/Hz^0.5). A plain number has no units to go by: null.
export function kindOf(x: any): Kind | null {
  const u = flat(x)[0]
  if (!math.isUnit(u)) return null
  if (POWERS.some(p => u.equalBase(math.unit(p)))) return 'pow'
  const field = u.units.filter((p: any) => !DIRECT.has(p.unit.name))
  if (!field.length) return u.units.every((p: any) => isMultiple(p.power, 1)) ? 'pow' : 'amp'
  return field.every((p: any) => isMultiple(p.power, 2)) ? 'pow' : 'amp'
}

// ---------- standard references ----------
// Levels are stored relative to 1 of these units, so dB math always matches linear math.
// Pressures use uPa. Anything not listed uses its own unit without a prefix (kHz → Hz).
const STANDARD: Record<string, [string, number]> = {
  Pa: ['uPa', 1], pascal: ['uPa', 1], psi: ['uPa', 1], atm: ['uPa', 1], bar: ['uPa', 1],
  g: ['kg', 1], gram: ['kg', 1], lbm: ['kg', 1], lb: ['kg', 1], lbs: ['kg', 1], lbf: ['N', 1], BTU: ['J', 1],
  meter: ['m', 1], ft: ['m', 1], foot: ['m', 1], feet: ['m', 1], in: ['m', 1], inch: ['m', 1],
  yd: ['m', 1], yard: ['m', 1], mi: ['m', 1], mile: ['m', 1],
  L: ['m', 3], l: ['m', 3], liter: ['m', 3], litre: ['m', 3], gal: ['m', 3], gallon: ['m', 3],
  sec: ['s', 1], second: ['s', 1], min: ['s', 1], minute: ['s', 1], hr: ['s', 1], hour: ['s', 1],
  hertz: ['Hz', 1], volt: ['V', 1], watt: ['W', 1], joule: ['J', 1],
}

// A value as a multiple of its standard reference: 2 Pa → { value: 2e6, units: 'uPa' }
export function standard(x: any): { value: number; units: string } {
  if (!math.isUnit(x)) return { value: x, units: '' }
  const ps = partsOf(x, p => {
    const [name, n] = STANDARD[p.unit.name] ?? [p.unit.name, 1]
    return { name, power: p.power * n }
  })
  if (!ps.length) return { value: x.value as any, units: '' }
  const s = x.to(unitString(ps))
  return { value: s.toNumber(unitString(ps)), units: s.formatUnits() }
}

// ---------- metric and imperial display ----------
// Metric unit (by its base name, without prefix) → imperial counterpart.
const TO_IMPERIAL: Record<string, string> = {
  Pa: 'psi', m: 'ft', meter: 'ft', g: 'lbm', gram: 'lbm',
  L: 'gal', l: 'gal', liter: 'gal', litre: 'gal',
  N: 'lbf', J: 'BTU', degC: 'degF',
}
// Imperial unit → metric counterpart. Metric is the standard display.
const TO_METRIC: Record<string, string> = {
  psi: 'Pa', ft: 'm', foot: 'm', feet: 'm', in: 'cm', inch: 'cm', yd: 'm', yard: 'm',
  mi: 'km', mile: 'km', gal: 'L', gallon: 'L', floz: 'mL', cup: 'mL', pint: 'L', quart: 'L',
  lbm: 'kg', lb: 'kg', lbs: 'kg', lbf: 'N', BTU: 'J', degF: 'degC',
}

// Swap each unit that has a counterpart in the table; null if none did.
function swap(u: any, table: Record<string, string>) {
  if (!u.units.some((p: any) => table[p.unit.name])) return null
  const ps = partsOf(u, p => ({ name: table[p.unit.name] ?? p.prefix.name + p.unit.name, power: p.power }))
  try {
    return u.to(unitString(ps))
  } catch {
    return null // e.g. degC inside a compound unit
  }
}

// Show imperial inputs in metric: 5 gal/min → 18.93 L/min.
export const metric = (x: any) => each(x, (u: any) => swap(u, TO_METRIC) ?? u)

// The imperial equivalent of a single value, or null (vectors and plain numbers have none).
export const imperial = (x: any) => (math.isUnit(x) ? swap(x, TO_IMPERIAL) : null)
