/**
 * Meta calc: one attacker's move against every Pokémon of the format's meta at once (or, the other way round, every
 * meta Pokémon's best move into one defender), each row with its damage range and a KO ruler ("OHKO 31%",
 * "2HKO"). Pure domain code: every number comes from the same {@link CalcEngine} the turn simulation and the Stat
 * Point optimizer use, with the optimizer's field options and Pokémon builder, so there is one calc path.
 *
 * The meta is the format's most used Pokémon from the usage stats in the regulation's {@link Dex}, each as its most
 * common build ({@link setFromUsage}: top item or Mega Stone, ability, four moves, the most common spread). For Reg M-D
 * those are Reg M-C's stats standing in (KNOWN_ISSUES KI-7).
 */
import type { Dex } from './dex.ts';
import { setFromUsage } from './dex.ts';
import { toID } from './strings.ts';
import type { CalcEngine, MoveInfo } from './simulation/engine.ts';
import type { MonState } from './simulation/state.ts';
import { ENTRY_TERRAIN, ENTRY_WEATHER, MOLD_BREAKERS } from './simulation/tables.ts';
import type { OptimizerField } from './sp-optimizer.ts';
import { attackStat, defenceStat, fieldOptions, koChanceN, monFor } from './sp-optimizer.ts';
import type { BoostKey, PokemonSet } from './types.ts';

/** The ruler counts up to this many hits; anything slower is "5HKO+". */
export const MAX_RULER_HITS = 4;
/** Top-N choices for the meta; the first is the default. */
export const META_SIZES = [30, 60, 100] as const;

export interface MetaSet {
  /** Unique within one meta. */
  key: string;
  /** Smogon's name, e.g. "Salamence-Mega". */
  name: string;
  /** Percent of teams (a rank-derived score for rank-based data). */
  usage: number;
  /** The source's usage rank, for rank-based data. */
  rank?: number;
  set: PokemonSet;
  /** Calculated as its Mega (a Mega usage entry). */
  mega: boolean;
}

/** The `limit` most used Pokémon of the Dex's usage stats, each as its most common build. Empty without usage stats. */
export function metaSets(dex: Dex, limit: number = META_SIZES[0]): MetaSet[] {
  return (dex.usage?.mons ?? []).slice(0, limit).map((mon) => ({
    key: `meta-${mon.name}`, name: mon.name, usage: mon.usage, rank: mon.rank, set: setFromUsage(mon, dex), mega: !!mon.mega,
  }));
}

/** Field and stat stages for the meta calc: the optimizer's field, plus a stage on the attacking and defending stat. */
export interface MetaField extends OptimizerField {
  /** Stage on the stat the attack uses (Atk, SpA; Def for Body Press), −6…+6. Intimidate on a physical attacker is −1. */
  attackStage?: number;
  /** Stage on the stat the attack hits (Def or SpD), −6…+6. */
  defenceStage?: number;
  /** The attacker was Intimidated: −1 Atk, on top of `attackStage`, for moves that use Atk. */
  intimidate?: boolean;
  /**
   * With no weather / terrain picked, the meta Pokémon's own weather or terrain ability sets it (Drought, Drizzle,
   * Grassy Surge…; a Mega's ability counts), else my Pokémon's. Off: the field is exactly what was picked.
   */
  ownField?: boolean;
}

export interface Ruler {
  /** Fewest hits with any chance to KO (1…MAX_RULER_HITS); null when even MAX_RULER_HITS can't, or it does no damage. */
  hits: number | null;
  /** Chance to KO in `hits` hits (0–1). */
  chance: number;
  /** Fewest hits that KO on every roll; null past MAX_RULER_HITS. */
  sure: number | null;
  /** Focus Sash or Sturdy held on to the first hit ("Focus Sash" / "Sturdy"). */
  endured?: string;
  /** The move does nothing to it (immune, or 0 on every roll). */
  immune: boolean;
}

export interface RulerOptions {
  maxHits?: number;
  /** Focus Sash or Sturdy at full HP against a single hit: the first hit leaves at least 1 HP. */
  holdsOn?: string;
}

