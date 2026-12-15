/**
 * The Speed panel's math: the team's real Level 50 Speed next to the format's most used Pokémon on their most common
 * sets, with what changes turn order on each side (Tailwind, Speed stages −6…+6, paralysis), Trick Room, weather and
 * the Speed abilities and items the meta actually runs (Choice Scarf, Unburden, Chlorophyll, Swift Swim, Sand Rush,
 * Slush Rush). Pure data in, rows out; no DOM.
 *
 * The modifiers and their order follow the simulator's own turn-order Speed (`effSpeed` in simulation/state.ts), and
 * the weather abilities come from its table (`SPEED_WEATHER`), so the panel and the turn results agree.
 */
import type { Dex, UsageMon } from './dex.ts';
import { spFromSlashes, toID } from './dex.ts';
import { SPEED_WEATHER } from './simulation/tables.ts';
import { calcStats, emptyStatTable, natureStats, natureWith, statPoints } from './stats.ts';
import type { PokemonSet, StatTable } from './types.ts';

export type Weather = 'Sun' | 'Rain' | 'Sand' | 'Snow';
export const WEATHERS: readonly Weather[] = ['Sun', 'Rain', 'Sand', 'Snow'];

export const STAGE_MIN = -6;
export const STAGE_MAX = 6;

/** A meta Pokémon gets an extra "Choice Scarf" row when at least this % of its games hold one. */
export const SCARF_ROW_MIN = 10;
/**
 * A meta Pokémon gets an extra row for a Speed ability (Unburden, Swift Swim…) run in at least this % of its games.
 * Lower than the Scarf's on purpose: Swift Swim Basculegion is 7.5% of Basculegion (M-D, 2026-12-15) and is exactly
 * the case a Rain team needs to see.
 */
export const SPEED_ABILITY_ROW_MIN = 5;

/** One side's effects. */
export interface SideField {
  tailwind: boolean;
  /** Speed stage, −6…+6. */
  stage: number;
  paralyzed: boolean;
}

/** Everything the panel's controls set. */
export interface SpeedField {
  mine: SideField;
  theirs: SideField;
  trickRoom: boolean;
  weather: Weather | null;
}

export const NO_SIDE: SideField = { tailwind: false, stage: 0, paralyzed: false };
export const NO_FIELD: SpeedField = { mine: NO_SIDE, theirs: NO_SIDE, trickRoom: false, weather: null };

/** What one row assumes about its own Pokémon. */
export interface SpeedMods {
  /** Holds a Choice Scarf (×1.5). */
  scarf?: boolean;
  /** Has Unburden and has lost its item (×2). */
  unburden?: boolean;
  /** Its ability, for the weather abilities (×2 in their weather). */
  ability?: string;
}

/** The weather a Speed-doubling ability needs, or null (Surge Surfer's terrain is not one of the panel's controls). */
export const abilityWeather = (ability: string | null | undefined): Weather | null => SPEED_WEATHER[toID(ability)]?.weather ?? null;

const isSpeedAbility = (ability: string): boolean => toID(ability) === 'unburden' || abilityWeather(ability) !== null;

/** Stat stage multiplier, rounded down like the games: +1 is ×3/2 … +6 is ×8/2, −1 is ×2/3 … −6 is ×2/8. */
export function applyStage(speed: number, stage: number): number {
  const s = Math.max(STAGE_MIN, Math.min(STAGE_MAX, Math.trunc(stage)));
  return s >= 0 ? Math.floor((speed * (2 + s)) / 2) : Math.floor((speed * 2) / (2 - s));
}

/**
 * Speed as the turn order sees it, in the simulator's order: stage, Choice Scarf (×1.5), Unburden (×2), weather
 * ability (×2), paralysis (×1/2), Tailwind (×2), each rounded down.
 */
export function finalSpeed(speed: number, side: SideField, weather: Weather | null, mods: SpeedMods = {}): number {
  let s = applyStage(speed, side.stage);
  if (mods.scarf) s = Math.floor(s * 1.5);
  if (mods.unburden) s *= 2;
  if (weather && abilityWeather(mods.ability) === weather) s *= 2;
  if (side.paralyzed) s = Math.floor(s / 2);
  if (side.tailwind) s *= 2;
  return s;
}

