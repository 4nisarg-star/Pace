# Pace scoring: methodology

This document answers the math handoff. It covers the refined equations for the five open problems, the stress tests behind each one, the final thresholds, the edge cases found in testing, and a plain-English summary for analysts.

Every number here is produced by the code. The tables come from `src/engine/stress.ts`, the live system uses `src/engine/scoring.ts`, and the unit tests in `tests/` pin both. The in-app **Methodology** page renders the same tables live.

**Units.** Everything is in business days (bd): weekends and US federal holidays 2025–2028 are excluded. The original design mixed a business-day lookback with a calendar-day deadline, which understated pace by about 29%.

**Unchanged design decisions.** Escalation is always human-initiated. Historical baselines are the default, and manual overrides are stored separately so they never contaminate the baseline. Attorneys see auto-drafted briefs only, with a delay summary and a timeframe and no recommended next steps. The system is internal only.

---

## The pipeline

For a cohort scored on day *t*, with *B* business days left to the deadline:

1. **Reconstruct.** Place each client on the milestone path using only events synced by day *t*. A client is **stale** if they have been idle in a stage for more than `max(15 bd, 4 × that stage's median)`. Stale clients count toward at-risk, but they are left out of WIP and of the pace ratio.
2. **Effective window** for stage *s*:  `W_s = B − Σ median(later stages)`. If `W_s ≤ 0` while clients remain before *s*, the stage is **infeasible** (past its point of no return).
3. **Required rate:**  `r_s = remaining_s / W_s`, where remaining is the number of clients not yet through *s*.
4. **Lookback:**  `L = clamp(⌈15 / r_s⌉, 5, 20)` bd, capped at the cohort's history and the last synced day.
5. **Actual rate:**  `a_s = k / L`, where *k* is the number of completions in the lookback.
6. **Pace:**  `p_s = 100 × a_s / r_s`, with an 80% Poisson interval on *k* (Wilson–Hilferty, z = 1.2816).
7. **Bottleneck.** The cohort's pace is the pace of the slowest *active* stage. A stage is active when its live WIP is at least `max(2, ⌈10% × live open clients⌉)`. If no stage qualifies, the stage with the most WIP is used.
8. **Urgency:**  `u = 0.5 + 2f²`, where `f` is the fraction of the original timeline elapsed. **Adjusted score**: `100 − (100 − p) × u` when `p < 100`; otherwise `p` unchanged.
9. **Critical path.** A client is at risk if `max(median − daysInStage, 0.25 × median) + Σ downstream medians > B`.
10. **Tier.** The final tier is the worse of the score tier and the at-risk tier (see [Final thresholds](#final-thresholds)).

---

## Problem 1: Noise floor

**Original.** Fixed size cut-offs at 20 and 50 clients, plus a "one zero day" test that ignores cohort size.

**Refined.** The decision depends on the expected number of events, not on the number of clients:

- **Low signal.** If fewer than 4 completions are expected in the lookback (`r × L < 4`), the cohort is shown as *Not scored*. The exception is when its 80% band already clears the decision: wholly above 100, or wholly below the threshold. The critical-path check still runs.
- **Evidence gate.** A score tier is applied only when the **upper** end of the 80% band is below 100. Being behind on the point estimate alone is not enough evidence.

**Stress test.** False-alarm rate for a cohort that is truly on pace (`true rate = required`), 30 bd to deadline:

| Cohort size | Original lookback | Original false-alarm rate | Refined lookback | Refined false-alarm rate | Detection at 50% true pace |
|---:|---:|---:|---:|---:|---:|
| 5 | 7 | 39% | 20 | 7% (low signal) | 26% |
| 10 | 7 | 44% | 20 | 10% | 50% |
| 15 | 7 | 47% | 20 | 10% | 63% |
| 20 | 7 | 28% | 20 | 9% | 71% |
| 50 | 7 | 18% | 12 | 8% | 82% |
| 100 | 7 | 11% | 6 | 8% | 82% |
| 500 | 7 | 0.7% | 5 | 1.5% | >99% |

A 5-client cohort with 180 bd left had an 86% false-alarm rate under the original rule. It now has 0%, because it is marked low-signal.

## Problem 2: Lookback

**Original.** `max(14, min(7, ⌊d/2⌋))` always evaluates to 14. The intended `min(7, ⌊d/2⌋)` shrinks to 1 day with 3 days left, so a single quiet day decides the score.

**Refined.** `L = clamp(⌈15 / r⌉, 5, 20)`. The window looks back at past work, so it has no reason to shrink near the deadline. Sizing it to expect about 15 completions keeps the Poisson noise near ±25%. The 5-bd floor caps the effect of one zero day at a fifth of the score.

**Stress test.** False-alarm rate for an on-pace cohort, small (50 clients) and large (500):

| Days left | Original L | Refined L (small) | Original, small | Refined, small | Refined, large |
|---:|---:|---:|---:|---:|---:|
| 3 | 1 | 5 | 14.5% | 1.5% | 0% |
| 5 | 2 | 5 | 12.7% | 4.3% | 0% |
| 7 | 3 | 5 | 12.8% | 8.8% | 0% |
| 14 | 7 | 6 | 10.5% | 8.0% | 0% |
| 30 | 7 | 12 | 17.8% | 7.7% | 0% |
| 60 | 7 | 20 | 31.5% | 8.5% | 0.04% |
| 180 | 7 | 20 | 53.9% | 6.4% | 2.5% |

## Problem 3: Urgency curve

**Original.** The score was multiplied by urgency: `adjusted = pace × u`. A cohort at 75% pace on deadline day with `u = 2` scored **150%**, so a cohort that was behind looked ahead of pace and landed in the "anomaly" band.

**Refined.** Urgency multiplies the **shortfall**: `adjusted = 100 − (100 − pace) × u`. Ahead-of-pace scores are never changed. The quadratic curve `u = 0.5 + 2f²` is chosen over linear and step curves:

- It is forgiving early on (×0.5 at the start, when there is still time to recover).
- It is neutral at the midpoint (×1.0).
- It is steep at the end (×2.5 on deadline day).

**Stress test.** A cohort held at 75% pace across a 180-bd timeline:

| Day | Elapsed | Original (×) | Linear | Quadratic | Step |
|---:|---:|---:|---:|---:|---:|
| 10 | 6% | 79 | 85 | 87 | 88 |
| 60 | 33% | 100 | 71 (yellow) | 82 | 88 |
| 90 | 50% | 113 | 63 (yellow) | 75 | 75 |
| 120 | 67% | 125 | 54 (yellow) | 65 (yellow) | 75 |
| 150 | 83% | 138 | 46 (orange) | 53 (yellow) | 56 (yellow) |
| 160 | 89% | 142 | 43 (orange) | 48 (orange) | 56 (yellow) |
| 179 | 99% | 150 | 38 (orange) | 38 (orange) | 38 (orange) |

Why not the others:

- **Original:** it never flags this cohort.
- **Linear:** it flags it by day 60, when there is plenty of time left.
- **Step:** it jumps a whole tier overnight at each boundary, which reads as noise to an analyst.

The curve can be switched in the app (Methodology → Urgency) to compare the curves on the live queue.

## Problem 4: Flag-rate calibration

**Original.** The handoff claimed that thresholds of 100 / 80 / 60 flag 42% of cohorts under N(90, 15), and the stress-test file claimed that 85 / 65 / 50 flag 19%. Both claims were checked analytically, integrating the urgency factor over a uniform position in the timeline rather than drawing random samples:

| Thresholds (yellow / orange / red) | Score | Claimed | Actual flagged | Orange or red | Red |
|---|---|---:|---:|---:|---:|
| 100 / 80 / 60 (handoff) | raw | 42% | **74.8%** | 25.2% | 2.3% |
| 85 / 65 / 50 (stress-test file) | raw | 19% | **36.9%** | 4.8% | 0.4% |
| 75 / 50 / 35 | raw | — | 15.9% | 0.4% | 0.01% |
| **75 / 50 / 35 (final)** | **adjusted, quadratic** | — | **19.6%** | **5.0%** | **2.0%** |

For an exact 20% target, the yellow cut-off would be 77.4 with no urgency, or 75.4 with quadratic urgency. The round number 75 is used.

**Measured on the synthetic portfolio (seed 2031):** 12 of 60 cohorts are flagged (20%). A test pins the mean over 12 other seeds inside 15–25%.

## Problem 5: Milestone weighting

**Original.** `required × (milestone duration ÷ mean duration)`. This looks only at the current step. A cohort still at intake, with 60 days left and a 66-day path ahead of it, read **330% pace**.

**Refined.** The effective window (pipeline step 2) subtracts the time every later stage needs. The required rate therefore rises for early stages, and a stage with no window left is reported as infeasible instead of scored.

**Stress test.** The handoff's example: 60 bd left, 100 clients.

| Stage | Median (bd) | Downstream (bd) | Original pace | Effective window | Refined pace |
|---|---:|---:|---:|---:|---:|
| Intake / email response | 3 | 63 | 330% | −3 bd | **past point of no return** |
| Identity verification | 5 | 58 | 198% | 2 bd | 3% |
| Medical records received | 45 | 13 | 22% | 47 bd | 71% |
| Records review | 7 | 6 | 141% | 54 bd | 81% |
| Evidence scoring | 2 | 4 | 495% | 56 bd | 84% |
| Client sign-off | 4 | 0 | 248% | 60 bd | 90% |

Medians come from the historical baseline. An analyst can override them for a single cohort (for example, after a vendor change); overrides are stored separately and never feed back into the baseline.

---

## Final thresholds

| Parameter | Value | Reason |
|---|---|---|
| Lookback | 5–20 bd, target 15 events | The floor limits a one-day swing to a fifth of the score; the target keeps noise near ±25% |
| Low-signal floor | 4 expected events | Below this, the 80% band runs from about half to nearly double the estimate |
| Confidence band | 80%, z = 1.2816 | Wilson–Hilferty approximation of the exact Poisson interval |
| Bottleneck share | ≥ max(2, 10% of live open clients) | A stage must hold a real share of clients before it is blamed |
| Stale client | > 4× median and ≥ 15 bd idle | Separates outreach problems from throughput problems |
| Overdue floor | 0.25 × median | An overdue client is not assumed to be about to finish |
| Urgency | 0.5 + 2f² | Neutral at the midpoint, ×2.5 on deadline day |
| Score tiers | yellow < 75, orange < 50, red < 35 | Calibrated to about 20% / 5% / 2% under N(90, 15) |
| At-risk tiers | ≥ 2% / 5% / 10% of enrolled clients | A share of the whole cohort, so two stragglers in 250 don't read like two in four |
| Final stretch | ≤ 5 bd left | Lead with client counts, not ratios |
| Sync stall | ≥ 5 bd with zero completions, with ≥ 5 live open clients and prior activity | One business week of silence while work is open |
| Volume spike | ≥ 15, > 3× the 20-day mean and > 6σ | Rare enough by chance (p < 10⁻⁹) to be almost always a data event |

Tier meanings: **yellow** means watch, **orange** means investigate today, and **red** means act now, with the director notified. Data checks are shown as separate chips and never change the tier.

## Edge cases found in testing

- **Deadline extended mid-campaign.** Urgency is measured against the original timeline, so an extension reads as less time elapsed rather than as a reset. The required rate uses the new deadline.
- **Clients spread across milestones.** Every stage is scored. Stages starved by an upstream delay are shown but not blamed.
- **Unresponsive ("ghost") clients.** Before this fix they made intake the bottleneck at 0% pace. They are now handled as stale clients: listed for outreach, and still counted by the critical-path check.
- **Zero completions in a large cohort.** A stopped sync and a stopped team look identical in the ratio, so a *Sync stalled* data chip asks the analyst to check the data first.
- **Bulk vendor delivery.** A one-day spike gets a *Volume spike* chip, so the analyst confirms it before trusting the jump in pace.
- **Very small cohorts.** Shown as *Not scored* unless the band clears the decision. The critical-path check still flags clients who cannot make it.
- **Best-rate projection versus the critical path.** A projection at the cohort's best 10-day rate could promise an on-time finish while some clients couldn't physically finish in time. Projections are now floored at the longest remaining path among live clients.
- **Late intake.** Clients who sign after the scoring day are not enrolled yet, so replaying an earlier day shows exactly what the analyst saw then.
- **Projection beyond the calendar.** Finish dates more than a few years out are shown as not estimable instead of as a false date.

## For analysts, in plain English

Every night the system asks one question of each cohort: *at the speed clients are actually moving, will this cohort be ready to file before its deadline?*

It finds the cohort's bottleneck, which is the slowest milestone where a meaningful share of clients is waiting. It then compares how many clients cleared that milestone recently with how many need to clear it each day. The "needed" number already leaves room for every step that comes after, so a cohort waiting on hospital records is judged against a much tighter window than one waiting on a signature.

Recent speed is measured over enough business days to see about fifteen completions, so a quiet Friday or a holiday doesn't cause a false alarm. When a cohort is too small to measure, it is marked **Not scored** rather than guessed at.

A shortfall counts for less early in a campaign, when there is time to recover, and for up to two and a half times as much in the final weeks. Separately, the system counts clients who couldn't finish even if every remaining step went at its usual speed. Those clients are flagged whatever the pace looks like.

**Yellow** means keep an eye on it. **Orange** means investigate today. **Red** means act now; your director is notified. A gray **data** chip means the numbers themselves look wrong, such as a sync that stopped or an implausible one-day spike, so check the data before trusting the score.
