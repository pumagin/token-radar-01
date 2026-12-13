// The radar model: which protocols in the sealed snapshot still record no token,
// what a token would be worth if their record stayed as it is, and how to farm each one.
//
// Everything derives from the snapshot's own figures. The value multiple for a category is
// the median market-cap-to-TVL ratio of the snapshot's token-bearing protocols in that
// category, shrunk toward the global median when the category has few traded peers; the
// implied value is TVL times that multiple, adjusted for seven-day momentum, for how long
// the protocol has run with no token recorded, for chain breadth, and damped for size so
// a giant's multiple does not run away. No name is hardcoded anywhere: rename every
// protocol and the board is the same.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  score: number;
  multiple: number;
  factors: { momentum: number; tenure: number; breadth: number; size: number };
  peers: number;
  signals: string[];
  plan: FarmStep[];
  plan_cost: string;
  plan_time: string;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  total: number;
  trading: number;
  set_aside: number;
  watchlist_size: number;
  global_multiple: number;
  rows: Row[];
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot holds no protocols/watchlist arrays');
  }
  return raw;
}

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** A protocol still to launch: no token recorded, and not a product of one that trades. */
export function isPreToken(p: Protocol): boolean {
  if (p.gecko_id !== null || p.symbol !== null) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name) || PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Category multiples from the snapshot's traded peers, shrunk toward the global median. */
function multiples(snapshot: Snapshot): { global: number; byCategory: Map<string, { multiple: number; peers: number }> } {
  const ratios: number[] = [];
  const perCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    // Winsorised: one miscategorised peer at 400x TVL must not set a whole category.
    const ratio = clamp(p.mcap_usd / p.tvl_usd, 0.01, 2);
    ratios.push(ratio);
    if (p.category !== null) {
      const list = perCategory.get(p.category) ?? [];
      list.push(ratio);
      perCategory.set(p.category, list);
    }
  }
  const global = ratios.length > 0 ? median(ratios) : 0.2;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, list] of perCategory) {
    // Six phantom peers at the global median keep a thin category honest: a category
    // with one traded peer borrows most of its multiple from the whole field.
    const shrunk = (list.length * median(list) + 6 * global) / (list.length + 6);
    byCategory.set(category, { multiple: clamp(shrunk, 0.03, 1), peers: list.length });
  }
  return { global, byCategory };
}

function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const days = Math.floor((Date.parse(asOf) - Date.parse(listedAt)) / 86_400_000);
  return Number.isFinite(days) ? Math.max(0, days) : null;
}

/**
 * The four adjustments, each stated on the page beside the row it moved:
 * momentum rewards a TVL still climbing this week (damped, so one hot week cannot
 * double a value); tenure rewards a record that has run a long time with no token;
 * breadth rewards reach across chains; size damps the multiple as TVL grows.
 */
function factors(p: Protocol, age: number | null): Row['factors'] {
  const momentum = p.change_7d === null ? 1 : 1 + 0.35 * Math.tanh(p.change_7d / 25);
  const tenure = age === null ? 0.95 : clamp(0.78 + 0.11 * Math.log10(1 + age / 30), 0.78, 1.12);
  const breadth = 1 + 0.025 * Math.min(Math.max(p.chains.length - 1, 0), 10);
  const size = clamp(Math.pow(p.tvl_usd / 1e8, -0.07), 0.72, 1.18);
  return { momentum, tenure, breadth, size };
}

function signals(p: Protocol, age: number | null, watchlist: boolean): string[] {
  const out: string[] = [];
  if (watchlist) out.push('watchlist');
  if (p.change_7d !== null && p.change_7d >= 8) out.push('surging');
  else if (p.change_7d !== null && p.change_7d <= -10) out.push('cooling');
  if (age !== null && age >= 540) out.push('veteran');
  else if (age !== null && age <= 120) out.push('fresh');
  if (p.chains.length >= 6) out.push('multi-chain');
  if (p.tvl_usd >= 2.5e8) out.push('heavyweight');
  return out;
}

/** Suggested farming capital by TVL tier: enough to register, not enough to be the exit. */
function stakeTier(tvl: number): { stake: string; weeks: number } {
  if (tvl >= 5e8) return { stake: '$2,000–$5,000', weeks: 12 };
  if (tvl >= 1e8) return { stake: '$1,000–$2,500', weeks: 10 };
  if (tvl >= 3e7) return { stake: '$500–$1,500', weeks: 8 };
  return { stake: '$250–$750', weeks: 6 };
}

