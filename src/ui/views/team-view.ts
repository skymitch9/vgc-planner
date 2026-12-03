import type { Dex, DexSpecies } from '../../domain/dex.ts';
import { emptySet, setFromUsage, setProblems, spOf, spreadLine, teamProblems, toID, writeTeam } from '../../domain/dex.ts';
import { search } from '../../domain/calc-dex.ts';
import { cleanSelections, clearEstimated, countPlanTurns, setEstimated, setRegulation, oppMons, teamMons, teamRegulation } from '../../domain/model.ts';
import { applyRenames, describeUses, planImpact } from '../../domain/plan-refs.ts';
import type { PlanImpact } from '../../domain/plan-refs.ts';
import { REGULATION, REGULATIONS, REGULATION_IDS, regulationOfPaste, regulationOfSets } from '../../domain/regulation.ts';
import { parseShowdown, teamWarnings } from '../../domain/showdown.ts';
import { STAT_KEYS, STAT_LABEL, calcStats, spreadText, statPoints } from '../../domain/stats.ts';
import { teamIssues } from '../../domain/team-check.ts';
import type { MonIssue } from '../../domain/team-check.ts';
import { addMon, blankMon, duplicateMon, editMon, moveMon, removeMon } from '../../domain/team-edit.ts';
import type { PokemonSet, StatKey, StatTable, Team } from '../../domain/types.ts';
import { currentDex, loadDex } from '../../infra/dex-loader.ts';
import { simService, store } from '../../state/instance.ts';
import { requestRender } from '../bus.ts';
import { bindCombobox } from '../combobox.ts';
import { moveLabel } from '../move-type.ts';
import { MOVE_HEADER, itemOptions, monLabel, moveOptions, pct, speciesOptions, typeChip } from '../builder-html.ts';
import { applyDynamicStyles, esc, must, qs } from '../dom.ts';
import { extLinksHTML } from '../ext-links.ts';
import { itemIcon, monIcon } from '../icons.ts';
import { modal, openMenu, toast, toastAction } from '../overlays.ts';
import { PASTE_LINK_HINT } from '../paste-links.ts';
import { attachPicker } from '../picker.ts';
import { createPlanFrom } from '../actions.ts';
import { openSpOptimizer } from '../sp-optimizer.ts';
import { openSpeedTiers } from '../speed-tiers.ts';
import { openTopBuilds } from '../top-builds.ts';
import { boxEstimates, estimatedToast, openTopTeams, topTeamsButton } from '../top-teams.ts';
import { NAV_BUTTON, renderNav } from './sidebar.ts';
import { teamTopbarHTML } from './team-topbar.ts';
import { bindMonEditor, monEditorHTML } from './mon-editor.ts';
import type { MonEdit } from './mon-editor.ts';
const EST_CHIP = '<span class="est-chip" title="Filled in from Smogon usage: the team was published without this spread. Edit its Stat Points to make it your own.">Estimated spread</span>';

/** The team as it was before a change: what Undo puts back (gameplans too, since a change can update them). */
interface Snapshot { paste: string; plans: string; editing: number | null }

/**
 * What the team screen shows besides the team itself: which Pokémon is open in the editor, whether the paste box
 * is open, when the last change was saved, and the changes Undo can take back. Kept for this visit only.
 */
/**
 * Two ways to edit the team (this fork keeps both): "Builder" (slots plus the Reg legality editor, Top builds and the
 * SP optimizer) and "Cards" (upstream's card grid, its inline editor and the collapsible paste). `slot` is the
 * Builder's open slot; `estimated` the species whose spread was filled in from usage.
 */
type Mode = 'builder' | 'cards';
const view: {
  teamId: string | null; editing: number | null; pasteOpen: boolean; savedAt: number; undo: Snapshot[];
  slot: number; mode: Mode; estimated: Set<string>;
} = {
  teamId: null, editing: null, pasteOpen: false, savedAt: 0, undo: [], slot: 0, mode: 'builder', estimated: new Set<string>(),
};
const UNDO_LIMIT = 30;

const ICON_WARN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5"/><path d="M12 18h.01"/></svg>';
const ICON_UP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg>';
const ICON_DOWN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M6 13l6 6 6-6"/></svg>';
const ICON_MORE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

