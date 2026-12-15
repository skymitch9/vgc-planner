/**
 * The Speed panel: the team being edited in turn order, at each member's real Level 50 Speed (and its Mega's), mixed
 * with the format's top 30 / 60 / 100 used Pokémon on their most common sets — plus an extra row where the meta often
 * runs a Choice Scarf or a Speed ability (Unburden, Swift Swim…). Controls per side (Tailwind, stage −6…+6,
 * paralysis), Trick Room and weather. Each meta row shows its usage rank, nature, Speed SP, ability, item and final
 * Speed; ties are marked. Click one of your rows to colour what it outspeeds.
 *
 * A second view, "Benchmarks", lists the same Pokémon at Min / Max / Max+ (0 SP neutral, 32 SP neutral, 32 SP +Spe).
 *
 * One panel, mounted twice: inline in the team view's "Speed" section ({@link mountSpeedPanel}) and in the dialog the
 * "Speed tiers" button opens ({@link openSpeedTiers}). The controls live in module state, so they survive the team
 * view redrawing on every edit.
 */
import type { Dex } from '../domain/dex.ts';
import type { MetaRow, SideField, SpeedField, SpeedRow, Weather } from '../domain/speed-tiers.ts';
import {
  NO_FIELD, SCARF_ROW_MIN, SPEED_ABILITY_ROW_MIN, STAGE_MAX, STAGE_MIN, WEATHERS, filterMeta, matchup, metaEntries, metaMatchup,
  metaSpeedEntries, metaSpeedList, speedTiers, spreadLabel, teamEntries,
} from '../domain/speed-tiers.ts';
import type { PokemonSet } from '../domain/types.ts';
import { esc } from './dom.ts';
import { monIcon } from './icons.ts';
import { usageCreditHTML, usageSourceText } from './usage-source.ts';

/** Top-N choices; the first is the default. */
export const SPEED_SIZES = [30, 60, 100] as const;

type View = 'sets' | 'bench';
type Side = 'mine' | 'theirs';

interface PanelState {
  field: SpeedField;
  size: number;
  view: View;
  query: string;
  picked: string | null;
}

/** Shared by the inline panel and the dialog, and kept across redraws of the team view. */
const state: PanelState = {
  field: { ...NO_FIELD, mine: { ...NO_FIELD.mine }, theirs: { ...NO_FIELD.theirs } },
  size: SPEED_SIZES[0],
  view: 'sets',
  query: '',
  picked: null,
};

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
const stageOptions = (current: number): string => Array.from({ length: STAGE_MAX - STAGE_MIN + 1 }, (_, i) => STAGE_MAX - i)
  .map((n) => `<option value="${n}"${n === current ? ' selected' : ''}>${signed(n)}</option>`).join('');

function sideControls(side: Side, f: SideField): string {
  const who = side === 'mine' ? 'Yours' : 'Theirs';
  return `<span class="st-side"><b>${who}</b>
    <label><input type="checkbox" data-side="${side}" data-k="tailwind"${f.tailwind ? ' checked' : ''}> Tailwind</label>
    <label>Speed <select class="input sm" data-side="${side}" data-k="stage" aria-label="${who}: Speed stage">${stageOptions(f.stage)}</select></label>
    <label><input type="checkbox" data-side="${side}" data-k="paralyzed"${f.paralyzed ? ' checked' : ''}> Paralyzed</label></span>`;
}

/**
 * Draws the Speed panel into `host` and wires it. Call again after the team changes (the team view does, on redraw);
 * the controls keep their state.
 */
