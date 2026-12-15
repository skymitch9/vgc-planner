/**
 * "Meta calc": a dialog from the team page that calcs one of the team's Pokémon (or a pasted set) and one move
 * against every Pokémon of the format's meta at once, or the other way round (each meta Pokémon's best move into it).
 * A sortable table with the damage range and a KO ruler per meta set, and a summary line. Read-only: it changes
 * nothing. The numbers come from src/domain/meta-calc.ts through the same calculator as turn results.
 */
import type { Dex } from '../domain/dex.ts';
import { toID } from '../domain/dex.ts';
import type { MetaField, MetaRow, SortKey } from '../domain/meta-calc.ts';
import {
  META_SIZES, MAX_RULER_HITS, leftOut, metaCalc, metaSets, metaThreats, rulerLabel, sortRows, spreadNote, summarize, summaryLine,
} from '../domain/meta-calc.ts';
import type { RegulationId } from '../domain/regulation.ts';
import { REGULATIONS, REGULATION_IDS } from '../domain/regulation.ts';
import { parseShowdown } from '../domain/showdown.ts';
import type { PokemonSet } from '../domain/types.ts';
import { currentDex, loadDex } from '../infra/dex-loader.ts';
import { simService } from '../state/instance.ts';
import { MOVE_HEADER, moveOptions } from './builder-html.ts';
import { ignoredItems, ignoredItemsMetaNote } from './calc-gaps.ts';
import { applyDynamicStyles, esc, must } from './dom.ts';
import { monIcon } from './icons.ts';
import { usageCreditHTML, usageFigure, usageSourceText } from './usage-source.ts';
import { attachPicker } from './picker.ts';
import { FIELD_CHECKS, TERRAINS, WEATHERS, damaging } from './sp-optimizer.ts';

type Direction = 'out' | 'in';

const STAGES = [-2, -1, 0, 1, 2] as const;
const stageText = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

/** Ruler colour class: sure OHKO, OHKO on a roll, sure 2HKO, slower, no effect. */
function rulerClass(r: MetaRow): string {
  const k = r.ruler;
  if (!k) return 'mc-none';
  if (k.immune) return 'mc-immune';
  if (k.sure === 1) return 'mc-ohko';
  if (k.hits === 1) return 'mc-chance';
  if (k.sure === 2 || k.hits === 2) return 'mc-2hko';
  return 'mc-slow';
}

/**
 * Opens the dialog. `team` is the team's Pokémon, `slot` the one picked first, `reg` the team's regulation (the meta
 * shown first; the dialog can switch).
 */
