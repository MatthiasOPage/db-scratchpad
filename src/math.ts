import { create, all } from 'mathjs'

export const math = create(all)

// A number, or every number in a vector, as one plain list.
export const flat = (x: any): any[] => (math.isMatrix(x) ? (x.toArray() as any[]).flat(Infinity) : [x])

const powerSum = (levels: number[]) => 10 * Math.log10(levels.reduce((s, L) => s + 10 ** (L / 10), 0))
const powerDiff = ([a, b]: number[]) => 10 * Math.log10(10 ** (a / 10) - 10 ** (b / 10))

// Apply f to plain numbers, or element by element when any argument is a vector.
function elementwise(f: (xs: number[]) => number, xs: any[]): any {
  const list = xs.find(x => math.isMatrix(x))
  if (!list) return f(xs)
  return math.matrix(flat(list).map((_, i) => f(xs.map(x => (math.isMatrix(x) ? flat(x)[i] : x)))))
}

math.import(
  {
    // Power sum of dB levels, written (+): 10·log10(Σ 10^(L/10)). One vector alone is totalled.
    psum: (...xs: any[]) => (xs.length === 1 ? powerSum(flat(xs[0])) : elementwise(powerSum, xs)),
    // Power difference: removes b from a, such as background noise from a total.
    psub: (a: any, b: any) => elementwise(powerDiff, [a, b]),
    // Labels for plain ratios: amp(4) is 12.04 dB, power(4) is 6.02 dB. The number is unchanged.
    amp: (x: any) => x,
    power: (x: any) => x,
  },
  { override: true },
)