/**
 * How many uses of a move KO, and how likely: the fewest hits with any chance, that chance, and the fewest hits
 * that always KO. Each hit is its own roll; Focus Sash / Sturdy cap the first hit at HP − 1.
 */
export function koRuler(rolls: readonly number[], hp: number, opts: RulerOptions = {}): Ruler {
  const maxHits = opts.maxHits ?? MAX_RULER_HITS;
  const immune = !rolls.length || Math.max(...rolls) <= 0;
  const out: Ruler = { hits: null, chance: 0, sure: null, immune };
  if (immune) return out;
  const cap = opts.holdsOn ? hp - 1 : Infinity;
  for (let n = 1; n <= maxHits; n++) {
    const c = koChanceN(rolls, hp, n, cap);
    if (out.hits === null && c > 0) { out.hits = n; out.chance = c; }
    if (c >= 1) { out.sure = n; break; }
  }
  // Only say Sash / Sturdy held when it changed the answer (without it, one hit could have KOd).
  if (opts.holdsOn && koChanceN(rolls, hp, 1) > 0) out.endured = opts.holdsOn;
  return out;
}

const HIT_NAMES = ['', 'OHKO', '2HKO', '3HKO', '4HKO'];
/** "OHKO", "OHKO 31%", "3HKO 50%", "5HKO+", or "No effect". */
export function rulerLabel(r: Ruler): string {
  if (r.immune) return 'No effect';
  if (r.hits === null) return `${MAX_RULER_HITS + 1}HKO+`;
  const name = HIT_NAMES[r.hits] ?? `${r.hits}HKO`;
  return r.chance >= 1 ? name : `${name} ${formatChance(r.chance)}`;
}

/** 0.3125 → "31%"; anything above 0 rounds to at least "1%" and anything below 1 to at most "99%", so a chance never reads as none or certain. */
export function formatChance(c: number): string {
  if (c >= 1) return '100%';
  if (c <= 0) return '0%';
  return `${Math.min(99, Math.max(1, Math.round(c * 100)))}%`;
}

/**
 * Sort key: fewer hits first, then the higher chance, then the more damage. Rows that do nothing, and rows without
 * a result, go last.
 */
export function rulerOrder(r: Ruler | null, maxPct = 0): number {
  if (!r || r.immune) return 1e9;
  const hits = r.hits ?? MAX_RULER_HITS + 1;
  return hits * 1e6 - Math.round(r.chance * 1000) * 1e2 - Math.min(maxPct, 99_99) / 100;
}

export interface MetaRow {
  key: string;
  /** The meta Pokémon's name ("Salamence-Mega"). */
  name: string;
  usage: number;
  /** The source's usage rank, for rank-based data. */
  rank?: number;
  /** The meta Pokémon's set (the defender going out, the attacker coming in). */
  set: PokemonSet;
  /** The move used (in the reverse direction, the meta Pokémon's best one). */
  move: string;
  /** One hit, as % of the defender's HP: [lowest roll, highest roll]. */
  pct: [number, number];
  ruler: Ruler | null;
  /** Why there is no result ("isn't in the calculator's data"); such rows are left out of the summary. */
  error?: string;
  /** Reverse direction: the meta set has only status moves (Sableye, Audino), so it can't damage at all. */
  statusOnly?: boolean;
}

const pctOf = (n: number, hp: number): number => Math.round((n / hp) * 1000) / 10;

function staged(mon: MonState, stat: BoostKey | null, stage: number | undefined): void {
  if (!stat || !stage) return;
  mon.boosts[stat] = Math.max(-6, Math.min(6, Math.trunc(stage)));
}

/**
 * The field for one pair: what was picked, else (with `ownField`) the weather / terrain the meta Pokémon's ability
 * sets on entry, else my Pokémon's.
 */