export function openMetaCalc(team: readonly PokemonSet[], slot: number, reg: RegulationId): void {
  const state = {
    reg,
    dir: 'out' as Direction,
    source: team[slot] ? `team:${slot}` : team.length ? 'team:0' : 'paste',
    pasted: '',
    move: '',
    size: META_SIZES[0] as number,
    asMega: true,
    field: { spreadBothTargets: true, ownField: true } as MetaField,
    sort: 'ruler' as SortKey,
    desc: false,
    query: '',
  };
  let rows: MetaRow[] = [];
  let runId = 0;

  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="modal wide spo mc" role="dialog" aria-modal="true" aria-label="Meta calc">
    <div class="modal-head"><h2>Meta calc</h2>
      <p id="mc-intro"></p>
      <div class="spo-row mt-s"><div class="seg" role="tablist">
        <button class="seg-btn on" data-mc-dir="out" role="tab">My Pokémon attacks the meta</button>
        <button class="seg-btn" data-mc-dir="in" role="tab">The meta attacks my Pokémon</button></div></div></div>
    <div class="modal-body">
      <div class="spo-grid">
        <div><label class="lbl" for="mc-src">My Pokémon</label>
          <select id="mc-src" class="input">
            ${team.map((m, i) => `<option value="team:${i}"${state.source === `team:${i}` ? ' selected' : ''}>${esc(m.species)}${m.item ? ` @ ${esc(m.item)}` : ''}</option>`).join('')}
            <option value="paste"${state.source === 'paste' ? ' selected' : ''}>Paste a set…</option>
          </select></div>
        <div data-mc-out><label class="lbl" for="mc-move">Move</label><input id="mc-move" class="input" placeholder="Pick a move…" autocomplete="off"></div>
        <div><label class="lbl" for="mc-reg">Meta</label><select id="mc-reg" class="input">
          ${REGULATION_IDS.map((id) => `<option value="${id}"${id === state.reg ? ' selected' : ''}>${esc(REGULATIONS[id].label)}</option>`).join('')}</select></div>
        <div><label class="lbl" for="mc-size">Most used</label><select id="mc-size" class="input">
          ${META_SIZES.map((n) => `<option value="${n}"${n === state.size ? ' selected' : ''}>Top ${n}</option>`).join('')}</select></div>
        <div><label class="lbl" for="mc-weather">Weather</label><select id="mc-weather" class="input"><option value="">None</option>${WEATHERS.map((w) => `<option>${w}</option>`).join('')}</select></div>
        <div><label class="lbl" for="mc-terrain">Terrain</label><select id="mc-terrain" class="input"><option value="">None</option>${TERRAINS.map((t) => `<option>${t}</option>`).join('')}</select></div>
        <div><label class="lbl" for="mc-atk-stage" title="On the stat the attack uses (Atk, SpA; Def for Body Press)">Attacker’s stage</label><select id="mc-atk-stage" class="input">
          ${STAGES.map((n) => `<option value="${n}"${n === 0 ? ' selected' : ''}>${stageText(n)}</option>`).join('')}</select></div>
        <div><label class="lbl" for="mc-def-stage" title="On the stat the attack hits (Def or SpD)">Defender’s stage</label><select id="mc-def-stage" class="input">
          ${STAGES.map((n) => `<option value="${n}"${n === 0 ? ' selected' : ''}>${stageText(n)}</option>`).join('')}</select></div>
      </div>
      <div data-mc-paste><label class="lbl" for="mc-paste">My Pokémon’s set (Showdown format)</label>
        <textarea id="mc-paste" class="paste spo-paste" placeholder="Paste one Pokémon, e.g.&#10;Garchomp @ Life Orb&#10;Ability: Rough Skin&#10;EVs: 2 HP / 32 Atk / 32 Spe&#10;Jolly Nature&#10;- Earthquake"></textarea></div>
      <div class="spo-checks">
        <label class="oc-check" title="A Pokémon holding its Mega Stone is calculated as its Mega"><input type="checkbox" id="mc-mega" checked> My Mega as Mega</label>
        <label class="oc-check" title="With Weather / Terrain on None, a meta Pokémon's Drought, Drizzle, Sand Stream, Snow Warning or Surge sets it (a Mega's ability counts), else my Pokémon's"><input type="checkbox" data-mc-field="ownField" checked> Their own weather / terrain</label>
        <label class="oc-check" title="The attacker is at −1 Atk: only moves that use Attack lose power"><input type="checkbox" data-mc-field="intimidate"> Intimidate on the attacker</label>
        ${FIELD_CHECKS.map(([key, label, title]) => `<label class="oc-check" title="${esc(title)}"><input type="checkbox" data-mc-field="${key}"${state.field[key] ? ' checked' : ''}> ${esc(label)}</label>`).join('')}
        <input class="input sm st-filter" id="mc-filter" type="search" placeholder="Filter by name" aria-label="Filter the meta by name">
      </div>
      <div id="mc-notes"></div><div id="mc-table" class="mc-table" aria-live="polite"><p class="hint">Loading the calculator…</p></div></div>
    <div class="modal-foot"><span class="mc-summary" id="mc-summary"></span><button class="btn" id="mc-close">Close</button></div></div>`;
  document.body.appendChild(overlay);

  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
  const close = (): void => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  must('#mc-close', overlay).addEventListener('click', close);

  const table = must('#mc-table', overlay);
  const notes = must('#mc-notes', overlay);
  const summaryEl = must('#mc-summary', overlay);
  const moveInput = must<HTMLInputElement>('#mc-move', overlay);

  const dexNow = (): Dex | null => currentDex(state.reg);
  /** My Pokémon's set, or a sentence saying what is missing. */
  const mine = (): PokemonSet | string => {
    if (state.source.startsWith('team:')) return team[Number(state.source.slice(5))] ?? 'Pick a Pokémon.';
    return parseShowdown(state.pasted)[0] ?? 'Paste your Pokémon’s set first.';
  };
  const defaultMove = (): void => {
    const m = mine();
    const dex = dexNow();
    state.move = typeof m === 'string' || !dex ? '' : damaging(dex, m.moves)[0] ?? '';
    moveInput.value = state.move;
  };

  const intro = (dex: Dex | null): string => {
    const usage = dex?.usage;
    const source = usage ? usageSourceText(dex) : 'usage stats';
    return `Every one of the ${state.size} most used Pokémon (${source}), each as its most common build: top item or Mega Stone, ability, moves and most common spread. `
      + (state.dir === 'out'
        ? 'One move from your Pokémon into each of them; the ruler is the fewest hits that can KO, with the chance.'
        : 'Each one’s most damaging move into your Pokémon; the ruler is the fewest hits that can KO it, with the chance.')
      + ` Each hit is its own roll; Focus Sash and Sturdy hold the first hit. Not counted between hits: Leftovers, Sitrus Berry, Multiscale wearing off, crits.`
      + (usage?.source ? ` ${usageCreditHTML(dex)}.` : '');
  };

  const sync = (): void => {
    overlay.querySelectorAll<HTMLElement>('[data-mc-out]').forEach((el) => { el.hidden = state.dir !== 'out'; });
    overlay.querySelectorAll<HTMLElement>('[data-mc-paste]').forEach((el) => { el.hidden = state.source !== 'paste'; });
    overlay.querySelectorAll<HTMLButtonElement>('[data-mc-dir]').forEach((b) => b.classList.toggle('on', b.dataset.mcDir === state.dir));
    must('#mc-intro', overlay).innerHTML = intro(dexNow());
  };

  const head = (key: SortKey, label: string, cls: string): string => {
    const on = state.sort === key;
    const arrow = on ? (state.desc ? ' ▲' : ' ▼') : '';
    return `<button class="mc-sort ${cls}${on ? ' on' : ''}" data-mc-sort="${key}" title="Sort by this column; click again to reverse">${esc(label)}${arrow}</button>`;
  };

  const draw = (): void => {
    const q = toID(state.query);
    const shown = sortRows(rows, state.sort, state.desc).filter((r) => !q || toID(r.name).includes(q));
    const known = (item: string): boolean => simService.calcHasItem(item);
    const me = mine();
    const ignored = ignoredItems([...(typeof me === 'string' ? [] : [me]), ...rows.map((r) => r.set)], known);
    notes.innerHTML = ignoredItemsMetaNote(ignored);
    const inDir = state.dir === 'in';
    table.innerHTML = `<div class="mc-row mc-head${inDir ? ' mc-in' : ''}">${head('usage', 'Usage', 'mc-use')}<span></span>${head('name', inDir ? 'Attacker' : 'Defender', 'mc-name')}${inDir ? '<span class="mc-move hint">Best move</span>' : ''}${head('damage', 'Damage', 'mc-dmg')}${head('ruler', 'KO ruler', 'mc-ruler')}<span class="mc-spread hint">Its build</span></div>`
      + (shown.map((r) => {
        const bad = r.set.item && !known(r.set.item) ? ` <span class="gap-chip" title="The calculator doesn't have this item for Champions yet: calculated as if it were not held">item ignored</span>` : '';
        const lo = Math.min(100, r.pct[0]);
        const hi = Math.min(100, r.pct[1]);
        const k = r.ruler;
        const sure = k && !k.immune && k.chance < 1 ? (k.sure ? `sure ${k.sure === 1 ? 'OHKO' : `${k.sure}HKO`}` : `not sure in ${MAX_RULER_HITS}`) : '';
        return `<div class="mc-row${inDir ? ' mc-in' : ''}">
          <span class="mc-use hint">${esc(dexNow()?.usageByRank ? usageFigure(dexNow()!, r) : `${r.usage.toFixed(1)}%`)}</span>${monIcon(r.name, 'sm')}
          <span class="mc-name"><b>${esc(r.name)}</b>${r.set.item ? ` <span class="hint">@ ${esc(r.set.item)}</span>` : ''}${bad}</span>
          ${inDir ? `<span class="mc-move">${esc(r.move || '—')}</span>` : ''}
          ${r.error
            ? `<span class="mc-dmg mc-err" title="${esc(r.error)}">${r.statusOnly ? 'status moves only' : 'no calc data'}</span><span class="mc-ruler mc-none">—</span>`
            : `<span class="mc-dmg"><span class="mc-pct">${r.pct[0]}–${r.pct[1]}%</span><span class="mc-bar" aria-hidden="true"><span class="mc-lo" data-w="${lo}"></span><span class="mc-hi" data-w="${Math.max(0, hi - lo)}"></span></span></span>
              <span class="mc-ruler ${rulerClass(r)}"><b>${esc(k ? rulerLabel(k) : '—')}</b>${sure ? ` <span class="hint">${esc(sure)}</span>` : ''}${k?.endured ? ` <span class="chip st-tag" title="Holds on at 1 HP to the first hit">${esc(k.endured)}</span>` : ''}</span>`}
          <span class="mc-spread hint" title="${esc([r.set.ability, ...r.set.moves].filter(Boolean).join(' · '))}">${esc(spreadNote(r.set))}</span></div>`;
      }).join('') || '<p class="hint">No meta Pokémon match the filter.</p>');
    applyDynamicStyles(table);
    const s = summarize(rows);
    const who = typeof me === 'string' ? '' : me.species;
    summaryEl.textContent = rows.length
      ? (state.dir === 'out'
        ? `${who} ${state.move}: ${summaryLine(s)}`
        : `Into ${who}: ${s.ohko} of ${s.n} meta sets OHKO it${s.ohkoChance ? ` (+${s.ohkoChance} more on a roll)` : ''}, ${s.twohko} 2HKO it${leftOut(s)}`)
      : '';
  };

  const run = (): void => {
    const id = ++runId;
    const me = mine();
    if (typeof me === 'string') { rows = []; table.innerHTML = `<p class="hint">${esc(me)}</p>`; summaryEl.textContent = ''; return; }
    if (state.dir === 'out' && !state.move) { rows = []; table.innerHTML = '<p class="hint">Pick a move.</p>'; summaryEl.textContent = ''; return; }
    void Promise.all([simService.ready(), loadDex(state.reg)]).then(([engine, dex]) => {
      if (id !== runId) return;
      sync();
      const meta = metaSets(dex, state.size);
      if (!meta.length) { rows = []; table.innerHTML = `<p class="hint">${esc(dex.label)} has no usage stats, so there is no meta to calc against.</p>`; return; }
      try {
        rows = state.dir === 'out'
          ? metaCalc(engine, { attacker: me, move: state.move, defenders: meta, field: { ...state.field }, asMega: state.asMega })
          : metaThreats(engine, { defender: me, attackers: meta, field: { ...state.field }, asMega: state.asMega });
        draw();
      } catch (e) {
        rows = [];
        const text = e instanceof Error ? e.message : String(e);
        const gap = /calculator's data/.test(text) ? ' The damage calculator doesn’t have Reg M-D’s newcomers yet (Heatran, Regidrago, Latias…); this works once it does.' : '';
        table.innerHTML = `<div class="warn">${esc(text + gap)}</div>`;
        summaryEl.textContent = '';
      }
    }, (e: unknown) => {
      table.innerHTML = `<div class="warn">The damage calculator didn't load: ${esc(e instanceof Error ? e.message : String(e))}. Check your connection and open Meta calc again.</div>`;
    });
  };

  overlay.querySelectorAll<HTMLButtonElement>('[data-mc-dir]').forEach((b) => b.addEventListener('click', () => {
    state.dir = b.dataset.mcDir === 'in' ? 'in' : 'out';
    sync();
    run();
  }));
  must<HTMLSelectElement>('#mc-src', overlay).addEventListener('change', (e) => {
    state.source = (e.target as HTMLSelectElement).value;
    defaultMove();
    sync();
    run();
  });
  must<HTMLTextAreaElement>('#mc-paste', overlay).addEventListener('input', (e) => {
    state.pasted = (e.target as HTMLTextAreaElement).value;
    const m = mine();
    const dex = dexNow();
    if (typeof m !== 'string' && dex && !m.moves.some((x) => toID(x) === toID(state.move))) defaultMove();
    run();
  });
  attachPicker(moveInput, {
    header: MOVE_HEADER,
    options: () => {
      const m = mine();
      const dex = dexNow();
      if (typeof m === 'string' || !dex) return [];
      const species = dex.species(m.species);
      const own = new Set(m.moves.map(toID));
      const all = species ? moveOptions(dex, species, []).filter((o) => dex.move(o.value)?.category !== 'Status') : [];
      const ownOpts = all.filter((o) => own.has(toID(o.value)));
      return [...ownOpts.map((o) => ({ ...o, group: 'On this set' })), ...all.filter((o) => !own.has(toID(o.value)))];
    },
    onPick: (move) => { state.move = move; run(); },
  });
  must<HTMLSelectElement>('#mc-reg', overlay).addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    state.reg = REGULATION_IDS.find((id) => id === v) ?? state.reg;
    run();
  });
  must<HTMLSelectElement>('#mc-size', overlay).addEventListener('change', (e) => { state.size = Number((e.target as HTMLSelectElement).value) || META_SIZES[0]; sync(); run(); });
  must<HTMLSelectElement>('#mc-weather', overlay).addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    state.field.weather = (WEATHERS as readonly string[]).includes(v) ? (v as MetaField['weather']) : undefined;
    run();
  });
  must<HTMLSelectElement>('#mc-terrain', overlay).addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    state.field.terrain = (TERRAINS as readonly string[]).includes(v) ? (v as MetaField['terrain']) : undefined;
    run();
  });
  must<HTMLSelectElement>('#mc-atk-stage', overlay).addEventListener('change', (e) => { state.field.attackStage = Number((e.target as HTMLSelectElement).value) || 0; run(); });
  must<HTMLSelectElement>('#mc-def-stage', overlay).addEventListener('change', (e) => { state.field.defenceStage = Number((e.target as HTMLSelectElement).value) || 0; run(); });
  must<HTMLInputElement>('#mc-mega', overlay).addEventListener('change', (e) => { state.asMega = (e.target as HTMLInputElement).checked; run(); });
  overlay.querySelectorAll<HTMLInputElement>('[data-mc-field]').forEach((box) => box.addEventListener('change', () => {
    (state.field as Record<string, unknown>)[box.dataset.mcField!] = box.checked;
    run();
  }));
  must<HTMLInputElement>('#mc-filter', overlay).addEventListener('input', (e) => { state.query = (e.target as HTMLInputElement).value; draw(); });
  table.addEventListener('click', (e) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>('[data-mc-sort]')?.dataset.mcSort as SortKey | undefined;
    if (!key) return;
    if (state.sort === key) state.desc = !state.desc;
    else { state.sort = key; state.desc = false; }
    draw();
  });

  // The legality data (for the move list) and the calculator load in the background; the first run waits for both.
  void loadDex(state.reg).then(() => { if (!state.move) defaultMove(); sync(); run(); }, () => {
    table.innerHTML = `<div class="warn">Couldn't load the ${esc(REGULATIONS[state.reg].label)} data. Close this and try again.</div>`;
  });
  sync();
}
