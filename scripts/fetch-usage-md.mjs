#!/usr/bin/env node
/**
 * Builds src/data/usage-md.json (Reg M-D usage) from Pokémon Champions Battle Data (https://championsbattledata.com/),
 * in the same shape as src/data/usage-mc.json, so Top builds, "Load top set", Common teammates, the Builder's
 * most-used ordering and the Speed panel read it unchanged.
 *
 *   npm run usage:md                 # the current season (Reg M-D), Doubles, top 150
 *   npm run usage:md -- --limit 60   # fewer Pokémon
 *
 * One dated snapshot that we refresh by hand, never a mirror: their API rules (championsbattledata.com/api-rules/)
 * allow caching with attribution ("Battle data provided by Pokémon Champions Battle Data" + a link, shown by the UI
 * wherever this data appears) and forbid mirrors, archives and bulk redistribution. Only what the planner reads is
 * written; the raw responses are not kept. Requests go one at a time with a pause between them.
 *
 * What the API gives and what this script infers (also written into the file's `notes`):
 * - `/api/rankings` is the Doubles ranking with NO usage percentage, so `usage` is a rank-derived score
 *   (`basis: "rank"`), not a percent of teams; the UI shows `#rank` instead of a percentage.
 * - Natures and Stat Point spreads are separate tables, so `spreads` pairs them assuming they are independent
 *   (share = nature % × spread %).
 * - Teammates come ranked with no percentage; their share is written as 0.
 * - Megas are not separate entries there: a Mega Stone held on at least MEGA_SPLIT_MIN % of a Pokémon's games becomes
 *   its own entry (as Smogon's data has them), with the Mega's ability.
 *
 * IDs and names are matched through src/data/champions-md.json (run `npm run champions-data` first if missing).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://championsbattledata.com/api';
const SITE = 'https://championsbattledata.com/';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'src/data/usage-md.json');
const DEX = path.join(root, 'src/data/champions-md.json');

/** How many ranked Pokémon to fetch (usage-mc.json keeps 150 too). */
const MAX_MONS = 150;
/** A Mega Stone on at least this % of a Pokémon's games makes a Mega entry; the base form needs as much to stay. */
const MEGA_SPLIT_MIN = 5;
/** Pause between requests, in ms. */
const PAUSE = 300;
/** How many rows of each table to keep (as usage-reduce.mjs does for Smogon's data). */
const KEEP = { abilities: 4, items: 8, moves: 14, spreads: 6, mates: 10 };

const args = process.argv.slice(2);
const limitArg = args.indexOf('--limit');
const limit = limitArg >= 0 ? Number(args[limitArg + 1]) || MAX_MONS : MAX_MONS;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'vgc-planner usage snapshot (build-time, cached)' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

// ---- Names through the M-D Dex --------------------------------------------------------------------------------
const dex = JSON.parse(fs.readFileSync(DEX, 'utf8'));
const toID = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const moveNames = Object.fromEntries(Object.entries(dex.moves).map(([id, m]) => [id, m.name]));
const itemNames = Object.fromEntries(dex.items.map((i) => [toID(i.name), i.name]));
const abilityNames = Object.fromEntries(Object.keys(dex.abilities).map((a) => [toID(a), a]));
const natureNames = Object.fromEntries(dex.natures.map((n) => [toID(n.name), n.name]));
const speciesById = new Map(dex.species.map((s) => [s.id, s]));
const round1 = (n) => Math.round(n * 10) / 10;

/** Rows of one category as [name, percent], names made canonical, unknown names dropped. */
const table = (rows, category, names) => rows
  .filter((r) => r.category === category && r.name)
  .map((r) => [names[toID(r.name)], Number(r.percentage_value) || 0])
  .filter(([n, p]) => n && p >= 0.5);

/** Nature × Stat Point spread, assumed independent (the API gives them separately). */
function spreads(rows) {
  const natures = table(rows, 'stat_alignment', natureNames);
  const sps = rows.filter((r) => r.category === 'stat_points').map((r) => [
    [r.hp_points, r.attack_points, r.defense_points, r.sp_atk_points, r.sp_def_points, r.speed_points].map((n) => Number(n) || 0).join('/'),
    Number(r.percentage_value) || 0,
  ]);
  const out = [];
  for (const [nature, np] of natures) for (const [sp, sp_] of sps) out.push([nature, sp, round1((np * sp_) / 100)]);
  return out.sort((a, b) => b[2] - a[2]).filter(([, , p]) => p >= 0.5).slice(0, KEEP.spreads);
}

