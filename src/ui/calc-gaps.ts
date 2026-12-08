/**
 * Items the damage calculator's data doesn't have, so it computes as if they weren't held (Reg M-D's Choice Specs,
 * Choice Band, Assault Vest… in @smogon/calc 0.12.0: KNOWN_ISSUES KI-8). Shared by the gameplan banner, the SP
 * optimizer and the turn results (a mark on each hit and turn card it affects, and "no calc data" for a turn with a
 * Pokémon the calculator lacks) so all say the same thing. `known` asks the calculator, so the notes go away by
 * themselves once a release has the items. Pure (no DOM, no store).
 */
import type { HitResult, LogEntry } from '../domain/simulation/log.ts';
import { toID } from '../domain/strings.ts';
import { esc } from './dom.ts';

/** The items held in `sets` that the calculator doesn't know, each once, in order. */
export const ignoredItems = (sets: readonly { item: string }[], known: (item: string) => boolean): string[] =>
  [...new Set(sets.map((s) => s.item.trim()).filter((i) => i && !known(i)))];

const listOf = (items: readonly string[]): string =>
  (items.length === 1 ? items[0]! : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`);

/** The gameplan banner: turns with these items are calculated as if they weren't held. */
export function ignoredItemsBanner(items: readonly string[]): string {
  if (!items.length) return '';
  const one = items.length === 1;
  return `<div class="notice">Damage ignores ${esc(listOf(items))}: the damage calculator doesn't have ${one ? 'this item' : 'these items'} for Champions yet, so turns with ${one ? 'it' : 'them'} are calculated as if ${one ? 'it were not' : 'they were not'} held.</div>`;
}

/** The SP optimizer's warning: the spread it found doesn't account for these items. */
export function ignoredItemsOptimizerNote(items: readonly string[]): string {
  if (!items.length) return '';
  const one = items.length === 1;
  return `<div class="warn spo-ignored">This result ignores ${esc(listOf(items))}: the damage calculator doesn't have ${one ? 'this item' : 'these items'} for Champions yet, so the spread was worked out as if ${one ? 'it were not' : 'they were not'} held. Don't trust it for ${one ? 'that item' : 'those items'}.</div>`;
}

/** The meta calc's notice: hits involving these items are calculated as if they weren't held. */
export function ignoredItemsMetaNote(items: readonly string[]): string {
  if (!items.length) return '';
  const one = items.length === 1;
  return `<div class="notice">Damage ignores ${esc(listOf(items))}: the damage calculator doesn't have ${one ? 'this item' : 'these items'} for Champions yet, so every hit involving ${one ? 'it' : 'them'} is calculated as if ${one ? 'it were not' : 'they were not'} held (a meta set holding one is marked “item ignored”).</div>`;
}

// ---- Per hit and per turn (the follow-up to the banner: review of PR #17, "is a banner enough?") ----------------

/** How an ignored item moves a hit's damage: the calculator's number is too low, too high, or just not exact. */
export type GapEffect = 'understated' | 'overstated' | 'may be off';
export interface ItemGap { item: string; effect: GapEffect }

/**
 * The ignored items that change damage, and how: who holds it, which moves it affects, and the moves that use another
 * stat (Body Press attacks with Defense; Psyshock, Psystrike and Secret Sword hit Defense).
 */
const DAMAGE_ROLE: Readonly<Record<string, { holder: 'attacker' | 'target'; category: string; effect: GapEffect; except: readonly string[] }>> = {
  choicespecs: { holder: 'attacker', category: 'Special', effect: 'understated', except: [] },
  choiceband: { holder: 'attacker', category: 'Physical', effect: 'understated', except: ['bodypress'] },
  assaultvest: { holder: 'target', category: 'Special', effect: 'overstated', except: ['psyshock', 'psystrike', 'secretsword'] },
};
/**
 * Ignored items that don't change a hit's damage, so a hit isn't marked for them (the page banner still names them):
 * the planner applies Weakness Policy, Mirror Herb and Adrenaline Orb itself, and for a Mega Stone the missing piece is
 * the Mega itself (that turn has no calc data). Flame and Toxic Orb are NOT here: neither the planner nor the calculator
 * applies them (the holder is never burned or poisoned), so Guts, Facade and burn damage are off: they "may be off".
 */