const money = (usd: number): string =>
  usd >= 1e9 ? `$${(usd / 1e9).toFixed(2)}B` : usd >= 1e6 ? `$${(usd / 1e6).toFixed(1)}M` : `$${Math.round(usd / 1e3)}k`;

/**
 * A concrete farm plan per protocol: what to do, what it costs, how long it takes.
 * The shape follows the category's real activity (LP on a DEX, supply-and-borrow on a
 * lender, vault deposits for curators and allocators); the numbers follow the row.
 */
function farmPlan(p: Protocol): FarmStep[] {
  const chain = p.chains[0] ?? 'its home chain';
  const { stake, weeks } = stakeTier(p.tvl_usd);
  const cat = p.category ?? 'DeFi';
  const open: FarmStep = {
    text: `Open a fresh wallet, bridge ${stake} of stablecoins to ${chain} and keep about $30 of gas aside; a clean wallet keeps ${p.name} activity easy to attribute later.`,
    cost: `${stake} + ~$30 gas`,
    time: '30 min, day 1',
  };
  const keep: FarmStep = {
    text: `Stay active for ${weeks} weeks: one real transaction a week beats one large deposit left idle, and points programmes weight duration over size at this TVL (${money(p.tvl_usd)}).`,
    cost: 'gas only, ~$2–$8/week',
    time: `${weeks} weeks`,
  };
  const watch: FarmStep = {
    text: `Track ${p.name} weekly: TVL trend, new chain launches and any points or season announcement; if TVL falls 30% from ${money(p.tvl_usd)} with no programme live, pull half and reassess.`,
    cost: 'free',
    time: '10 min/week',
  };
  const claim: FarmStep = {
    text: `When a token or points season is announced, claim in the first week and re-check eligibility from this same wallet; early claimers usually face the shortest vesting.`,
    cost: 'claim gas, ~$5',
    time: '15 min at launch',
  };
  const core: Record<string, FarmStep[]> = {
    Dexs: [
      { text: `Provide ${stake} of liquidity to ${p.name}'s deepest stable or blue-chip pair on ${chain}; deep pairs earn fees while the position seasons.`, cost: stake, time: '20 min, day 1' },
      { text: `Swap $100–$300 through ${p.name} twice a week across different pairs, so volume and pair diversity both register.`, cost: '~$1–$4 fees/week', time: '5 min, twice weekly' },
    ],
    Lending: [
      { text: `Supply ${stake} of a stablecoin to ${p.name} on ${chain}, then borrow 30–40% of it back; both sides of the book usually count.`, cost: stake, time: '20 min, day 1' },
      { text: `Keep utilisation healthy: repay and re-borrow once a fortnight, and never let the health factor drop under 1.6.`, cost: 'gas ~$3/fortnight', time: '10 min/fortnight' },
    ],
    Derivatives: [
      { text: `Deposit ${stake} as margin on ${p.name} (${chain}) and trade small, hedged positions; volume, not PnL, is what a launch snapshot rewards.`, cost: `${stake} margin`, time: '30 min, day 1' },
      { text: `Run $500–$2,000 of notional volume a week with tight stops, and close flat overnight to avoid funding bleed.`, cost: '~$5–$15 fees/week', time: '20 min/week' },
    ],
    CDP: [
      { text: `Lock ${stake} of collateral in ${p.name} on ${chain} and mint its stablecoin at a conservative 200% ratio, then park the minted coins in its own savings or pool.`, cost: stake, time: '25 min, day 1' },
      { text: `Hold the position through at least one rate change and top collateral up if the ratio nears 160%.`, cost: 'gas only', time: '5 min/week check' },
    ],
    RWA: [
      { text: `Complete ${p.name}'s onboarding (KYC where required) and subscribe ${stake} to its shortest-duration product on ${chain}; RWA points, if any, follow settled balances.`, cost: `${stake} + KYC time`, time: '1–3 days onboarding' },
      { text: `Reinvest distributions instead of withdrawing, and keep the balance steady across month-ends when snapshots are likeliest.`, cost: 'free', time: '5 min/month' },
    ],
    Chain: [
      { text: `Bridge ${stake} onto ${p.name} and use its three busiest native apps weekly; chain-level activity is the usual airdrop unit.`, cost: `${stake} + bridge fees`, time: '45 min, day 1' },
      { text: `Hold a small balance of the chain's gas asset and transact in at least two different weeks per month.`, cost: '~$10 gas float', time: '10 min/week' },
    ],
  };
  const vaultLike = new Set([
    'Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator',
    'Basis Trading', 'Restaking', 'Staking Pool', 'Liquidity Manager', 'CeDeFi',
    'Governance Incentives', 'Farm', 'Leveraged Farming', 'Insurance',
  ]);
  const middle: FarmStep[] = core[cat] ?? (vaultLike.has(cat)
    ? [
        { text: `Deposit ${stake} into ${p.name}'s flagship vault on ${chain}; curator and allocator programmes almost always weight deposit size times duration.`, cost: stake, time: '15 min, day 1' },
        { text: `Split a second, smaller deposit into a different ${p.name} strategy or chain (${p.chains.slice(0, 3).join(', ')}) so breadth counts if the snapshot is per-vault.`, cost: '$100–$300 extra', time: '10 min, week 2' },
      ]
    : [
        { text: `Put ${stake} to work in ${p.name}'s main product on ${chain} — the deposit, stake or position its own docs lead with.`, cost: stake, time: '20 min, day 1' },
        { text: `Use a second ${p.name} feature monthly (a different pool, market or chain) so the wallet reads as a user, not a snapshot tourist.`, cost: 'gas ~$5/month', time: '15 min/month' },
      ]);
  return [open, ...middle, keep, watch, claim];
}