/** A team member's card, with its ⋯ menu and (on phones, where cards can't be dragged) up/down arrows. */
function monCard(m: PokemonSet, i: number, count: number, editing: boolean, issues: readonly MonIssue[]): string {
  const first = i === 0;
  const last = i === count - 1;
  const sp = statPoints(m);
  const name = m.nickname ? `${m.nickname} (${m.species})` : m.species;
  const shown = issues.slice(0, 2);
  return `<div class="mon-slot" data-slot="${i}" draggable="true">
    <button type="button" class="mon-card${editing ? ' editing' : ''}${issues.length ? ' has-issues' : ''}" id="mon-card-${i}" data-mon-edit="${i}" aria-expanded="${editing}" aria-controls="mon-editor"
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="${editing ? 'Close the editor' : `Edit ${esc(m.species)}`} (Alt+arrows move it)">${monIcon(m.species)}<span class="meta">
      <span class="sp">${esc(name)}${editing ? ' <span class="chip">Editing</span>' : ''}</span>
      ${view.estimated.has(m.species) ? `<span class="sub">${EST_CHIP}</span>` : ''}
      <span class="sub">${m.item ? itemIcon(m.item, 'xs') + esc(m.item) : '<span class="muted">No item</span>'}</span>
      ${m.ability ? `<span class="sub">${esc(m.ability)}</span>` : ''}
      ${sp ? `<span class="sub" title="Champions Stat Points (max 32 per stat, 66 total)">SP ${esc(spreadText(sp.sp))}${sp.converted ? ' (from EVs)' : ''}</span>` : ''}
      ${m.moves.length ? `<span class="moves">${m.moves.map((x) => moveLabel(x)).join(' · ')}</span>` : ''}
      ${shown.map((x) => `<span class="issue">${ICON_WARN}${esc(x.text)}</span>`).join('')}
      ${issues.length > shown.length ? `<span class="issue more">+${issues.length - shown.length} more</span>` : ''}</span></button>
    <button type="button" class="mon-more" id="mon-more-${i}" data-mon-menu="${i}" aria-label="More actions for ${esc(name)}" aria-haspopup="menu">${ICON_MORE}</button>
    <span class="mon-arrows">
      <button type="button" class="mon-arrow" id="mon-up-${i}" data-mon-move="${i}" data-dir="up" aria-label="Move ${esc(name)} up"${first ? ' disabled' : ''}>${ICON_UP}</button>
      <button type="button" class="mon-arrow" id="mon-down-${i}" data-mon-move="${i}" data-dir="down" aria-label="Move ${esc(name)} down"${last ? ' disabled' : ''}>${ICON_DOWN}</button>
    </span>
  </div>`;
}

/** The box that adds a team member; on an empty team it is the first thing to fill, and says so. */
const addSlot = (count: number): string => `<div class="mon-add${count ? '' : ' first'}">
  <label class="me-label" for="add-mon">${count ? 'Add a Pokémon' : 'Add your first Pokémon'}</label>
  <div class="cb-box"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
    <input id="add-mon" class="cb-input" data-orig="" placeholder="Type a name…" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="add-mon-list" autocomplete="off" spellcheck="false"></div>
  <div class="cb-list" id="add-mon-list" role="listbox" aria-label="Pokémon suggestions" hidden></div></div>`;

/** Redraws the app, keeping focus on the same control (ids are stable across redraws). */
function redrawKeepingFocus(focusId?: string): void {
  const id = focusId ?? (document.activeElement instanceof HTMLElement ? document.activeElement.id : '');
  requestRender();
  const el = id ? document.getElementById(id) : null;
  if (!el) return;
  document.body.dataset.restoringFocus = '1';
  try {
    el.focus({ preventScroll: true });
    // A name field comes back with its text selected, as when clicked into, so typing replaces it.
    if (el instanceof HTMLInputElement && el.classList.contains('cb-input')) el.select();
  } finally { delete document.body.dataset.restoringFocus; }
}

/**
 * Applies one change to the team (its paste, and the gameplans when asked), after remembering how it was so Undo
 * can put it back. Plan picks of Pokémon no longer on the team are cleared, as with "Update team".
 */
function change(team: Team, apply: () => void): PokemonSet[] {
  view.undo.push({ paste: team.paste, plans: JSON.stringify(team.plans), editing: view.editing });
  if (view.undo.length > UNDO_LIMIT) view.undo.shift();
  apply();
  const parsed = parseShowdown(team.paste);
  cleanSelections(team.plans, 'me', parsed);
  store.persist();
  view.savedAt = Date.now();
  return parsed;
}

function undo(team: Team): void {
  const snap = view.undo.pop();
  if (!snap) return;
  team.paste = snap.paste;
  team.plans.splice(0, team.plans.length, ...(JSON.parse(snap.plans) as Team['plans']));
  store.persist();
  view.savedAt = Date.now();
  // The editor goes back to the Pokémon it was on before the change.
  view.editing = snap.editing !== null && teamMons(team)[snap.editing] ? snap.editing : null;
  redrawKeepingFocus();
  toast('Change undone');
}

type PlanChoice = 'update' | 'keep';

/** One line per thing the gameplans would lose, for the dialog. */
function impactLines(impact: PlanImpact): string[] {
  return [
    ...impact.renames.map((r) => (r.kind === 'mon'
      ? `${r.from} → ${r.to}: used in ${describeUses(r.uses)}`
      : `${r.species}'s ${r.from} → ${r.to}: used in ${describeUses(r.uses)}`)),
    ...impact.losses.map((l) => (l.kind === 'mon'
      ? `${l.name} leaves the team: used in ${describeUses(l.uses)}`
      : `${l.species} no longer has ${l.name}: used in ${describeUses(l.uses)}`)),
  ];
}

/**
 * Before a change (one edit, removing a Pokémon, or a new paste) leaves the gameplans pointing at something the
 * team no longer has, asks what to do: carry renamed Pokémon and moves over to the plans, change the team only, or
 * cancel. Resolves to the plan update to make (possibly nothing), or null to cancel.
 */