const NO_DAMAGE_ROLE: ReadonlySet<string> = new Set([
  'weaknesspolicy', 'mirrorherb', 'adrenalineorb', 'heatranite', 'latiasite', 'latiosite', 'tatsugirinite',
]);

/**
 * Whether a hit shows a damage number (the result card prints none for a protected, missed, blocked, immune or
 * Substitute hit). Only those are marked, so the turn card and its log always agree.
 */
const showsDamage = (r: Partial<HitResult>): boolean =>
  !r.protected && !r.substitute && !r.missed && !r.blockedBy && !r.immune && r.minPct !== undefined && r.maxPct !== undefined;

/** The ignored items that change one hit's damage. `category` is the move's; an item with no known role "may be off". */
export function hitItemGaps(hit: Partial<HitResult>, move: string, category: string | undefined, known: (item: string) => boolean): ItemGap[] {
  if (!showsDamage(hit)) return [];
  const out: ItemGap[] = [];
  const check = (item: string | undefined, holder: 'attacker' | 'target'): void => {
    if (!item || known(item)) return;
    const id = toID(item);
    if (NO_DAMAGE_ROLE.has(id)) return;
    const role = DAMAGE_ROLE[id];
    if (!role || !category) { out.push({ item, effect: 'may be off' }); return; }
    if (role.holder === holder && role.category === category && !role.except.includes(toID(move))) out.push({ item, effect: role.effect });
  };
  check(hit.attackerItem, 'attacker');
  check(hit.targetItem, 'target');
  return out;
}

/** Every hit of a turn (entry and in order) whose damage ignores an item, each item and effect once. */
export function turnItemGaps(turn: { entry: readonly LogEntry[]; log: readonly LogEntry[] }, known: (item: string) => boolean): ItemGap[] {
  const seen = new Map<string, ItemGap>();
  for (const e of [...turn.entry, ...turn.log]) {
    if (e.type !== 'hit') continue;
    for (const r of e.results) for (const g of hitItemGaps(r, e.move, e.category, known)) seen.set(`${g.item}|${g.effect}`, g);
  }
  return [...seen.values()];
}

/** "item ignored: Choice Specs — damage understated" */
export const itemGapText = (g: ItemGap): string => `item ignored: ${g.item} — damage ${g.effect}`;

const gapTip = (g: ItemGap): string => `The damage calculator doesn't have ${g.item} for Champions yet, so this damage was worked out as if it were not held`
  + (g.effect === 'understated' ? ': the real damage is higher.' : g.effect === 'overstated' ? ': the real damage is lower.' : '.');

/** The mark on a hit, or on a turn card's summary. */
export const itemGapChip = (g: ItemGap): string => `<span class="gap-chip" title="${esc(gapTip(g))}">${esc(itemGapText(g))}</span>`;

/** The marks under a turn card's summary; empty when nothing was ignored. */
export const itemGapsSummary = (gaps: readonly ItemGap[]): string =>
  (gaps.length ? `<div class="sum-gap">${gaps.map(itemGapChip).join('')}</div>` : '');

// ---- Pokémon the calculator has no data for (the 26 Pokémon Reg M-D added) --------------------------------------

const noCalcTip = (species: string): string =>
  `${species} isn't in the damage calculator's data for Champions yet, so a turn with it on the field can't be worked out. Turns where it stays in the back still work.`;

/** A turn card's one line when the turn needs a Pokémon the calculator lacks (`earlier`: an earlier turn did). */
export const noCalcSummary = (species: string, earlier = false): string =>
  `<div class="sum-msg nocalc" title="${esc(noCalcTip(species))}">No calc data: ${esc(species)}${earlier ? ' (earlier turn)' : ''}</div>`;

/** The same, in the opened result. */
export const noCalcResult = (species: string, earlier = false): string =>
  `<div class="res-msg nocalc">No calc data${earlier ? ' for an earlier turn in this branch' : ''}: ${esc(noCalcTip(species))}</div>`;
