/**
 * Where a regulation's usage data comes from, said the same way everywhere it is shown (Top builds, top sets, the
 * Speed panel, the Meta calc), plus the attribution a non-Smogon source requires.
 *
 * Reg M-D's data is a snapshot of Pokémon Champions Battle Data (scripts/fetch-usage-md.mjs). Its API rules require
 * "Battle data provided by Pokémon Champions Battle Data" with a link wherever the data appears, and it publishes a
 * rank, not a percentage, so its figures read "#3" rather than "12%".
 */
import type { Dex, UsageMon } from '../domain/dex.ts';
import { esc } from './dom.ts';

const pctText = (n: number): string => `${n >= 10 ? n.toFixed(0) : n.toFixed(1)}%`;

/** "Smogon usage for 2026-09" / "the Reg M-D usage ranking of 2026-12-15 (rank only, no percentages)". */
export function usageSourceText(dex: Dex): string {
  const usage = dex.usage;
  if (!usage) return '';
  const standIn = dex.usageStandIn ? ` of ${esc(dex.usageLabel)}, standing in for ${esc(dex.label)}` : '';
  if (usage.source) return `the ${esc(dex.usageLabel)} usage ranking from ${esc(usage.source.name)}, ${esc(usage.source.fetched)}${standIn}`;
  return `Smogon usage for ${esc(usage.month)}${standIn}`;
}

/** The required credit line for a non-Smogon source, or '' for Smogon's data. */
export function usageCreditHTML(dex: Dex | null | undefined): string {
  const src = dex?.usage?.source;
  if (!src) return '';
  return `<span class="usage-credit">Battle data provided by <a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.name)}</a></span>`;
}

/** One entry's usage figure: "#3" for rank-based data, "12%" otherwise. */
export const usageFigure = (dex: Dex, mon: Pick<UsageMon, 'usage' | 'rank'>): string =>
  (dex.usageByRank ? (mon.rank ? `#${mon.rank}` : '') : pctText(mon.usage));

/** "on 12% of teams" / "ranked #3". */
export const usagePhrase = (dex: Dex, mon: Pick<UsageMon, 'usage' | 'rank'>): string =>
  (dex.usageByRank ? (mon.rank ? `ranked #${mon.rank}` : '') : `on ${pctText(mon.usage)} of teams`);

/** A teammate's tooltip: its share when the source gives one, else just that it is common. */
export const mateTitle = (name: string, share: number): string =>
  (share > 0 ? `${name}: on ${share}% of its teams` : `${name}: a common teammate (ranked, no percentage given)`);
