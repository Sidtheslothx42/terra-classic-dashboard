# Terra Classic Monitor · LUNC on columbus-5

Visual, read-only dashboard for LUNC on Terra Classic. Built to be embedded in the Classic tab of the LUNA/LUNC split site.

Live: https://sidtheslothx42.github.io/terra-classic-dashboard/

## Tabs
- **Overview**: price, market cap, volume, supply, bonded and staked ratio, staking (no mint), community pool, USTC, burn tax, price chart, 30-day burns, tax split, supply breakdown, bonded set, governance, oracle vs market, burn projection summary, latest big moves.
- **Price**: zoomable LUNC price and volume chart (scroll/pinch to zoom, drag to pan, double-click to reset), 7d/30d ranges, USTC.
- **Tax**: burn tax rate, split of each 1,000 LUNC of tax (burn / community pool / oracle pool), tax parameters, daily tax burns.
- **Burns**: burn module balance, LUNC and USTC burned since the tx index start (23 Sep 2026 UTC), daily/monthly/cumulative trends, supply reduction, burn projections (1y/5y supply at the 7d, 30d and 90d pace, milestone countdowns, projection chart with pace band; estimates), burn leaderboard (7d / 30d / all tracked, tax burns vs direct sends) and largest direct burns.
- **Supply**: total, bonded, unbonding, community pool, oracle pool, liquid; donut; community pool stables; trends; unbonding wave for the next 21 days.
- **Validators**: active set, voting-power distribution, Nakamoto coefficient, commission distribution, sortable table.
- **Staking flows**: redelegations, undelegations, unbonding wave, redelegation flow chart, net gain/loss per validator (24h / 7d), recent redelegations.
- **Treasury**: community pool holdings in every denom (IBC denoms resolved to symbols), USD value, treemap, holdings table, USD trend, recent community pool spends.
- **DeFi**: DefiLlama chain TVL and history, DEX volume, protocols with shares, USTC market and on-chain supply.
- **Activity**: daily transactions, IBC in/out by counterparty (24h / 7d / 30d), daily IBC flow, top tokens by Terraswap liquidity.
- **Chain**: oracle rates and pool, chain parameters, DeFi TVL, IBC channels, governance summary with a link to the LUNC governance tracker, oracle rates vs market.
- **Big moves**: feed of burn spikes, large direct burns, price moves of 10% or more, large unbonds and redelegations, validator changes and tax parameter changes, with opt-in browser notifications.

**Share snapshot** opens a 1200x675 PNG card (price, burns, supply, tax, unbonding, projection) with download, copy and an X post link. Nothing is posted automatically.

## Data
- columbus-5 LCD: terra-classic-lcd.publicnode.com, fallback lcd.terra-classic.hexxagon.io (also the archive used for supply history).
- Burn, staking and IBC history: public RPC tx index (terra-classic-rpc.publicnode.com), from 23 Sep 2026 UTC.
- Prices: CoinGecko (terra-luna, terrausd), CoinPaprika fallback; coins.llama.fi for other tokens; FX from open.er-api.com. Labelled by source.
- DeFi TVL, DEX volume and protocols: DefiLlama.

Scripts (GitHub Actions, hourly via `.github/workflows/snapshot.yml`):
- `scripts/build-classic.mjs`: `data/classic.json`, `data/history.json`, `data/prices.json`, `data/burns-daily.json`.
- `scripts/build-activity.mjs`: incremental scan for `data/burn-events.json`, `data/burners.json`, `data/staking-events.json`, `data/staking-flows.json`, `data/block-times.json`, `data/validator-names.json`.
- `scripts/build-ecosystem.mjs`: `data/ecosystem.json` (treasury, DefiLlama, oracle, IBC, liquidity), `data/treasury-history.json`, `data/activity-daily.json`, `data/ibc-events.json`, `data/ibc-channels.json`, `data/denom-cache.json`.
- `scripts/burn-backfill.mjs`: rebuilds the daily burn history from the tx index.
- `scripts/render-card.mjs`: renders `data/card-latest.png` and `data/cards/card-YYYY-MM-DD.png` (daily via `.github/workflows/card.yml`).
- `scripts/stamp-version.mjs`: cache-busting hashes for CSS and JS.

## Embed
Embed mode turns on automatically when framed, or with `?embed=1` (`?embed=0` forces it off).

All times are UTC. No wallet connection.