async function confirmPlanImpact(team: Team, before: readonly PokemonSet[], after: readonly PokemonSet[]): Promise<(() => void) | null> {
  const impact = planImpact(before, after, team.plans);
  const count = impact.renames.length + impact.losses.length;
  if (!count) return () => {};
  const [rename] = impact.renames;
  const [loss] = impact.losses;
  const single = count === 1;
  const title = single && rename ? `${rename.from} is in your gameplans`
    : single && loss ? (loss.kind === 'mon' ? `Remove ${loss.name}?` : `${loss.name} is in your gameplans`)
      : 'This changes your gameplans';
  const desc = single && rename ? `${rename.kind === 'move' ? `${rename.species} uses it` : 'It\'s used'} in ${describeUses(rename.uses)}. Should ${rename.kind === 'move' ? 'those turns' : 'those gameplans'} use ${rename.to} instead?`
    : single && loss ? `${loss.kind === 'move' ? `${loss.species} uses it` : 'It\'s used'} in ${describeUses(loss.uses)}. Those turns will keep pointing at ${loss.kind === 'mon' ? 'a Pokémon the team' : 'a move it'} no longer has.`
      : impact.renames.length ? 'Renamed Pokémon and moves can be carried over to the gameplans. Turns that use something removed keep pointing at it.' : 'Turns that use these keep pointing at something the team no longer has.';
  const body = single ? '' : `<ul class="impact-list">${impactLines(impact).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
  const actions = impact.renames.length
    ? [{ label: 'Cancel', value: null }, { label: 'Change the team only', value: 'keep' as const }, { label: single && rename ? `Use ${rename.to} in gameplans` : 'Update gameplans too', cls: 'primary', value: 'update' as const }]
    : [{ label: 'Cancel', value: null }, { label: single && loss?.kind === 'mon' ? 'Remove' : 'Change anyway', cls: 'primary danger-fill', value: 'keep' as const }];
  const choice = await modal<PlanChoice>({ title, desc, body, actions });
  if (!choice) return null;
  return choice === 'update' ? () => applyRenames(team.plans, impact.renames) : () => {};
}

async function removeMember(team: Team, index: number): Promise<void> {
  const mons = teamMons(team);
  const mon = mons[index];
  if (!mon) return;
  const update = await confirmPlanImpact(team, mons, mons.filter((_, i) => i !== index));
  if (!update) return;
  change(team, () => { team.paste = removeMon(team.paste, index); update(); });
  if (view.editing === index) view.editing = null;
  else if (view.editing !== null && view.editing > index) view.editing--;
  requestRender();
  toastAction(`${mon.species} removed`, 'Undo', () => undo(team));
}

/**
 * Moves a team member from one position to another, keeping the editor on the same Pokémon. `focus` says what has
 * focus afterwards: its card, or the arrow that moved it (the other arrow once it reaches the end), or nothing.
 */
function reorder(team: Team, from: number, to: number, focus: 'card' | 'up' | 'down' | null = 'card'): void {
  const count = teamMons(team).length;
  const target = Math.max(0, Math.min(count - 1, to));
  if (target === from) return;
  change(team, () => { team.paste = moveMon(team.paste, from, target); });
  if (view.editing === from) view.editing = target;
  else if (view.editing !== null) {
    if (from < view.editing && target >= view.editing) view.editing--;
    else if (from > view.editing && target <= view.editing) view.editing++;
  }
  const last = count - 1;
  const arrow = focus === 'up' ? (target > 0 ? 'up' : 'down') : focus === 'down' ? (target < last ? 'down' : 'up') : null;
  redrawKeepingFocus(arrow ? `mon-${arrow}-${target}` : focus === 'card' ? `mon-card-${target}` : undefined);
}

let undoKeyInstalled = false;
/** Ctrl+Z / Cmd+Z on the team screen undoes the last change, unless a text box has focus (it has its own undo). */
function installUndoKey(): void {
  if (undoKeyInstalled) return;
  undoKeyInstalled = true;
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type !== 'range' && t.type !== 'button') return;
    if (t instanceof HTMLTextAreaElement || document.querySelector('.overlay')) return;
    const button = document.getElementById('undo-team');
    if (button instanceof HTMLButtonElement && !button.disabled) { e.preventDefault(); button.click(); }
  });
}


/**
 * Saves the Builder's edit of the team (written back as a paste). It goes through change() like the card editor, so
 * Undo and the "Saved" note cover both editors.
 */
function save(team: Team, sets: PokemonSet[]): void {
  change(team, () => {
    team.paste = writeTeam(sets);
    clearEstimated(team, []);
  });
  requestRender();
}

// ---- Builder ----------------------------------------------------------------------------------------------------

function slotsHTML(sets: PokemonSet[], dex: Dex): string {
  const cells = Array.from({ length: REGULATION.teamSize }, (_, i) => {
    const s = sets[i];
    if (!s) return i === sets.length
      ? `<button class="slot empty${view.slot === i ? ' on' : ''}" data-slot="${i}">+ Add Pokémon</button>`
      : `<div class="slot ghost"></div>`;
    const bad = setProblems(s, dex).length > 0;
    return `<button class="slot${view.slot === i ? ' on' : ''}${bad ? ' bad' : ''}" data-slot="${i}" title="${esc(s.species)}${bad ? ': has rule problems' : ''}">${monLabel(s.species, s.item)}${view.estimated.has(s.species) ? EST_CHIP : ''}</button>`;
  });
  return `<div class="slots">${cells.join('')}</div>`;
}

function natureOptions(dex: Dex, current: string): string {
  const label = (n: { name: string; plus?: StatKey; minus?: StatKey }): string =>
    n.plus && n.minus && n.plus !== n.minus ? `${n.name} (+${STAT_LABEL[n.plus]}, −${STAT_LABEL[n.minus]})` : `${n.name}`;
  return [...dex.data.natures].sort((a, b) => a.name.localeCompare(b.name))
    .map((n) => `<option value="${esc(n.name)}"${toID(n.name) === toID(current) ? ' selected' : ''}>${esc(label(n))}</option>`).join('');
}

/** `locked`: shown for reading only (a Pokémon this regulation doesn't allow, drawn with another regulation's data). */
function statTable(set: PokemonSet, species: DexSpecies, dex: Dex, locked = false): string {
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

/** Another regulation's data that knows this Pokémon (loaded ones only), for showing it when the team's doesn't. */
const otherDexFor = (name: string, dex: Dex): Dex | null =>
  REGULATION_IDS.map((id) => currentDex(id)).find((d): d is Dex => !!d && d !== dex && !!d.species(name)) ?? null;

/**
 * A Pokémon the team's regulation doesn't allow: the warning, and still its Stat Points ("I can't see the spreads",
 * 2026-12-03: this used to show only the warning, so every Reg M-D Pokémon on a team read as M-C lost its spread).
 * With another regulation's data that knows it, the full stat table (read-only); else the Stat Points as pasted.
 */
function notAllowedHTML(set: PokemonSet, dex: Dex): string {
  const other = otherDexFor(set.species, dex);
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

function editorHTML(set: PokemonSet, dex: Dex): string {
  const species = dex.species(set.species);
  if (!species && set.species) return notAllowedHTML(set, dex);
  if (!species) {
    return `<div class="editor"><div class="ed-field"><label class="lbl" for="ed-species">Pokémon</label>
      <input id="ed-species" class="input" value="" placeholder="Search legal Pokémon…" autocomplete="off"></div>
      <p class="hint">Search by name or type. Pokémon used in ${esc(dex.usageLabel || dex.label)} come first, most used at the top.</p></div>`;
  }
  const mega = dex.megaFor(species, set.item);
  const usage = dex.usageFor(species);
  const abilityUse = new Map<string, number>();
  for (const u of usage) for (const [a, p] of u.abilities) abilityUse.set(toID(a), Math.max(abilityUse.get(toID(a)) ?? 0, p));
  const problems = setProblems(set, dex);
  const moveSlots = [0, 1, 2, 3].map((i) => {
    const m = set.moves[i] ? dex.move(set.moves[i]!) : null;
    return `<div class="move-slot">${m ? typeChip(m.type) : '<span class="type t-none">—</span>'}
      <input class="input move-in" data-move="${i}" value="${esc(set.moves[i] ?? '')}" placeholder="Move ${i + 1}" autocomplete="off" aria-label="Move ${i + 1}"></div>`;
  }).join('');
  const mates = usage[0]?.mates ?? [];
  return `<div class="editor">
    <div class="ed-top">
      <div class="ed-portrait">${monIcon(mega?.name ?? species.name)}<div class="pk-types">${(mega?.types ?? species.types).map(typeChip).join('')}</div></div>
      <div class="ed-fields">
        <div class="ed-field"><label class="lbl" for="ed-species">Pokémon</label><input id="ed-species" class="input" value="${esc(species.name)}" autocomplete="off"></div>
        <div class="ed-field"><label class="lbl" for="ed-item">Item</label><input id="ed-item" class="input" value="${esc(set.item)}" placeholder="No item" autocomplete="off"></div>
        <div class="ed-field"><label class="lbl" for="ed-ability">Ability</label><select id="ed-ability" class="input">
          ${species.abilities.map((a) => `<option value="${esc(a)}"${toID(a) === toID(set.ability) ? ' selected' : ''} title="${esc(dex.data.abilities[a] ?? '')}">${esc(a)}${abilityUse.has(toID(a)) ? ` · ${pct(abilityUse.get(toID(a)))}` : ''}</option>`).join('')}
        </select>${mega ? `<div class="hint">As ${esc(mega.name)}: ${esc(mega.ability)}</div>` : ''}</div>
        <div class="ed-field"><label class="lbl" for="ed-nature">Nature</label><select id="ed-nature" class="input">${set.nature ? '' : '<option value="" selected>Pick a nature</option>'}${natureOptions(dex, set.nature)}</select></div>
        <div class="ed-field"><label class="lbl" for="ed-nick">Nickname</label><input id="ed-nick" class="input" value="${esc(set.nickname)}" placeholder="${esc(species.name)}" maxlength="18"></div>
      </div>
      <div class="ed-actions">
        ${usage.length ? '<button class="btn sm" id="ed-top-set">Load top set ▾</button>' : '<span class="hint">No usage data for this Pokémon</span>'}
        <button class="btn sm" id="ed-optimize" title="Find the fewest Stat Points to KO a target or survive its attack">Optimize SPs</button>
        <button class="btn sm ghost danger" id="ed-remove">Remove</button>
      </div>
    </div>
    <div class="ed-bottom">
      <div class="ed-moves"><label class="lbl">Moves <span class="hint">· only moves ${esc(species.name)} can legally have</span></label>${moveSlots}
        ${mates.length ? `<div class="mates"><span class="lbl">Common teammates</span><div class="mate-row">${mates.slice(0, 6).map(([n, p]) => `<span class="mate" title="${esc(n)}: on ${p}% of its teams">${monIcon(n, 'xs')}${esc(n)}</span>`).join('')}</div></div>` : ''}
      </div>
      <div class="ed-stats">${statTable(set, species, dex)}${view.estimated.has(set.species) ? `<p class="hint est-note">${EST_CHIP} Filled in from Smogon usage because the team was published without it. Change any Stat Point to make it your own.</p>` : ''}</div>
    </div>
    ${problems.length ? `<div class="problems">${problems.map((p) => `<div>${esc(p)}</div>`).join('')}</div>` : ''}
  </div>`;
}

function wireEditor(main: HTMLElement, team: Team, sets: PokemonSet[], dex: Dex): void {
  const i = view.slot;
  const set: PokemonSet = sets[i] ?? emptySet();
  const commit = (): void => { sets[i] = set; save(team, sets); };
  const species = dex.species(set.species);

  const speciesIn = qs<HTMLInputElement>('#ed-species', main);
  if (speciesIn) attachPicker(speciesIn, {
    // Species Clause: one of each Pokémon per team, so the ones already on it aren't offered.
    options: () => speciesOptions(dex).filter((o) => {
      const s = dex.species(o.value);
      return s && !sets.some((other, j) => j !== i && dex.species(other.species)?.num === s.num);
    }),
    onPick: (name) => {
      const next = dex.species(name);
      if (!next || next.id === species?.id) return;
      // Keep what still fits the new Pokémon; drop what it can't have.
      set.species = next.name;
      if (!next.abilities.some((a) => toID(a) === toID(set.ability))) {
        // The ability people actually run (Intimidate, not Blaze), else the first one listed.
        const used = dex.usageFor(next).flatMap((u) => u.abilities).sort((a, b) => b[1] - a[1]).map(([a]) => a);
        set.ability = used.find((a) => next.abilities.some((b) => toID(b) === toID(a))) ?? next.abilities[0] ?? '';
      }
      if (set.item && dex.item(set.item)?.mega && !dex.megaFor(next, set.item)) set.item = '';
      set.moves = set.moves.filter((m) => dex.canLearn(next, m));
      set.level ??= 50;
      commit();
    },
  });
  if (!species) { if (!sets[i]) speciesIn?.focus(); return; }

  attachPicker(must<HTMLInputElement>('#ed-item', main), {
    allowEmpty: true,
    // Item Clause: no two Pokémon hold the same item.
    options: () => itemOptions(dex, species).filter((o) => !sets.some((other, j) => j !== i && toID(other.item) === toID(o.value))),
    onPick: (item) => { set.item = item; commit(); },
  });
  main.querySelectorAll<HTMLInputElement>('.move-in').forEach((input) => {
    const slot = Number(input.dataset.move);
    attachPicker(input, {
      allowEmpty: true,
      header: MOVE_HEADER,
      options: () => moveOptions(dex, species, set.moves.filter((_, j) => j !== slot)),
      onPick: (move) => {
        const moves = [...set.moves];
        if (move) moves[slot] = move; else moves.splice(slot, 1);
        set.moves = moves.filter(Boolean).slice(0, 4);
        commit();
      },
    });
  });
  must<HTMLSelectElement>('#ed-ability', main).addEventListener('change', (e) => { set.ability = (e.target as HTMLSelectElement).value; commit(); });
  must<HTMLSelectElement>('#ed-nature', main).addEventListener('change', (e) => { set.nature = (e.target as HTMLSelectElement).value; commit(); });
  must<HTMLInputElement>('#ed-nick', main).addEventListener('change', (e) => {
    const nick = (e.target as HTMLInputElement).value.trim().replace(/[()@]/g, '');
    set.nickname = nick === species.name ? '' : nick;
    commit();
  });
  main.querySelectorAll<HTMLInputElement>('.sp-in').forEach((input) => {
    input.addEventListener('change', () => {
      const k = input.dataset.stat as StatKey;
      const sp: StatTable = statPoints(set)?.sp ?? spOf(set);
      const others = STAT_KEYS.reduce((a, s) => a + (s === k ? 0 : sp[s]), 0);
      const { maxSpPerStat, maxSpTotal } = dex.data.rules;
      const wanted = Math.max(0, Math.floor(Number(input.value) || 0));
      sp[k] = Math.min(wanted, maxSpPerStat, Math.max(0, maxSpTotal - others));
      if (sp[k] < wanted) toast(`Capped at ${sp[k]}: ${maxSpPerStat} per stat, ${maxSpTotal} in total`);
      set.evs = spreadLine(sp);
      clearEstimated(team, [set.species]);
      commit();
    });
  });
  qs('#ed-optimize', main)?.addEventListener('click', () => openSpOptimizer(dex, team, i));
  qs('#ed-remove', main)?.addEventListener('click', () => {
    sets.splice(i, 1);
    view.slot = Math.max(0, Math.min(i, sets.length - 1));
    save(team, sets);
  });
  const apply = (u: Parameters<typeof setFromUsage>[0], spread: number): void => {
    const built = setFromUsage(u, dex, spread);
    built.nickname = set.nickname;
    const clash = sets.findIndex((other, j) => j !== i && built.item && toID(other.item) === toID(built.item));
    if (clash >= 0) { toast(`${sets[clash]!.species} already holds ${built.item}; kept this Pokémon's item.`, true); built.item = set.item; }
    clearEstimated(team, [set.species]);
    sets[i] = built;
    save(team, sets);
  };
  const topBtn = qs('#ed-top-set', main);
  topBtn?.addEventListener('click', () => {
    openMenu(topBtn, dex.usageFor(species).flatMap((u) => [
      { html: `<b>${esc(u.name)}</b>&nbsp;<span class="muted">on ${pct(u.usage)} of teams</span>`, run: () => apply(u, 0) },
      ...u.spreads.slice(0, 3).map(([nature, sp, p], si) => ({
        html: `<span class="menu-sub">${esc(nature)} · ${esc(spreadLine(sp))} <span class="muted">${pct(p)}</span></span>`,
        run: () => apply(u, si),
      })),
    ]));
  });
}