export function mountSpeedPanel(host: HTMLElement, dex: Dex, team: readonly PokemonSet[]): void {
  const s = state;
  const usage = dex.usage;
  const mine = teamEntries(team, dex);
  const f = s.field;
  host.innerHTML = `<div class="sp-panel">
    <div class="st-toggles">
      ${usage ? `<label>View <select class="input sm" data-c="view"><option value="sets"${s.view === 'sets' ? ' selected' : ''}>Common sets</option><option value="bench"${s.view === 'bench' ? ' selected' : ''}>Benchmarks (Min / Max / Max+)</option></select></label>
      <label>Top <select class="input sm" data-c="size">${SPEED_SIZES.map((n) => `<option value="${n}"${n === s.size ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      <label><input type="checkbox" data-c="trickRoom"${f.trickRoom ? ' checked' : ''}> Trick Room</label>
      <label>Weather <select class="input sm" data-c="weather"><option value="">None</option>${WEATHERS.map((w) => `<option value="${w}"${f.weather === w ? ' selected' : ''}>${w}</option>`).join('')}</select></label>
      ${usage ? `<input class="input sm st-filter" data-c="query" type="search" placeholder="Filter by name" aria-label="Filter Pokémon by name" value="${esc(s.query)}">` : ''}
    </div>
    <div class="st-toggles mt-s">${sideControls('mine', f.mine)}${sideControls('theirs', f.theirs)}<span class="hint">Icy Wind or Electroweb: their Speed −1.</span></div>
    <p class="hint mt-s" data-sp="intro"></p>
    <div class="st-list sp-list" data-sp="list"></div>
    <p class="hint mt-s" data-sp="summary" role="status"></p>
    ${usage?.source ? `<p class="hint">${usageCreditHTML(dex)}</p>` : ''}
  </div>`;
  const list = host.querySelector<HTMLElement>('[data-sp="list"]')!;
  const summary = host.querySelector<HTMLElement>('[data-sp="summary"]')!;
  const intro = host.querySelector<HTMLElement>('[data-sp="intro"]')!;
  const source = usage ? usageSourceText(dex) : '';
  const usageCell = (r: { usage: number | null; rank: number | null }): string =>
    (dex.usageByRank ? (r.rank ? `#${r.rank}` : '') : r.usage !== null ? `${r.usage.toFixed(1)}%` : '');

  const introText = (): string => {
    if (!usage) return 'Level 50 Speed from each paste’s nature and Stat Points (no usage data for this regulation, so no meta rows).';
    if (s.view === 'bench') {
      return `The ${s.size} most used Pokémon (${source}) at Level 50: Min is 0 Speed SP with a neutral nature, Max is 32 SP neutral, Max+ is 32 SP with a +Speed nature. Placed by Max+ (by Min under Trick Room), your team mixed in. Their side’s Tailwind, stage and paralysis apply; abilities and items don’t.`;
    }
    return `Level 50 Speed, in turn order: your team from its paste, and the ${s.size} most used Pokémon (${source}) on their most common set. `
      + `Extra rows: Choice Scarf where at least ${SCARF_ROW_MIN}% run it, and Speed abilities (Unburden, Swift Swim, Chlorophyll, Sand Rush, Slush Rush) at ${SPEED_ABILITY_ROW_MIN}% or more; a weather ability’s row shows in its weather, and Unburden rows assume the item is gone.`
      + (dex.usageByRank ? ' Usage is the source’s rank (#1 is the most used); it publishes no percentages.' : '');
  };

  /** Against the picked team row: does this Speed move first (win), tie, or move after (lose)? */
  const versus = (me: number | null, speed: number): string => {
    if (me === null) return '';
    const diff = f.trickRoom ? speed - me : me - speed;
    return diff > 0 ? ' st-win' : diff === 0 ? ' st-even' : ' st-lose';
  };

  const drawSets = (): void => {
    const all = speedTiers([...mine, ...(usage ? metaSpeedEntries(dex, s.size) : [])], f);
    const rows = filterMeta(all, s.query);
    const me = all.find((r) => r.key === s.picked && r.mine) ?? null;
    const row = (r: SpeedRow): string => {
      const tags = [
        r.mine ? '<span class="chip st-tag">Your team</span>' : '',
        r.tag ? `<span class="chip st-tag sp-extra">${esc(r.tag)}</span>` : '',
        r.tie ? '<span class="chip st-tag tie">Tie</span>' : '',
      ].join(' ');
      const item = r.unburden ? `${r.item ? `${esc(r.item)} ` : ''}<span class="hint">(gone)</span>` : esc(r.item);
      return `<div class="st-row sp-row${r.mine ? ' mine' : ''}${s.picked === r.key ? ' picked' : ''}"${r.mine ? ` data-key="${esc(r.key)}" role="button" tabindex="0"` : ''}>
        <span class="st-spe${r.mine ? '' : versus(me?.effective ?? null, r.effective)}">${r.effective}${r.effective !== r.speed ? `<span class="hint"> (${r.speed})</span>` : ''}</span>
        ${monIcon(r.name, 'sm')}<span class="st-name"><b>${esc(r.name)}</b> ${tags}</span>
        <span class="st-use hint">${r.mine ? '' : usageCell(r)}</span>
        <span class="st-spread">${esc(spreadLabel(r.nature, r.speSp))}</span>
        <span class="st-spread sp-ability">${esc(r.ability)}</span>
        <span class="st-spread sp-item">${item}</span></div>`;
    };
    const head = `<div class="st-row sp-row st-head hint"><span class="st-spe">Speed</span><span></span><span class="st-name">Pokémon</span><span class="st-use">${dex.usageByRank ? 'Rank' : 'Usage'}</span><span class="st-spread">Nature · SP</span><span class="st-spread sp-ability">Ability</span><span class="st-spread sp-item">Item</span></div>`;
    list.innerHTML = rows.length ? head + rows.map(row).join('') : `<p class="hint">${mine.length ? 'No Pokémon match.' : 'No Pokémon on this team yet.'}</p>`;
    if (me) {
      const m = matchup(all, me.key, f.trickRoom);
      summary.textContent = `${me.name}${me.tag ? ` (${me.tag})` : ''} at ${me.effective}: ${f.trickRoom ? 'moves before' : 'outspeeds'} ${m.outspeeds} · ties ${m.ties} · ${f.trickRoom ? 'moves after' : 'slower than'} ${m.slower} of the listed meta rows.`;
    } else summary.textContent = `${f.trickRoom ? 'Trick Room: slowest moves first. ' : ''}Click one of your Pokémon to compare it.`;
  };

  const drawBench = (): void => {
    const all = metaSpeedList(mine, metaEntries(dex, s.size), f);
    const rows = filterMeta(all, s.query);
    const me = all.find((r) => r.key === s.picked && r.mine) ?? null;
    const cell = (v: number, cls: string): string => `<span class="st-spe ${cls}${versus(me?.min ?? null, v)}">${v}</span>`;
    const row = (r: MetaRow): string => (r.mine
      ? `<div class="st-row st-meta mine${s.picked === r.key ? ' picked' : ''}" data-key="${esc(r.key)}" role="button" tabindex="0">
        <span class="st-use"></span>${monIcon(r.name, 'sm')}<span class="st-name"><b>${esc(r.name)}</b> <span class="chip st-tag">Your team</span></span>
        <span class="st-spe st-mine-spe">${r.min}</span><span class="st-spread st-common">${esc(r.spread)}</span></div>`
      : `<div class="st-row st-meta">
        <span class="st-use hint">${usageCell(r)}</span>${monIcon(r.name, 'sm')}<span class="st-name"><b>${esc(r.name)}</b></span>
        ${cell(r.min, 'st-min')}${cell(r.max, 'st-max')}${cell(r.maxPlus, 'st-maxp')}<span class="st-spread st-common"></span></div>`);
    const head = `<div class="st-row st-meta st-head hint"><span class="st-use">${dex.usageByRank ? 'Rank' : 'Usage'}</span><span></span><span class="st-name">Pokémon</span><span class="st-spe">Min</span><span class="st-spe">Max</span><span class="st-spe">Max+</span><span class="st-spread st-common"></span></div>`;
    list.innerHTML = rows.length ? head + rows.map(row).join('') : '<p class="hint">No Pokémon match.</p>';
    if (me) {
      const m = metaMatchup(all, me.key, f.trickRoom);
      summary.textContent = `${me.name} (${me.min}) ${f.trickRoom ? 'moves before' : 'outspeeds'} ${m.min} at Min · ${m.max} at Max · ${m.maxPlus} at Max+ of the ${m.of} listed.`;
    } else summary.textContent = `${f.trickRoom ? 'Trick Room: slowest moves first. ' : ''}Click one of your Pokémon to colour what it outspeeds.`;
  };

  const draw = (): void => {
    intro.innerHTML = introText();
    if (s.view === 'bench' && usage) drawBench();
    else drawSets();
  };

  host.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-side]').forEach((el) => el.addEventListener('change', () => {
    const side = f[el.dataset.side === 'theirs' ? 'theirs' : 'mine'];
    const key = el.dataset.k;
    if (key === 'stage') side.stage = Number(el.value) || 0;
    else if (key === 'tailwind' || key === 'paralyzed') side[key] = (el as HTMLInputElement).checked;
    draw();
  }));
  host.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-c]').forEach((el) => {
    const key = el.dataset.c;
    el.addEventListener(key === 'query' ? 'input' : 'change', () => {
      if (key === 'view') s.view = el.value === 'bench' ? 'bench' : 'sets';
      else if (key === 'size') s.size = Number(el.value) || SPEED_SIZES[0];
      else if (key === 'trickRoom') f.trickRoom = (el as HTMLInputElement).checked;
      else if (key === 'weather') f.weather = (WEATHERS as readonly string[]).includes(el.value) ? el.value as Weather : null;
      else if (key === 'query') s.query = el.value;
      draw();
    });
  });
  const pick = (key: string | undefined): void => { if (key) { s.picked = s.picked === key ? null : key; draw(); } };
  list.addEventListener('click', (e) => pick((e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key));
  list.addEventListener('keydown', (e) => {
    const key = (e.target as HTMLElement).dataset.key;
    if ((e.key === 'Enter' || e.key === ' ') && key) { e.preventDefault(); pick(key); }
  });
  draw();
}

/**
 * The same panel in a dialog (the team view's "Speed tiers" button). `onClose` lets an inline copy redraw with the
 * controls as the dialog left them.
 */
export function openSpeedTiers(dex: Dex, team: readonly PokemonSet[], onClose?: () => void): void {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-label="Speed">
    <div class="modal-head"><h2>Speed · ${esc(dex.label)}</h2></div>
    <div class="modal-body" id="st-body"></div>
    <div class="modal-foot"><button class="btn" id="st-close">Close</button></div></div>`;
  document.body.appendChild(overlay);
  mountSpeedPanel(overlay.querySelector<HTMLElement>('#st-body')!, dex, team);
  const close = (): void => { overlay.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('#st-close')!.addEventListener('click', close);
}
