# Terra Classic Monitor · LUNC on columbus-5

Visual, read-only dashboard for LUNC on Terra Classic. Built to be embedded in the Classic tab of the LUNA/LUNC split site.

Live: https://sidtheslothx42.github.io/terra-classic-dashboard/

## Tabs
- **Overview**: price, market cap, volume, supply, bonded and staked ratio, staking (no mint), community pool, USTC, burn tax, price chart, 30-day burns, tax split, supply breakdown, bonded set, governance, oracle vs market.
- **Price**: zoomable LUNC price and volume chart (scroll/pinch to zoom, drag to pan, double-click to reset), 7d/30d ranges, USTC.
- **Tax**: burn tax rate, split of each 1,000 LUNC of tax (burn / community pool / oracle pool), tax parameters, daily tax burns.
- **Burns**: burn module balance, LUNC and USTC burned since the tx index start (23 Sep 2026 UTC), daily/monthly/cumulative trends, supply reduction.
- **Supply**: total, bonded, unbonding, community pool, oracle pool, liquid; donut; community pool stables; trends.
- **Validators**: active set, voting-power distribution, Nakamoto coefficient, commission distribution, sortable table.
- **Chain**: oracle rates and pool, chain parameters, DeFi TVL, IBC channels, governance summary with a link to the LUNC governance tracker.

## Data
- columbus-5 LCD: terra-classic-lcd.publicnode.com, fallback lcd.terra-classic.hexxagon.io (also the archive used for supply history back to 21 Dec 2026 UTC).
- Burn history: public RPC tx index (terra-classic-rpc.publicnode.com), transfers to the burn module.
- Prices: CoinGecko (terra-luna, terrausd), CoinPaprika fallback. Labelled by source.
- DeFi TVL: DefiLlama.

`scripts/build-classic.mjs` runs hourly in GitHub Actions and writes `data/classic.json`, `data/history.json`, `data/prices.json` and updates `data/burns-daily.json`.
`scripts/burn-backfill.mjs` rebuilds the daily burn history from the tx index.

## Embed
Embed mode turns on automatically when framed, or with `?embed=1` (`?embed=0` forces it off).

All times are UTC. No wallet connection.