export interface SpeedEntry {
  /** Unique within one list. */
  key: string;
  /** Species or form shown, e.g. "Garchomp-Mega-Z". */
  name: string;
  /** A member of the team being edited. */
  mine: boolean;
  /** Level 50 Speed with no effects. */
  speed: number;
  /** Nature ('' when neutral or unknown). */
  nature: string;
  /** Speed Stat Points. */
  speSp: number;
  ability: string;
  item: string;
  /** The usage figure: percent of teams, or a rank-derived score for rank-based data (show `rank` then). */
  usage: number | null;
  /** Usage rank (meta rows only, rank-based data). */
  rank: number | null;
  /** Why this extra row exists: "Choice Scarf", "Unburden", "Swift Swim"…; null on a Pokémon's normal row. */
  tag: string | null;
  /** Holds a Choice Scarf in this row. */
  scarf: boolean;
  /** This row assumes Unburden is active (its item is gone). */
  unburden: boolean;
  /** Shown only in this weather (an extra row for a weather ability that would otherwise equal the normal row). */
  onlyIn: Weather | null;
}

export interface SpeedRow extends SpeedEntry {
  /** Speed after the field. */
  effective: number;
  /** Same effective Speed as the row above or below it. */
  tie: boolean;
}

/** An entry's Speed after the field: its own side's effects, the weather, and what the row assumes. */
export const entrySpeed = (e: SpeedEntry, f: SpeedField): number =>
  finalSpeed(e.speed, e.mine ? f.mine : f.theirs, f.weather, { scarf: e.scarf, unburden: e.unburden, ability: e.ability });

/**
 * One list in turn order: fastest first, or slowest first under Trick Room. Rows for another weather are left out.
 * Equal Speeds are marked as ties; within a tie, team members come first, then the given order.
 */
export function speedTiers(entries: readonly SpeedEntry[], f: SpeedField): SpeedRow[] {
  const rows = entries.filter((e) => !e.onlyIn || e.onlyIn === f.weather).map((e) => ({ ...e, effective: entrySpeed(e, f), tie: false }));
  const dir = f.trickRoom ? 1 : -1;
  rows.sort((a, b) => dir * (a.effective - b.effective) || Number(b.mine) - Number(a.mine));
  for (let i = 0; i < rows.length; i++) {
    rows[i]!.tie = rows[i - 1]?.effective === rows[i]!.effective || rows[i + 1]?.effective === rows[i]!.effective;
  }
  return rows;
}

export interface Matchup { outspeeds: number; ties: number; slower: number }

/** How one team row fares against every listed meta row, in the current turn order (Trick Room aware). */
export function matchup(rows: readonly SpeedRow[], key: string, trickRoom: boolean): Matchup {
  const me = rows.find((r) => r.key === key);
  const out: Matchup = { outspeeds: 0, ties: 0, slower: 0 };
  if (!me) return out;
  for (const r of rows) {
    if (r.mine) continue;
    const diff = trickRoom ? r.effective - me.effective : me.effective - r.effective;
    if (diff > 0) out.outspeeds++;
    else if (diff === 0) out.ties++;
    else out.slower++;
  }
  return out;
}

const speOf = (base: StatTable, sp: StatTable, nature: string): number => calcStats(base, sp, nature).spe;

/** calcStats wants the nature's canonical capitalisation ("jolly" -> "Jolly"). */
const cap = (n: string): string => (n ? n[0]!.toUpperCase() + n.slice(1).toLowerCase() : '');

const entry = (e: Partial<SpeedEntry> & Pick<SpeedEntry, 'key' | 'name' | 'mine' | 'speed'>): SpeedEntry => ({
  nature: '', speSp: 0, ability: '', item: '', usage: null, rank: null, tag: null, scarf: false, unburden: false, onlyIn: null, ...e,
});

/**
 * Every team member at its paste's Speed with its own ability and item, plus its Mega form's Speed (with the Mega's
 * ability) when it holds its Mega Stone, plus an "Unburden" row (item gone, ×2) for an Unburden holder.
 */
