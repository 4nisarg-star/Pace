# LitOps Pace

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**An early-warning system for mass-tort case operations.** Every night it asks one question of each client cohort: *at the speed clients are actually moving, will this cohort be ready to file before its deadline?* It ranks the cohorts that won't for an analyst. It also routes the ones an analyst can't fix to a director, and drafts a plain-language brief for the litigation team.

**Live demo:** _add the Netlify URL here once the site is connected (see [Deploy](#tests-and-deploy))._

> Academic project. Every campaign, cohort, vendor and client in the demo is **synthetic**, generated deterministically from a seed. No real case data is used.

<p>
  <img src="docs/queue-desktop.jpg" alt="Analyst queue in Operate view: six critical, three behind and three watch cohorts, each with where clients are stuck, days left and clients at risk" width="62%">
  <img src="docs/cohort-phone.jpg" alt="West Coast cohort on a phone in Operate view: critical, with three plain-language lines on what is wrong" width="30%">
</p>

## Key metrics

All measured on the default demo portfolio (seed 2031). Run `npx vite-node scripts/portfolio-report.ts` to reproduce them.

| | |
|---|---|
| Synthetic portfolio | 8 campaigns, 60 cohorts, 39,852 clients |
| Time to score every cohort | about 20 ms on a laptop (portfolio build: about 75 ms) |
| Flag rate today | 20% (12 of 60 cohorts), inside the 15–25% target band |
| Flag rate predicted by the calibration model | 19.6% (orange or red: 5.0%) |
| Flag rate across 12 other seeds | mean inside 15–25% (pinned by a test) |
| Tests | 71 passing (Vitest), covering the engine, the stress tests and the simulator |
| Production bundle | 80 KB JS + 9 KB CSS, gzipped; no runtime dependencies besides React |

## Features

- **Two views, one toggle.** *Operate* (the default) shows only what someone needs to make the call: status, the action, where clients are stuck, days left and who is at risk. *Logic* shows everything behind it: adjusted score and raw pace with 80% bands, urgency factor, per-stage rates, 60-day history, the worked maths, replay and the methodology. The choice is remembered per browser.
- **Analyst queue.** Flagged cohorts first, most severe at the top. You can filter (flagged, not scored, data alerts, all), search, and sort. Each row shows a 30-day trend line.
- **Cohort detail.** The page lists in plain English why a cohort was flagged, followed by the score, raw pace with an 80% band, the deadline, clients at risk and a projected finish. Below that are a 60-day score chart, the full pipeline with per-stage pace, and a step-by-step working of the maths for that exact cohort.
- **Escalation is always human.** Only an analyst can escalate a cohort to the director, and only the director can send it on to legal. Each escalation keeps a thread of notes and the score at the time it was raised.
- **Attorney briefs.** These are drafted from a template when a director sends a cohort to legal. A brief contains a delay summary, a timeframe estimate and two finish dates. It contains no recommended next steps.
- **Manual overrides.** An analyst can set a stage-duration override for one cohort. Overrides are stored separately and never change the historical baseline.
- **Replay.** A slider at the top rescores the whole portfolio as of any of the last 60 business days, using only the data that had synced by then.
- **Methodology page.** It covers what changed from the original design and why, the stress-test tables, the calibration model with live sliders, the edge cases, and every parameter. All of it is computed live by the same engine that scores the queue.
- **Hairline design language.** 1 px rules instead of boxes and shadows, one cobalt accent kept apart from the status colours, monospace caps labels over Space Grotesk titles, outline buttons and underline fields. Light uses the "paper" palette, dark uses "ink", following the system setting.
- **Built for phones and print.** On a phone (about 390 px wide) the sidebar becomes a bottom tab bar, tables become cards, and tap targets are at least 44 px. Every status pairs an icon and a word with its colour.

## Architecture

```
src/
  engine/        pure TypeScript, no React: the system itself
    calendar.ts    business-day calendar (US federal holidays 2025–2028)
    stats.ts       seeded RNG, Poisson intervals, normal CDF/quantile
    scoring.ts     scoreCohort(): pace, urgency, at-risk, tiers, data checks
    stress.ts      the stress tests behind every methodology table
    config.ts      every threshold in one place
  data/simulate.ts deterministic synthetic portfolio (capacity queues, vendor delays, ghost clients)
  brief/brief.ts   attorney brief drafted from the score
  state/store.tsx  escalations, notes, overrides and reviews (localStorage)
  ui/ pages/       React views (Operate / Logic); charts are hand-built SVG
tests/             Vitest suites for the engine, the stress tests and the simulator
docs/methodology.md  the full write-up: equations, stress tests, thresholds, edge cases
```

The scoring engine is pure functions over event data. It has no dependency on React, so the queue, the stress tests and the unit tests all run exactly the same code. The only runtime dependencies are React and React DOM. There is no backend: the whole demo is a static site.

How a cohort is scored, in short (full detail in [docs/methodology.md](docs/methodology.md)):

1. Rebuild each client's stage as of day *t*. Clients idle far longer than usual are set aside as **stale**: counted as at risk, but left out of the pace ratio.
2. For each stage, the **effective window** is the business days left minus the typical time every later stage takes. The rate the cohort needs is remaining clients ÷ effective window.
3. Measure the actual rate over a **lookback** long enough to expect about 15 completions, between 5 and 20 business days. Pace is actual ÷ needed, with an 80% Poisson band.
4. The **bottleneck** is the slowest stage that holds a meaningful share of clients.
5. An **urgency** factor (0.5 → 2.5, quadratic in elapsed time) scales the *shortfall* below 100, never the score itself.
6. A cohort is flagged only if the whole 80% band sits below 100, or if clients provably can't finish in time.

## Decisions I made

- **Urgency scales the shortfall, not the score.** In the original design, urgency multiplied the score, so a cohort at 50% pace looked *better* near the deadline (urgency > 1). Now `adjusted = 100 − (100 − pace) × u`, so being behind gets worse as time runs out, and being ahead is never penalised.
- **Later stages take time off the window.** The original weighted milestones by duration, which made intake look 330% on pace in a cohort that couldn't possibly finish. Subtracting the typical time of every later stage makes "infeasible" an explicit result instead of a number that looks healthy.
- **Flag only on evidence, at a calibrated rate.** With small cohorts, Poisson noise alone produced 20–40% false alarms, so a cohort is flagged only when the whole 80% band sits below 100. Too few expected events gives "not scored", not a guess. Checked analytically, the handoff's thresholds would flag 74.8% of cohorts (not the claimed 42%). With 75/50/35 on the adjusted score the model predicts 19.6%, and the synthetic portfolio measures 20%.
- **Stale clients are a separate signal.** Ghost clients who never answer intake made intake the "bottleneck" at 0% pace. They are now counted as at risk and called out by name, but they don't drag the pace ratio of clients who are actually moving.
- **Operate first, logic on demand.** The people acting on a flag need the decision, not the derivation. The default view drops every ratio, band and formula, and turns the engine's reasons into plain sentences ("741 clients are waiting at medical records received, with Meridian Retrieval"). The full working is one click away, so the system stays auditable.
- **Nothing in the brief tells attorneys what to do.** Briefs are drafted from a template, so every number can be traced back to the score. They are labelled as auto-drafted, and they hold a summary and a timeframe only, as the design requires.

## Run locally

Requires Node 20+.

```bash
npm ci
npm run dev        # http://localhost:5173
```

The demo saves escalations and notes in your browser. Use **Reset demo** in the sidebar to start over.

## Tests and deploy

```bash
npm test           # Vitest: engine, stress tests, simulator
npm run typecheck  # tsc, strict
npm run build      # type-check, then production build to dist/
```

Netlify builds from `netlify.toml` (`npm run build`, publish `dist`, Node 20). Each pushed branch gets a deploy preview. There are no environment variables and no secrets. `.env.example` exists only as a placeholder.

## License

[MIT](LICENSE) © 2026 Nisarg Brahmbhatt