function builderHTML(sets: PokemonSet[], dex: Dex): string {
  view.slot = Math.min(view.slot, sets.length, REGULATION.teamSize - 1);
  const set = sets[view.slot];
  return `${slotsHTML(sets, dex)}
    ${teamProblems(sets, dex).map((p) => `<div class="warn">${esc(p)}</div>`).join('')}
    ${editorHTML(set ?? emptySet(), dex)}`;
}

// ---- The page ---------------------------------------------------------------------------------------------------

export function renderTeamView(main: HTMLElement, team: Team): void {
  installUndoKey();
  // Redrawing the same team (an edit, opening the editor) keeps the page where it was scrolled.
  const scrollTop = view.teamId === team.id ? (main.querySelector('.page')?.scrollTop ?? 0) : 0;
  if (view.teamId !== team.id) Object.assign(view, { teamId: team.id, editing: null, pasteOpen: false, savedAt: 0, undo: [], slot: 0 });
  const reg = teamRegulation(team);
  const dex = currentDex(reg.id);
  if (!dex) loadDex(reg.id).then(() => requestRender()).catch(() => toast(`Could not load the ${reg.label} data; the team builder is unavailable.`, true));
  const mons = teamMons(team);
  // A Pokémon this regulation doesn't allow is still drawn with whichever regulation knows it: load the others too.
  if (dex && mons.some((m) => m.species && !dex.species(m.species))) {
    for (const id of REGULATION_IDS) if (!currentDex(id)) loadDex(id).then(() => requestRender()).catch(() => { /* the spread is shown as pasted */ });
  }
  view.estimated = new Set(team.estimatedSpreads ?? []);
  // The Builder needs the legality data; an empty team starts in Cards, where "Add your first Pokémon" is.
  const mode: Mode = dex && mons.length ? view.mode : 'cards';
  const ruleProblems = dex ? [...teamProblems(mons, dex), ...mons.flatMap((s) => setProblems(s, dex))] : [];
  if (view.editing !== null && !mons[view.editing]) view.editing = null;
  const editing = view.editing;
  const issues = teamIssues(mons, simService.dex());
  const tooMany = mons.length > REGULATION.teamSize ? `<div class="warn">This team has ${mons.length} Pokémon; a team has at most ${REGULATION.teamSize}.</div>` : '';
  // A team with no Pokémon yet can still start from a paste, so the box is open then.
  const pasteOpen = view.pasteOpen;
  const size = REGULATION.teamSize;
  // The places still free after the Add box, so an empty or part-built team shows how much room is left.
  const empties = Array.from({ length: Math.max(0, size - mons.length - 1) }, (_, i) => `<div class="mon-empty" aria-hidden="true">Pokémon ${mons.length + i + 2}</div>`).join('');
  const saved = view.savedAt ? `<span class="saved-note" role="status"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Saved</span>` : '';
  main.innerHTML = `
  ${teamTopbarHTML(team, NAV_BUTTON, extLinksHTML())}
  <div class="page"><div class="page-inner">
    <div class="section"><div class="section-head"><h3>Team</h3>
        <div class="btn-row">
        ${dex?.usage ? '<button class="btn sm" id="top-builds">★ Top builds</button>' : ''}
        ${dex ? '<button class="btn sm" id="top-teams">★ Top teams</button>' : ''}
        ${dex ? '<button class="btn sm" id="speed-tiers">Speed tiers</button>' : ''}
        <div class="seg" role="tablist">
          <button class="seg-btn${mode === 'builder' ? ' on' : ''}" data-mode="builder" role="tab" ${dex && mons.length ? '' : `disabled title="${dex ? 'Add a Pokémon first' : 'Loading…'}"`}>Builder</button>
          <button class="seg-btn${mode === 'cards' ? ' on' : ''}" data-mode="cards" role="tab">Cards</button>
        </div></div></div>
      <div class="section-head">
        <span class="hint">${mode === 'builder' ? `${mons.length} of ${size} · Pick a slot to edit it` : mons.length ? `${mons.length} of ${size} · Click a Pokémon to edit it, or drag to reorder` : `Empty: add up to ${size} Pokémon`}</span><span class="spacer"></span>${saved}
        <button class="btn sm ghost" id="undo-team"${view.undo.length ? '' : ' disabled'} title="Undo the last change (Ctrl+Z)">Undo</button>
        <button class="btn sm" id="toggle-paste" aria-expanded="${pasteOpen}" aria-controls="paste-box">${pasteOpen ? 'Hide paste' : mons.length ? 'Edit as text' : '<span class="d-only">Paste a team instead</span><span class="m-only">Paste instead</span>'}</button></div>
      ${tooMany}
      ${dex?.usageStandIn ? `<p class="hint usage-standin">Usage figures here (Top builds, top sets, teammates, the meta speed list) are ${esc(dex.usageLabel)}'s, standing in: ${esc(dex.label)} has no Smogon usage stats yet (the first month is expected in January 2027).</p>` : ''}
      ${mode === 'builder' && dex ? builderHTML(mons, dex) : `
      ${ruleProblems.length ? `<div class="problems">${ruleProblems.map((w) => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
      <div class="mon-grid">${mons.map((m, i) => monCard(m, i, mons.length, i === editing, issues[i] ?? [])).join('')}${mons.length < size ? addSlot(mons.length) + empties : ''}</div>
      ${mons.length ? '' : '<p class="hint mt-s">Pick a Pokémon, then click its card to set its item, ability, nature, moves and Stat Points.</p>'}
      ${editing !== null ? monEditorHTML(mons[editing]!, issues[editing]) : ''}`}
      ${pasteOpen ? `<div class="paste-box" id="paste-box">
        <div class="paste-head"><label class="me-label" for="team-paste">Showdown paste</label>
          <span class="hint">${mons.length ? 'Updates as you edit the Pokémon above. To change many at once, edit here and press Update team.' : `Paste a whole team in Showdown format, ${PASTE_LINK_HINT}.`}</span>
          <span class="spacer"></span><button class="btn primary sm" id="save-paste">Update team</button></div>
        <textarea class="paste" id="team-paste" data-team-paste placeholder="Paste your team in Showdown format, ${PASTE_LINK_HINT}">${esc(team.paste)}</textarea>
        ${topTeamsButton('#team-paste')}</div>` : ''}
    </div>
    <div class="section"><div class="section-head"><h3>Gameplans</h3>
      <button class="btn primary sm" data-act="new-plan" data-team="${esc(team.id)}"${mons.length ? '' : ' disabled title="Add your Pokémon first"'}>New gameplan</button></div>
      ${team.plans.length ? `<div class="plan-list">${team.plans.map((p) => {
        const turns = countPlanTurns(p);
        const tabs = p.tabs.length;
        return `<div class="plan-card" data-act="open-plan" data-team="${esc(team.id)}" data-plan="${esc(p.id)}" tabindex="0" role="button">
          <span class="nm">${esc(p.name)}</span>
          <span class="icon-row">${oppMons(p).map((m) => monIcon(m.species, 'sm')).join('')}</span>
          <span class="muted">${tabs > 1 ? `${tabs} tabs · ` : ''}${turns} turn${turns === 1 ? '' : 's'}</span></div>`;
      }).join('')}</div>` : `<p class="hint">${mons.length ? 'No gameplans yet. Create one for each opponent team you want to prepare for.' : 'Add your Pokémon first: a gameplan picks its leads and backs from them.'}</p>`}
    </div></div></div>`;
  applyDynamicStyles(main);
  const page = main.querySelector('.page');
  if (page && scrollTop) page.scrollTop = scrollTop;

  // The names behind suggestions, types and checks load in the background; redraw once they are in.
  if (!simService.dex()) simService.ready().then(() => { if (store.team?.id === team.id && !store.plan) redrawKeepingFocus(); }).catch(() => {});

  must<HTMLInputElement>('#team-name').addEventListener('input', (e) => {
    team.name = (e.target as HTMLInputElement).value;
    store.persist();
    renderNav();
  });

  const regButton = document.getElementById('team-reg');
  regButton?.addEventListener('click', () => {
    const inferred = regulationOfPaste(team.paste) ?? regulationOfSets(mons);
    const pick = (id: (typeof REGULATION_IDS)[number] | null): void => {
      setRegulation(team, id);
      store.persist();
      requestRender();
      toast(`${team.name || 'This team'} now uses ${teamRegulation(team).label}${id ? '' : ' (automatic)'}.`);
    };
    openMenu(regButton, [
      ...REGULATION_IDS.map((id) => ({ label: `${REGULATIONS[id].label}${team.regulation === id ? ' ✓' : ''}`, run: () => pick(id) })),
      '-' as const,
      { label: `Automatic: ${REGULATIONS[inferred].label}, from ${regulationOfPaste(team.paste) ? "the paste's format" : 'the Pokémon on it'}${team.regulation ? '' : ' ✓'}`, run: () => pick(null) },
    ]);
  });
  main.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    view.mode = b.dataset.mode === 'cards' ? 'cards' : 'builder';
    requestRender();
  }));
  // The Builder's slot buttons (the Cards grid has its own data-slot wrappers, wired below for dragging).
  main.querySelectorAll<HTMLElement>('.slots [data-slot]').forEach((b) => b.addEventListener('click', () => {
    view.slot = Number(b.dataset.slot);
    requestRender();
  }));
  qs('#top-builds', main)?.addEventListener('click', () => {
    if (!dex) return;
    const sets = teamMons(team);
    openTopBuilds(dex, sets, view.slot, (built, replace) => {
      const at = replace ?? sets.length;
      sets[at] = built;
      view.slot = at;
      view.mode = 'builder';
      save(team, sets);
      toast(replace !== null ? `${built.species} replaced slot ${replace + 1}` : `${built.species} added`);
    });
  });
  qs('#speed-tiers', main)?.addEventListener('click', () => { if (dex) openSpeedTiers(dex, teamMons(team)); });
  qs('#top-teams', main)?.addEventListener('click', () => {
    if (!dex) return;
    openTopTeams(dex, [
      {
        label: 'Use as my team', cls: 'primary',
        run: (built, label, estimated) => {
          setEstimated(team, estimated);
          Object.assign(view, { slot: 0, mode: 'builder', editing: null });
          change(team, () => { team.paste = writeTeam(built); });
          requestRender();
          toast(`Team replaced with ${label}.${estimated.length ? ` ${estimatedToast(estimated)}` : ''}`);
        },
      },
      { label: 'Plan against this team', run: (built, label) => createPlanFrom(team, label, writeTeam(built)) },
    ]);
  });
  if (mode === 'builder' && dex) wireEditor(main, team, mons, dex);

  main.querySelectorAll<HTMLButtonElement>('[data-mon-edit]').forEach((card) => {
    const i = Number(card.dataset.monEdit);
    card.addEventListener('click', () => {
      view.editing = view.editing === i ? null : i;
      requestRender();
      if (view.editing === null) document.getElementById(`mon-card-${i}`)?.focus();
      else document.getElementById('mon-editor')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    card.addEventListener('keydown', (e) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); reorder(team, i, i - 1); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); reorder(team, i, i + 1); }
    });
  });

  main.querySelectorAll<HTMLButtonElement>('[data-mon-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const i = Number(btn.dataset.monMenu);
    const full = mons.length >= REGULATION.teamSize;
    openMenu(btn, [
      { label: view.editing === i ? 'Close editor' : 'Edit', run: () => { view.editing = view.editing === i ? null : i; requestRender(); } },
      ...(i > 0 ? [{ label: 'Move earlier', run: () => reorder(team, i, i - 1, null) }] : []),
      ...(i < mons.length - 1 ? [{ label: 'Move later', run: () => reorder(team, i, i + 1, null) }] : []),
      ...(full ? [] : [{ label: 'Duplicate', run: () => { change(team, () => { team.paste = duplicateMon(team.paste, i); }); view.editing = i + 1; requestRender(); } }]),
      '-',
      { label: 'Remove from team', cls: 'danger', run: () => { void removeMember(team, i); } },
    ]);
  }));

  // Phones: the arrows on each card move it up or down.
  main.querySelectorAll<HTMLButtonElement>('[data-mon-move]').forEach((btn) => btn.addEventListener('click', () => {
    const i = Number(btn.dataset.monMove);
    const up = btn.dataset.dir === 'up';
    reorder(team, i, up ? i - 1 : i + 1, up ? 'up' : 'down');
  }));

  // Drag a card onto another to move it there.
  let dragFrom: number | null = null;
  main.querySelectorAll<HTMLElement>('.mon-slot').forEach((slot) => {
    const i = Number(slot.dataset.slot);
    slot.addEventListener('dragstart', (e) => {
      dragFrom = i;
      slot.classList.add('dragging');
      e.dataTransfer?.setData('text/plain', String(i));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    slot.addEventListener('dragend', () => { dragFrom = null; main.querySelectorAll('.mon-slot').forEach((s) => s.classList.remove('dragging', 'drop-target')); });
    slot.addEventListener('dragover', (e) => {
      if (dragFrom === null || dragFrom === i) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      slot.classList.add('drop-target');
    });
    slot.addEventListener('dragleave', () => slot.classList.remove('drop-target'));
    slot.addEventListener('drop', (e) => {
      e.preventDefault();
      if (dragFrom !== null && dragFrom !== i) reorder(team, dragFrom, i, null);
      dragFrom = null;
    });
  });

  const addInput = document.getElementById('add-mon');
  const addList = document.getElementById('add-mon-list');
  if (addInput instanceof HTMLInputElement && addList) {
    bindCombobox(addInput, addList, {
      onBlur: 'option',
      options: (query) => {
        const dex = simService.dex();
        return dex ? search(dex.species, query, (s) => s.name).map((s) => ({ value: s.name, sub: s.types.join(' / ') })) : null;
      },
      load: () => simService.ready(),
      pick: (species) => {
        const ability = simService.dex()?.findSpecies(species)?.abilities[0] ?? '';
        change(team, () => { team.paste = addMon(team.paste, blankMon(species, ability)); });
        view.editing = teamMons(team).length - 1;
        // Straight on to its item; the new card opens in the editor.
        setTimeout(() => redrawKeepingFocus('mf-item'), 0);
      },
      escape: () => addInput.blur(),
    });
  }

  if (mode === 'cards' && editing !== null) {
    const commit = (edit: MonEdit): void => {
      void (async () => {
        const current = teamMons(team);
        if (!current[editing]) return;
        const next = structuredClone(current);
        edit(next[editing]!);
        const updatePlans = await confirmPlanImpact(team, current, next);
        if (!updatePlans) { redrawKeepingFocus(); return; }
        change(team, () => {
          team.paste = editMon(team.paste, editing, edit);
          updatePlans();
        });
        // After the browser has moved focus (Tab out of a field commits it), so the redraw keeps it where it went.
        setTimeout(redrawKeepingFocus, 0);
      })();
    };
    const close = (): void => {
      view.editing = null;
      requestRender();
      document.getElementById(`mon-card-${editing}`)?.focus();
    };
    bindMonEditor(main, mons[editing]!, commit, close);
  }

  document.getElementById('undo-team')?.addEventListener('click', () => undo(team));

  document.getElementById('toggle-paste')?.addEventListener('click', () => {
    view.pasteOpen = !pasteOpen;
    requestRender();
    document.getElementById('toggle-paste')?.focus();
    if (view.pasteOpen) document.getElementById('paste-box')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  document.getElementById('save-paste')?.addEventListener('click', () => void (async () => {
    const box = must<HTMLTextAreaElement>('#team-paste');
    const paste = box.value;
    if (paste === team.paste) { toast('No changes in the paste'); return; }
    // Same check as an edit in the cards; Cancel leaves the typed paste in the box to fix.
    const updatePlans = await confirmPlanImpact(team, teamMons(team), parseShowdown(paste));
    if (!updatePlans) return;
    const estimated = boxEstimates(box);
    const parsed = change(team, () => { team.paste = paste; setEstimated(team, estimated); updatePlans(); });
    requestRender();
    const issues = dex ? [...teamProblems(parsed, dex), ...parsed.flatMap((s) => setProblems(s, dex))] : [];
    toast(issues.length ? `Team updated, with ${issues.length} rule problem${issues.length === 1 ? '' : 's'}` : 'Team updated', issues.length > 0);
    teamWarnings(parsed).forEach((w) => toast(w, true));
  })());
}
