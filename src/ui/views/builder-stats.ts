/**
 * The Builder's Stat Point table, and what the Builder shows for a Pokémon the team's regulation doesn't allow. Pure
 * (no DOM, no store), so a test can prove the spreads are on the page: see tests/regulation.test.ts.
 */
import type { Dex, DexSpecies } from '../../domain/dex.ts';
import { spOf } from '../../domain/dex.ts';
import { STAT_KEYS, STAT_LABEL, calcStats, spreadText, statPoints } from '../../domain/stats.ts';
import type { PokemonSet, StatKey } from '../../domain/types.ts';
import { esc } from '../dom.ts';

/** `locked`: shown for reading only (a Pokémon this regulation doesn't allow, drawn with another regulation's data). */
export function statTable(set: PokemonSet, species: DexSpecies, dex: Dex, locked = false): string {
  // Pastes with real EVs are shown as the Stat Points they convert to.
  const sp = statPoints(set)?.sp ?? spOf(set);
  const nature = dex.nature(set.nature)?.name ?? '';
  const stats = calcStats(species.baseStats, sp, nature);
  const mega = dex.megaFor(species, set.item);
  const megaStats = mega ? calcStats(mega.baseStats, sp, nature) : null;
  const total = STAT_KEYS.reduce((a, k) => a + sp[k], 0);
  const { maxSpPerStat, maxSpTotal } = dex.data.rules;
  const n = dex.nature(nature);
  const mark = (k: StatKey): string => (n?.plus === k && n.minus !== k ? ' up' : n?.minus === k && n.plus !== k ? ' down' : '');
  const maxBase = 200;
  return `<table class="stat-table"><thead><tr><th></th><th>Base</th><th></th><th>SP</th><th>${mega ? 'Base form' : 'Stat'}</th>${megaStats ? `<th>Mega</th>` : ''}</tr></thead><tbody>
    ${STAT_KEYS.map((k) => `<tr><th class="${mark(k)}">${STAT_LABEL[k]}</th><td class="num">${species.baseStats[k]}</td>
      <td class="bar-cell"><span class="bar" data-w="${Math.min(100, Math.round((species.baseStats[k] / maxBase) * 100))}"></span></td>
      <td><input class="sp-in" type="number" min="0" max="${maxSpPerStat}" step="1" inputmode="numeric" data-stat="${k}" value="${sp[k]}" aria-label="${STAT_LABEL[k]} Stat Points"${locked ? ' disabled' : ''}></td>
      <td class="num strong${mark(k)}">${stats[k]}</td>${megaStats ? `<td class="num${mark(k)}">${megaStats[k]}</td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td colspan="${megaStats ? 6 : 5}" class="${total > maxSpTotal ? 'err-text' : 'muted'}">${total} / ${maxSpTotal} Stat Points used${total < maxSpTotal ? ` · ${maxSpTotal - total} left` : ''}</td></tr></tfoot></table>`;
}

/**
 * A Pokémon the team's regulation doesn't allow: the warning, and still its Stat Points ("I can't see the spreads",
 * 2026-12-03: this used to show only the warning, so every Reg M-D Pokémon on a team read as M-C lost its spread).
 * With another regulation's data that knows it (`others`: the loaded ones), the full stat table (read-only); else the
 * Stat Points as pasted.
 */
export function notAllowedHTML(set: PokemonSet, dex: Dex, others: readonly Dex[]): string {
  const other = others.find((d) => d !== dex && !!d.species(set.species)) ?? null;
  const known = other?.species(set.species) ?? null;
  const reading = statPoints(set);
  const spread = known && other
    ? statTable(set, known, other, true)
    : `<p class="sp-only">${reading ? `SP ${esc(spreadText(reading.sp))}${reading.converted ? ' (from EVs)' : ''}` : 'No Stat Points in the paste.'}</p>`;
  const hint = other ? ` It is allowed in ${esc(other.label)}: switch the team's regulation with the ${esc(dex.label)} badge at the top, or pick a replacement.` : ' Pick a replacement.';
  return `<div class="editor"><div class="ed-top"><div class="ed-fields"><div class="ed-field"><label class="lbl" for="ed-species">Pokémon</label>
      <input id="ed-species" class="input" value="" placeholder="Search legal Pokémon…" autocomplete="off"></div>
      <p class="warn">${esc(set.species)} isn't allowed in ${esc(dex.label)}.${hint}</p></div></div>
    <div class="ed-bottom"><div class="ed-stats"><label class="lbl">${esc(set.species)}'s Stat Points, as in the paste</label>${spread}</div></div></div>`;
}