export function pairField(field: MetaField, meta: MonState, mine: MonState): MetaField {
  if (!field.ownField) return field;
  const weather = field.weather ?? ENTRY_WEATHER[toID(meta.ability)] ?? ENTRY_WEATHER[toID(mine.ability)];
  const terrain = field.terrain ?? ENTRY_TERRAIN[toID(meta.ability)] ?? ENTRY_TERRAIN[toID(mine.ability)];
  return { ...field, ...(weather ? { weather } : {}), ...(terrain ? { terrain } : {}) };
}

/** One attack: rolls, % range and ruler, with the stages and Focus Sash / Sturdy applied. */
function hit(engine: CalcEngine, att: MonState, def: MonState, info: MoveInfo, field: MetaField): Pick<MetaRow, 'pct' | 'ruler'> {
  const stat = attackStat(info);
  staged(att, stat, (field.attackStage ?? 0) + (field.intimidate && stat === 'atk' ? -1 : 0));
  staged(def, defenceStat(info), field.defenceStage);
  const rolls = engine.damage(att, def, info.name, fieldOptions(info, field)).rolls;
  const hp = def.stats!.hp;
  const sash = toID(def.item) === 'focussash';
  const sturdy = toID(def.ability) === 'sturdy' && !MOLD_BREAKERS.has(toID(att.ability));
  const holdsOn = hp > 1 && !info.multihit && (sash || sturdy) ? (sash ? 'Focus Sash' : 'Sturdy') : undefined;
  return {
    pct: [pctOf(Math.min(...rolls), hp), pctOf(Math.max(...rolls), hp)],
    ruler: koRuler(rolls, hp, holdsOn ? { holdsOn } : {}),
  };
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface MetaCalcQuery {
  attacker: PokemonSet;
  move: string;
  defenders: readonly MetaSet[];
  field?: MetaField;
  /** The attacker, holding its Mega Stone, as its Mega (default true). */
  asMega?: boolean;
}

/**
 * One move into every meta Pokémon. Throws (with a sentence to show) when the move or the attacker can't be
 * calculated at all; a defender the calculator lacks gets a row with `error` instead.
 */
export function metaCalc(engine: CalcEngine, q: MetaCalcQuery): MetaRow[] {
  const info = engine.moveInfo(q.move);
  if (!q.move || !info.exists) throw new Error(`${q.move || 'No move'}: not a move the calculator knows.`);
  if (info.category === 'Status') throw new Error(`${info.name} is a status move: it deals no damage.`);
  monFor(engine, q.attacker, q.asMega ?? true); // throws early when the calculator lacks the attacker
  const field = q.field ?? {};
  return q.defenders.map((d) => {
    const base = { key: d.key, name: d.name, usage: d.usage, rank: d.rank, set: d.set, move: info.name };
    try {
      const att = monFor(engine, q.attacker, q.asMega ?? true);
      const def = monFor(engine, d.set, d.mega);
      return { ...base, ...hit(engine, att, def, info, pairField(field, def, att)) };
    } catch (e) {
      return { ...base, pct: [0, 0] as [number, number], ruler: null, error: message(e) };
    }
  });
}

export interface MetaThreatQuery {
  defender: PokemonSet;
  attackers: readonly MetaSet[];
  field?: MetaField;
  /** The defender, holding its Mega Stone, as its Mega (default true). */
  asMega?: boolean;
}

/**
 * The reverse: every meta Pokémon's best damaging move into one defender (fewest hits, then the higher chance, then
 * the more damage). A meta Pokémon with no damaging move the calculator knows gets a row with `error`.
 */
export function metaThreats(engine: CalcEngine, q: MetaThreatQuery): MetaRow[] {
  monFor(engine, q.defender, q.asMega ?? true);
  const field = q.field ?? {};
  return q.attackers.map((a) => {
    const base = { key: a.key, name: a.name, usage: a.usage, rank: a.rank, set: a.set };
    let best: MetaRow | null = null;
    let lastError = '';
    let damaging = 0;
    for (const move of a.set.moves) {
      const info = engine.moveInfo(move);
      if (!info.exists || info.category === 'Status') continue;
      damaging++;
      try {
        const att = monFor(engine, a.set, a.mega);
        const def = monFor(engine, q.defender, q.asMega ?? true);
        const r = hit(engine, att, def, info, pairField(field, att, def));
        const row: MetaRow = { ...base, move: info.name, ...r };
        if (!best || rulerOrder(row.ruler, row.pct[1]) < rulerOrder(best.ruler, best.pct[1])) best = row;
      } catch (e) {
        lastError = message(e);
      }
    }
    if (best) return best;
    if (!damaging) return { ...base, move: '', pct: [0, 0], ruler: null, error: 'Only status moves: it deals no damage.', statusOnly: true };
    return { ...base, move: '', pct: [0, 0], ruler: null, error: lastError };
  });
}

export interface MetaSummary {
  /** Rows with a result. */
  n: number;
  /** Rows without one (the calculator lacks the Pokémon). */
  skipped: number;
  /** Meta sets with only status moves (reverse direction): no damage, left out of `n`. */
  statusOnly: number;
  /** KO on every roll in one hit. */
  ohko: number;
  /** A chance to KO in one hit, but not every roll. */
  ohkoChance: number;
  /** KO on every roll in two hits (and not guaranteed in one). */
  twohko: number;
  /** Not affected at all. */
  immune: number;
}

export function summarize(rows: readonly MetaRow[]): MetaSummary {
  const s: MetaSummary = { n: 0, skipped: 0, statusOnly: 0, ohko: 0, ohkoChance: 0, twohko: 0, immune: 0 };
  for (const r of rows) {
    if (r.statusOnly) { s.statusOnly++; continue; }
    if (!r.ruler) { s.skipped++; continue; }
    s.n++;
    if (r.ruler.immune) s.immune++;
    else if (r.ruler.sure === 1) s.ohko++;
    else {
      if (r.ruler.hits === 1) s.ohkoChance++;
      if (r.ruler.sure === 2) s.twohko++;
    }
  }
  return s;
}

/** "OHKOs 5 of 30 meta sets (+3 more on a roll), 2HKOs 12": guaranteed KOs, with the chances beside them. */
export function summaryLine(s: MetaSummary, noun = 'meta sets'): string {
  const chance = s.ohkoChance ? ` (+${s.ohkoChance} more on a roll)` : '';
  const immune = s.immune ? `; ${s.immune} not affected` : '';
  return `OHKOs ${s.ohko} of ${s.n} ${noun}${chance}, 2HKOs ${s.twohko}${immune}${leftOut(s)}`;
}

/** "; 2 left out (not in the calculator's data); 1 only uses status moves", or ''. */
export function leftOut(s: MetaSummary): string {
  return (s.skipped ? `; ${s.skipped} left out (not in the calculator's data)` : '')
    + (s.statusOnly ? `; ${s.statusOnly} only ${s.statusOnly === 1 ? 'uses' : 'use'} status moves` : '');
}

export type SortKey = 'usage' | 'name' | 'damage' | 'ruler';

/** Rows sorted by a column; `desc` flips it. Ties keep usage order. Rows without a result always go last. */
export function sortRows(rows: readonly MetaRow[], key: SortKey, desc = false): MetaRow[] {
  const value = (r: MetaRow): number | string => {
    if (key === 'name') return r.name;
    // Rank-based data (Reg M-D) sorts by rank: its score is split across a species' forms, the rank is not.
    if (key === 'usage') return r.rank ?? -r.usage;
    if (key === 'damage') return -r.pct[1];
    return rulerOrder(r.ruler, r.pct[1]);
  };
  const indexed = rows.map((r, i) => ({ r, i }));
  indexed.sort((a, b) => {
    if (!a.r.ruler !== !b.r.ruler) return a.r.ruler ? -1 : 1;
    const va = value(a.r);
    const vb = value(b.r);
    const c = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
    return (desc ? -c : c) || a.i - b.i;
  });
  return indexed.map((x) => x.r);
}

/** "Adamant · 32 HP / 32 Atk" style line for the meta set's spread, for the table. */
export const spreadNote = (set: PokemonSet): string => [set.nature, set.evs].filter(Boolean).join(' · ');