export function buildRadar(snapshot: Snapshot): Radar {
  const watchlist = new Set(snapshot.watchlist);
  const { global, byCategory } = multiples(snapshot);
  const candidates = snapshot.protocols.filter(isPreToken);
  const trading = snapshot.protocols.filter((p) => p.gecko_id !== null || p.symbol !== null).length;

  const scored = candidates.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const cat = p.category !== null ? byCategory.get(p.category) : undefined;
    const multiple = cat?.multiple ?? clamp(global, 0.03, 1);
    const f = factors(p, age);
    const implied = Math.max(1, Math.round(p.tvl_usd * multiple * f.momentum * f.tenure * f.breadth * f.size));
    return { p, age, multiple, peers: cat?.peers ?? 0, f, implied };
  });
  // Rank 1 is the most valuable; slug breaks ties so two runs write identical bytes.
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  const top = scored[0]?.implied ?? 1;
  const rows: Row[] = scored.map((s, i) => {
    const plan = farmPlan(s.p);
    const { stake, weeks } = stakeTier(s.p.tvl_usd);
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      implied_value_usd: s.implied,
      farm_steps: plan.map((step) => `${step.text} (Cost: ${step.cost}. Time: ${step.time}.)`),
      category: s.p.category ?? 'Uncategorised',
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      watchlist: watchlist.has(s.p.slug),
      score: Math.round(100 * Math.pow(s.implied / top, 0.35)),
      multiple: s.multiple,
      factors: s.f,
      peers: s.peers,
      signals: signals(s.p, s.age, watchlist.has(s.p.slug)),
      plan,
      plan_cost: stake,
      plan_time: `${weeks} weeks`,
    };
  });

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    total: snapshot.protocols.length,
    trading,
    set_aside: snapshot.protocols.length - trading - candidates.length,
    watchlist_size: snapshot.watchlist.length,
    global_multiple: global,
    rows,
  };
}

/** The gate's board rules, checked here so a bad board fails before it is written. */
export function boardIssue(radar: Radar, snapshot: Snapshot): string | null {
  const rows = radar.rows;
  if (rows.length < 100 || rows.length > 4000) return `${rows.length} rows, outside 100–4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const [i, row] of rows.entries()) {
    if (!slugs.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank ${row.rank}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `${row.slug}: implied value`;
    if (i > 0 && row.implied_value_usd > rows[i - 1]!.implied_value_usd) return `${row.slug}: value rises with rank`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug}: farm steps count`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `${row.slug}: farm step of ${len} characters`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data, as a script the static page loads beside itself. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
