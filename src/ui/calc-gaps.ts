/**
 * Items the damage calculator's data doesn't have, so it computes as if they weren't held (Reg M-D's Choice Specs,
 * Choice Band, Assault Vest… in @smogon/calc 0.12.0: KNOWN_ISSUES KI-8). Shared by the gameplan banner and the SP
 * optimizer so both say the same thing. `known` asks the calculator, so the notes go away by themselves once a
 * release has the items. Pure (no DOM, no store).
 */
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