export function teamEntries(team: readonly PokemonSet[], dex: Dex): SpeedEntry[] {
  const out: SpeedEntry[] = [];
  team.forEach((set, i) => {
    const species = dex.species(set.species);
    if (!species) return;
    const sp = statPoints(set)?.sp ?? emptyStatTable();
    const nature = natureStats(cap(set.nature.trim())) ? cap(set.nature.trim()) : '';
    const name = set.nickname && set.nickname !== set.species ? `${species.name} (${set.nickname})` : species.name;
    const item = set.item.trim();
    const base = { mine: true, nature, speSp: sp.spe, item };
    const speed = speOf(species.baseStats, sp, nature);
    out.push(entry({ ...base, key: `team-${i}`, name, speed, ability: set.ability, scarf: toID(item) === 'choicescarf' }));
    const mega = item ? dex.megaFor(species, item) : null;
    if (mega) out.push(entry({ ...base, key: `team-${i}-mega`, name: mega.name, speed: speOf(mega.baseStats, sp, nature), ability: mega.ability }));
    else if (item && toID(set.ability) === 'unburden') {
      out.push(entry({ ...base, key: `team-${i}-unburden`, name, speed, ability: set.ability, tag: 'Unburden', unburden: true }));
    }
  });
  return out;
}

/** Base stats for a usage entry: the Mega forme's when the entry is a Mega. */
function baseFor(mon: UsageMon, dex: Dex): StatTable | null {
  const species = dex.species(mon.species);
  if (!species) return null;
  if (!mon.mega) return species.baseStats;
  return dex.megaFor(species, mon.mega)?.baseStats ?? null;
}

/**
 * The `limit` most used entries (Megas are their own entries) on their most common set: top spread, top ability (a
 * Mega's own), top item other than a Choice Scarf. Then the extra rows the meta runs: "Choice Scarf" when at least
 * SCARF_ROW_MIN % hold one, and one per Speed ability run by at least SPEED_ABILITY_ROW_MIN % — "Unburden" (item gone)
 * always shown, a weather ability's row only in its weather (out of it, it would equal the normal row). A weather
 * ability that is the top ability needs no extra row: the normal row doubles in its weather.
 */
export function metaSpeedEntries(dex: Dex, limit = 30): SpeedEntry[] {
  const out: SpeedEntry[] = [];
  for (const mon of (dex.usage?.mons ?? []).slice(0, limit)) {
    const base = baseFor(mon, dex);
    if (!base) continue;
    const top = mon.spreads[0];
    const sp = top ? spFromSlashes(top[1]) : emptyStatTable();
    const nature = top && natureStats(cap(top[0])) ? cap(top[0]) : '';
    const species = dex.species(mon.species);
    const megaAbility = mon.mega && species ? dex.megaFor(species, mon.mega)?.ability : undefined;
    const ability = megaAbility ?? mon.abilities[0]?.[0] ?? '';
    const scarfShare = mon.items.find(([n]) => toID(n) === 'choicescarf')?.[1] ?? 0;
    const item = mon.mega ?? mon.items.find(([n]) => toID(n) !== 'choicescarf')?.[0] ?? '';
    const common = {
      name: mon.name, mine: false, speed: speOf(base, sp, nature), nature, speSp: sp.spe, ability, item,
      usage: mon.usage, rank: mon.rank ?? null,
    };
    const key = `meta-${mon.name}`;
    out.push(entry({ ...common, key }));
    if (mon.mega) continue; // A Mega holds its stone: no Scarf, and its ability is fixed.
    if (scarfShare >= SCARF_ROW_MIN) out.push(entry({ ...common, key: `${key}-scarf`, item: 'Choice Scarf', tag: 'Choice Scarf', scarf: true }));
    mon.abilities.forEach(([a, share], i) => {
      if (share < SPEED_ABILITY_ROW_MIN || !isSpeedAbility(a)) return;
      if (toID(a) === 'unburden') out.push(entry({ ...common, key: `${key}-unburden`, ability: a, tag: 'Unburden', unburden: true }));
      else if (i > 0) out.push(entry({ ...common, key: `${key}-${toID(a)}`, ability: a, tag: a, onlyIn: abilityWeather(a) }));
    });
  }
  return out;
}

/*
 * The benchmark view: each of the format's most used Pokémon at three benchmarks (0 Spe neutral, 32 Spe neutral,
 * 32 Spe +Spe nature) with its usage, and the team mixed in at its real Speed. The opponents' side effects apply to
 * every listed opponent (no abilities or items: benchmarks are spreads only).
 */