// ---- Fetch -----------------------------------------------------------------------------------------------------
const ranking = await get(`${API}/rankings`);
const ranked = ranking.rankings ?? [];
const total = ranking.total ?? ranked.length;
console.log(`Rankings: ${ranked.length} ${ranking.format} Pokémon, season ${ranking.season}, data version ${ranking.dataVersion}`);

const mons = [];
const skipped = [];
for (const entry of ranked.slice(0, limit)) {
  const species = speciesById.get(toID(entry.showdownId));
  if (!species) { skipped.push(`${entry.name} (not in Reg M-D's Dex)`); continue; }
  await sleep(PAUSE);
  let data;
  try {
    data = await get(`${API}/battle/doubles/${encodeURIComponent(entry.showdownId)}`);
  } catch (e) {
    skipped.push(`${entry.name} (${e.message})`);
    continue;
  }
  const rows = data.rows ?? [];
  process.stdout.write(`#${entry.position} ${species.name} `);
  const items = table(rows, 'held_item', itemNames);
  const shared = {
    rank: entry.position,
    moves: table(rows, 'move', moveNames).slice(0, KEEP.moves),
    spreads: spreads(rows),
    mates: rows.filter((r) => r.category === 'teammate' && r.name).slice(0, KEEP.mates).map((r) => [r.name, 0]),
  };
  // Each Mega Stone this species holds often enough becomes its own entry; the base form keeps the other items.
  const forms = [];
  let stoneShare = 0;
  for (const mega of species.megas ?? []) {
    const share = items.find(([n]) => toID(n) === toID(mega.item))?.[1] ?? 0;
    stoneShare += share;
    if (share >= MEGA_SPLIT_MIN) {
      forms.push({ name: mega.name, species: species.name, mega: mega.item, share, abilities: [[mega.ability, 100]], items: [[mega.item, 100]] });
    }
  }
  const baseShare = 100 - stoneShare;
  if (baseShare >= MEGA_SPLIT_MIN || !forms.length) {
    const megaItems = new Set((species.megas ?? []).map((m) => toID(m.item)));
    forms.push({
      name: species.name, species: species.name, share: baseShare,
      abilities: table(rows, 'ability', abilityNames).slice(0, KEEP.abilities),
      items: items.filter(([n]) => !megaItems.has(toID(n))).slice(0, KEEP.items),
    });
  }
  // Rank-derived score: the species' (total + 1 - rank) split over its forms by share. Sums back to the species.
  const shares = forms.reduce((a, f) => a + f.share, 0) || 1;
  for (const f of forms.sort((a, b) => b.share - a.share)) {
    const { share, ...rest } = f;
    mons.push({ ...rest, usage: Math.round(((total + 1 - entry.position) * share / shares) * 100) / 100, ...shared });
  }
}
console.log();

const fetched = new Date().toISOString().slice(0, 10);
const out = {
  format: dex.format,
  month: fetched,
  cutoff: 0,
  battles: 0,
  basis: 'rank',
  source: {
    name: 'Pokémon Champions Battle Data',
    url: SITE,
    fetched,
    season: ranking.season,
    format: ranking.format,
    dataVersion: ranking.dataVersion,
  },
  notes: [
    'usage is a rank-derived score (total + 1 - rank, split over Mega forms by Mega Stone share), not a percent of teams',
    'spreads pair natures with Stat Point spreads assuming independence (the API lists them separately)',
    'teammates are ranked by the source with no percentage; their share is 0',
    `a Mega Stone held in at least ${MEGA_SPLIT_MIN}% of games makes its own entry`,
  ],
  mons,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`Wrote ${path.relative(root, OUT)}: ${mons.length} entries from ${Math.min(limit, ranked.length)} ranked Pokémon (${ranking.season} ${ranking.format}, ${fetched})` +
  (skipped.length ? `; skipped: ${skipped.join(', ')}` : ''));
