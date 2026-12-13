# Token Launch Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/competitions/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/pumagin/token-radar-01/rank.svg)](https://make.fun/competitions/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/pumagin/token-radar-01/reward.svg)](https://make.fun/competitions/token-radar-01)

Entry for the make.fun **token-radar-01** bounty: a dashboard that finds protocols whose
token does not exist yet, ranks them by an implied value derived from the sealed DefiLlama
snapshot's own figures, and gives a concrete, costed farm plan for each one.

## How it works

`main.ts` (Node 22, standard library only) reads `/input/snapshot.json`, then:

1. **Separates the field.** Protocols that already record a token are set aside as
   "already trading"; wrapped, staked and bridged products of tokens that trade
   (WBTC-style products, liquid staking, canonical bridges, CEX balances, versioned
   redeployments) are set aside too. What remains is every genuine pre-token protocol
   in the snapshot — the whole watchlist plus everything below its $50M floor.
2. **Values each one from the snapshot itself.** The category multiple is the median
   market-cap/TVL ratio of the snapshot's traded peers in that category, shrunk toward
   the global median when a category has few peers. Implied value is
   `TVL × multiple × momentum × tenure × breadth × size`, where momentum reads the
   7-day TVL change (damped), tenure rewards time running with no token recorded,
   breadth rewards chain reach, and size damping shrinks the multiple as TVL grows.
   No protocol name is hardcoded; rename them all and the board is identical.
3. **Writes a farm plan per protocol** — concrete steps shaped by the category's real
   activity (LP and swaps on a DEX, supply-and-borrow on a lender, vault deposits for
   curators and allocators, margin volume on a derivatives venue), each step with its
   cost and the time it takes, capital sized to the protocol's TVL tier.
4. **Writes the outputs**: `board.json` (ranked rows), `data.js`, the static
   `dashboard/` page (sortable, searchable, filterable by category/chain/signal, with a
   detail drawer showing the model arithmetic and the plan), `screenshots/`, and
   `dossier.json` via the vendored make.fun library. The page renders with no network.
   Two runs write identical bytes.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# then open out/dashboard/index.html
```

Implied value is this board's own claim about what a token would be worth if a
protocol's record stayed as it is — not a prediction that one will launch, and not
financial advice.

---

Built for [make.fun](https://make.fun/competitions/token-radar-01) · referral `z9221bm1`
