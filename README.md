# dB ⇄ lin

A two-column calculator for level math. Type a line in dB or in linear units, and the other side shows the matching formula and result.

**Open it: https://matthiasopage.github.io/db-scratchpad/**

It runs in any browser, installs on a phone or PC, and works offline. Your calculations stay on your device.

![The calculator on a wide screen](docs/screenshot.png)

## What you can type

| Line | What it does |
| --- | --- |
| `Vh = 3.162 mV` | A value with units: −50.00 dB re 1 V |
| `M = -165 dB re 1 V/uPa` | A level with its reference |
| `RL = Vh - M` | dB math; the linear side shows `Vh/M` with the units worked out |
| `NL = 108 (+) 103 (+) 106 dB re 1 uPa` | Power sum |
| `RL re 20 uPa` | The same level, shown against another reference |
| `p to psi` | Unit conversion on the linear side |
| `power(4)` | Read a plain number as a power ratio (6.02 dB instead of 12.04 dB) |
| `plot(f, Nf)` | Two vectors plotted on a dB axis and a linear axis |

The units decide between 20·log and 10·log. V, Pa and V/µPa are amplitudes (20·log). W, Hz and squared units such as µPa²/Hz are powers (10·log).

## Run it yourself

You need Node 22.12 or newer.

```bash
npm install
npm run dev
```

GitHub Pages serves the site from the `gh-pages` branch, which holds the built files. Pushing to `main` does not publish. If you rename the repository, change `base` in `vite.config.ts` to match.

## License

[MIT](LICENSE) © 2026 Matthias Page. You can use, change and share this for free, including commercially, as long as you keep the copyright notice and license text.

Built with [math.js](https://mathjs.org) (Apache 2.0). Licenses for the bundled libraries are in [third-party-licenses.txt](public/third-party-licenses.txt).
