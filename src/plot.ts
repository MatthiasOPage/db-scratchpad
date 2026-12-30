import { typeset } from './format'

export type PlotData = {
  x: number[]
  db: number[]
  lin: number[]
  xUnit: string
  dbLabel: string
  linUnit: string
}

export function renderPlot(p: PlotData): HTMLElement {
  const box = document.createElement('div')
  box.className = 'plots'
  box.append(
    figure(p.x, p.db, p.dbLabel, p.xUnit, false),
    figure(p.x, p.lin, `linear, ${p.linUnit || 'ratio'}`, p.xUnit, true),
  )
  return box
}

// Short tick labels: 1k for round thousands, 3 significant figures, exponent form for extremes.
const short = (v: number) => {
  const a = Math.abs(v)
  if (a >= 1e3 && a < 1e6 && Number.isInteger(v / 1e3)) return `${v / 1e3}k`
  return a >= 1e4 || (a < 1e-2 && v !== 0) ? v.toExponential(1) : String(Number(v.toPrecision(3)))
}

function figure(xs: number[], ys: number[], caption: string, xUnit: string, fromZero: boolean) {
  const W = 400, H = 220, L = 58, R = 24, T = 10, B = 30
  // Use a log x axis when x is positive and spans at least two decades.
  const logX = xs.every(x => x > 0) && Math.max(...xs) / Math.min(...xs) >= 100
  const fx = (x: number) => (logX ? Math.log10(x) : x)
  const x0 = fx(Math.min(...xs))
  const x1 = fx(Math.max(...xs))
  let y0 = Math.min(...ys)
  let y1 = Math.max(...ys)
  if (fromZero) y0 = Math.min(0, y0)
  if (y1 === y0) y1 = y0 + 1
  const X = (x: number) => L + ((fx(x) - x0) / (x1 - x0 || 1)) * (W - L - R)
  const Y = (y: number) => H - B - ((y - y0) / (y1 - y0)) * (H - T - B)

  const parts: string[] = []
  for (let i = 0; i <= 4; i++) {
    const v = y0 + ((y1 - y0) * i) / 4
    parts.push(
      `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/>` +
        `<text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${short(v)}</text>`,
    )
  }
  const ticks: number[] = []
  if (logX) for (let d = Math.ceil(x0); d <= Math.floor(x1); d++) ticks.push(10 ** d)
  else for (let i = 0; i <= 4; i++) ticks.push(x0 + ((x1 - x0) * i) / 4)
  for (const t of ticks) {
    parts.push(
      `<line class="grid" x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - B}"/>` +
        `<text x="${X(t)}" y="${H - 10}" text-anchor="middle">${short(t)} ${xUnit}</text>`,
    )
  }
  const pts = xs.map((x, i) => `${X(x)},${Y(ys[i])}`).join(' ')
  const dots = xs.map((x, i) => `<circle cx="${X(x)}" cy="${Y(ys[i])}" r="2.5"/>`).join('')

  const fig = document.createElement('figure')
  fig.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${parts.join('')}<polyline class="trace" points="${pts}"/><g class="dots">${dots}</g></svg><figcaption></figcaption>`
  typeset(fig.querySelector('figcaption')!, caption)
  return fig
}
