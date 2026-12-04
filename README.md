# Undervisited Radar

A forecaster for the make.fun bounty "Undervisited Radar: Rank the Next Roblox Breakout". It reads one snapshot of game records and writes a ranked shortlist of at most 10 games under 25,000 total visits that it expects to pass 100,000 visits within 30 days, likeliest first.

## Approach

- **Trajectory fit:** each game's 14 daily counts get a log-linear regression; the slope is shrunk by the fit's R² so noisy series do not extrapolate wildly, and the current level blends the fitted end level with the recent geometric mean.
- **Staying power:** favorites share and average session length form a quality score that controls how many days of growth the projection allows before decay sets in.
- **Projection:** 30 days are projected with growth persisting for a quality-scaled number of days, then decaying; the projected total is compared with the visits still needed to reach 100,000.
- **Launches and spikes:** games up to 5 days old in a moderate level band get a growth floor (new launches keep rising), while very hot launches and one-day spikes that have already faded are penalised.
- **Week kind:** the median growth of established games (25,000+ visits) measures platform drift; it shifts every probability and, when the platform drifts down hard with little total breakout probability, the answer is an empty list.
- **List length:** probabilities are ranked, and the shortlist length is the one that maximises the expected score under the estimated number of breakouts, so extra picks are only listed when they earn their place.

The program is deterministic, runs offline in well under the time cap, and answers an empty list on malformed input instead of crashing.

[![make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Reki120/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Reki120/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