/** One of the format's most used Pokémon at the three benchmark spreads. */
export interface MetaEntry {
  key: string;
  name: string;
  /** Percent of teams (a rank-derived score for rank-based data). */
  usage: number;
  rank: number | null;
  /** 0 Spe, neutral nature. */
  min: number;
  /** 32 Spe, neutral nature. */
  max: number;
  /** 32 Spe, +Spe nature. */
  maxPlus: number;
}

export interface MetaRow {
  key: string;
  name: string;
  mine: boolean;
  /** Null for team members. */
  usage: number | null;
  rank: number | null;
  /** After the field. A team member has one Speed, so all three are equal. */
  min: number;
  max: number;
  maxPlus: number;
  /** What a team member's number assumes; empty for opponents. */
  spread: string;
}

/** The `limit` most used entries (Megas are their own entries) at Min, Max and Max Nature+. */
export function metaEntries(dex: Dex, limit = 60): MetaEntry[] {
  const out: MetaEntry[] = [];
  const plus = natureWith('spe', 'atk')!;
  for (const mon of (dex.usage?.mons ?? []).slice(0, limit)) {
    const base = baseFor(mon, dex);
    if (!base) continue;
    const at = (spe: number, nature: string): number => speOf(base, { ...emptyStatTable(), spe }, nature);
    out.push({ key: `meta-${mon.name}`, name: mon.name, usage: mon.usage, rank: mon.rank ?? null, min: at(0, ''), max: at(32, ''), maxPlus: at(32, plus) });
  }
  return out;
}

/** "Jolly · 32 Spe", "Neutral · 0 Spe". */
export const spreadLabel = (nature: string, sp: number): string => `${nature || 'Neutral'} · ${sp} Spe`;

/**
 * The benchmark list in turn order: opponents placed by Max Nature+ (their fastest), or by Min under Trick Room
 * (slowest first); team rows at their Speed after the field. On an equal placing team members come first.
 */
export function metaSpeedList(team: readonly SpeedEntry[], meta: readonly MetaEntry[], f: SpeedField): MetaRow[] {
  const rows: { row: MetaRow; order: number }[] = [];
  for (const e of team) {
    if (e.onlyIn && e.onlyIn !== f.weather) continue;
    const s = entrySpeed(e, f);
    rows.push({ row: { key: e.key, name: e.name, mine: true, usage: null, rank: null, min: s, max: s, maxPlus: s, spread: spreadLabel(e.nature, e.speSp) }, order: s });
  }
  for (const m of meta) {
    const fs = (n: number): number => finalSpeed(n, f.theirs, null);
    const row: MetaRow = { key: m.key, name: m.name, mine: false, usage: m.usage, rank: m.rank, min: fs(m.min), max: fs(m.max), maxPlus: fs(m.maxPlus), spread: '' };
    rows.push({ row, order: f.trickRoom ? row.min : row.maxPlus });
  }
  const dir = f.trickRoom ? 1 : -1;
  rows.sort((a, b) => dir * (a.order - b.order) || Number(b.row.mine) - Number(a.row.mine));
  return rows.map((r) => r.row);
}

/** Opponents whose name contains the query (case and punctuation ignored); team members always stay. */
export function filterMeta<T extends { mine: boolean; name: string }>(rows: readonly T[], query: string): T[] {
  const q = toID(query);
  return q ? rows.filter((r) => r.mine || toID(r.name).includes(q)) : [...rows];
}

export interface MetaMatchup { min: number; max: number; maxPlus: number; of: number }

/** How many listed opponents a team member strictly beats at each benchmark (moves before, under Trick Room). */
export function metaMatchup(rows: readonly MetaRow[], key: string, trickRoom: boolean): MetaMatchup {
  const me = rows.find((r) => r.key === key && r.mine);
  const out: MetaMatchup = { min: 0, max: 0, maxPlus: 0, of: 0 };
  if (!me) return out;
  const beats = (s: number): boolean => (trickRoom ? me.min < s : me.min > s);
  for (const r of rows) {
    if (r.mine) continue;
    out.of++;
    if (beats(r.min)) out.min++;
    if (beats(r.max)) out.max++;
    if (beats(r.maxPlus)) out.maxPlus++;
  }
  return out;
}
