/**
 * The meta calc: the KO ruler's math (checked against brute force), and the meta table builder against the real
 * calculator and the bundled Reg M-D legality data with its usage stand-in (Reg M-C's stats, KI-7).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as calc from '@smogon/calc';
import { Dex } from '../src/domain/dex.ts';
import type { DexData, UsageData } from '../src/domain/dex.ts';
import {
  formatChance, koRuler, metaCalc, metaSets, metaThreats, rulerLabel, sortRows, summarize, summaryLine,
} from '../src/domain/meta-calc.ts';
import type { MetaRow, MetaSet } from '../src/domain/meta-calc.ts';
import { parseShowdown } from '../src/domain/showdown.ts';
import type { CalcLib } from '../src/domain/simulation/calc-types.ts';
import { createEngine } from '../src/domain/simulation/engine.ts';
import { fieldOptions, koChance, koChanceN, monFor } from '../src/domain/sp-optimizer.ts';
import type { PokemonSet } from '../src/domain/types.ts';

const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../src/data/${file}`, import.meta.url), 'utf8')) as T;
const dex = new Dex(read<DexData>('champions-md.json'), read<UsageData>('usage-mc.json'));
const engine = createEngine(calc as unknown as CalcLib);
const set = (text: string): PokemonSet => parseShowdown(text)[0]!;
const CHOMP = set('Garchomp @ Life Orb\nAbility: Rough Skin\nEVs: 2 HP / 32 Atk / 32 Spe\nJolly Nature\n- Earthquake\n- Dragon Claw\n- Rock Slide\n- Protect');

/** Every way `hits` rolls can fall, counted one by one. */
function brute(rolls: readonly number[], hp: number, hits: number, firstCap = Infinity): number {
  let kos = 0;
  let all = 0;
  const walk = (i: number, sum: number): void => {
    if (i === hits) { all++; if (sum >= hp) kos++; return; }
    for (const r of rolls) walk(i + 1, sum + (i === 0 ? Math.min(r, firstCap) : r));
  };
  walk(0, 0);
  return kos / all;
}

// ---- KO ruler math ---------------------------------------------------------------------------------------------

test('koChanceN matches brute force for 1-3 hits, with and without a Focus Sash cap', () => {
  const rolls = [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55];
  for (const hp of [45, 90, 100, 130, 160]) {
    for (const hits of [1, 2, 3]) {
      assert.equal(koChanceN(rolls, hp, hits), brute(rolls, hp, hits), `hp ${hp}, ${hits} hits`);
      assert.equal(koChanceN(rolls, hp, hits, hp - 1), brute(rolls, hp, hits, hp - 1), `hp ${hp}, ${hits} hits, sash`);
    }
  }
});

test('the optimizer\'s koChance is unchanged: one or two hits', () => {
  const rolls = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40];
  for (const hp of [20, 33, 50, 61, 81]) {
    assert.equal(koChance(rolls, hp, 1), rolls.filter((r) => r >= hp).length / 16);
    assert.equal(koChance(rolls, hp, 2), brute(rolls, hp, 2));
  }
  assert.equal(koChance([], 10, 1), 0);
});

test('koRuler: guaranteed, chance, slower, immune', () => {
  const rolls = Array.from({ length: 16 }, (_, i) => 85 + i); // 85..100
  // 100 HP: only the top roll KOs → OHKO 1/16, sure in 2.
  assert.deepEqual(koRuler(rolls, 100), { hits: 1, chance: 1 / 16, sure: 2, immune: false });
  // 85 HP: every roll → guaranteed OHKO.
  assert.deepEqual(koRuler(rolls, 85), { hits: 1, chance: 1, sure: 1, immune: false });
  // 300 HP: 3 hits reach 255–300, only 100+100+100 → 3HKO 1/4096; 4 hits always.
  const r3 = koRuler(rolls, 300);
  assert.equal(r3.hits, 3);
  assert.equal(r3.chance, 1 / 4096);
  assert.equal(r3.sure, 4);
  // Out of reach.
  assert.deepEqual(koRuler([1, 2], 100), { hits: null, chance: 0, sure: null, immune: false });
  assert.equal(koRuler([0, 0, 0], 100).immune, true);
});

test('koRuler: Focus Sash / Sturdy turn a one-hit KO into a sure two-hit KO and say so', () => {
  const big = Array.from({ length: 16 }, () => 300);
  const r = koRuler(big, 150, { holdsOn: 'Focus Sash' });
  assert.equal(r.hits, 2);
  assert.equal(r.chance, 1);
  assert.equal(r.sure, 2);
  assert.equal(r.endured, 'Focus Sash');
  // A hit that never KOs in one isn't reported as held by the Sash.
  assert.equal(koRuler([10, 11], 150, { holdsOn: 'Focus Sash' }).endured, undefined);
});

test('ruler labels and chances read as people expect', () => {
  assert.equal(rulerLabel({ hits: 1, chance: 1, sure: 1, immune: false }), 'OHKO');
  assert.equal(rulerLabel({ hits: 1, chance: 0.3125, sure: 2, immune: false }), 'OHKO 31%');
  assert.equal(rulerLabel({ hits: 3, chance: 0.5, sure: 4, immune: false }), '3HKO 50%');
  assert.equal(rulerLabel({ hits: null, chance: 0, sure: null, immune: false }), '5HKO+');
  assert.equal(rulerLabel({ hits: null, chance: 0, sure: null, immune: true }), 'No effect');
  // Never rounds a real chance to 0% or 100%.
  assert.equal(formatChance(1 / 4096), '1%');
  assert.equal(formatChance(0.999), '99%');
});

// ---- The meta and the table --------------------------------------------------------------------------------------

test('metaSets: the most used Pokémon in usage order, each as its most common build; Megas flagged', () => {
  const meta = metaSets(dex, 30);
  assert.equal(meta.length, 30);
  assert.deepEqual(meta.map((m) => m.name), dex.usage!.mons.slice(0, 30).map((m) => m.name));
  const mence = meta.find((m) => m.name === 'Salamence-Mega')!;
  assert.equal(mence.mega, true);
  assert.equal(mence.set.species, 'Salamence');
  assert.equal(mence.set.item, 'Salamencite');
  const incin = meta.find((m) => m.name === 'Incineroar')!;
  assert.equal(incin.mega, false);
  assert.ok(incin.set.evs, 'a usage spread is filled in');
  assert.equal(new Set(meta.map((m) => m.key)).size, 30, 'keys are unique');
  assert.deepEqual(metaSets(new Dex(read<DexData>('champions-md.json'), null), 30), []);
});

test('metaCalc: one row per meta set; each row is exactly what the calculator says for that pair', () => {
  const meta = metaSets(dex, 30);
  const rows = metaCalc(engine, { attacker: CHOMP, move: 'Earthquake', defenders: meta, field: { spreadBothTargets: true } });
  assert.equal(rows.length, 30);
  for (const name of ['Incineroar', 'Kingambit', 'Gholdengo']) {
    const row = rows.find((r) => r.name === name)!;
    const d = meta.find((m) => m.name === name)!;
    const def = monFor(engine, d.set, d.mega);
    const rolls = engine.damage(monFor(engine, CHOMP, true), def, 'Earthquake', fieldOptions(engine.moveInfo('Earthquake'), { spreadBothTargets: true })).rolls;
    const hp = def.stats!.hp;
    assert.deepEqual(row.pct, [Math.round((Math.min(...rolls) / hp) * 1000) / 10, Math.round((Math.max(...rolls) / hp) * 1000) / 10], name);
    assert.deepEqual(row.ruler, koRuler(rolls, hp), name);
  }
  // Flying types and Levitate are immune to Earthquake.
  for (const name of ['Salamence-Mega', 'Charizard-Mega-Y', 'Pelipper']) assert.equal(rows.find((r) => r.name === name)!.ruler!.immune, true, name);
  // Focus Sash holds the first hit: a sure 2HKO that names the Sash.
  const sash = rows.find((r) => r.name === 'Arcanine-Hisui')!;
  assert.equal(sash.set.item, 'Focus Sash');
  assert.equal(sash.ruler!.hits, 2);
  assert.equal(sash.ruler!.endured, 'Focus Sash');
  // The summary agrees with the rows.
  const s = summarize(rows);
  assert.equal(s.n, 30);
  assert.equal(s.ohko, rows.filter((r) => r.ruler?.sure === 1).length);
  assert.equal(s.immune, rows.filter((r) => r.ruler?.immune).length);
  assert.match(summaryLine(s), new RegExp(`^OHKOs ${s.ohko} of 30 meta sets`));
});

test('metaCalc: field toggles move the numbers (spread cut, Intimidate, Reflect)', () => {
  const meta = metaSets(dex, 10).filter((m) => m.name === 'Incineroar');
  const max = (field: Parameters<typeof metaCalc>[1]['field']): number => metaCalc(engine, { attacker: CHOMP, move: 'Earthquake', defenders: meta, field })[0]!.pct[1];
  const both = max({ spreadBothTargets: true });
  assert.ok(max({ spreadBothTargets: false }) > both, 'one target: no 0.75 spread cut');
  assert.ok(max({ spreadBothTargets: true, attackStage: -1 }) < both, 'Intimidate lowers it');
  assert.ok(max({ spreadBothTargets: true, reflect: true }) < both, 'Reflect lowers it');
  assert.ok(max({ spreadBothTargets: true, defenceStage: 1 }) < both, '+1 Def lowers it');
});

test('metaCalc: a defender the calculator lacks is its own row with the reason, left out of the summary', () => {
  const ghost: MetaSet = { key: 'x', name: 'Notamon', usage: 1, mega: false, set: set('Notamon\nAbility: Pressure\n- Tackle') };
  const rows = metaCalc(engine, { attacker: CHOMP, move: 'Dragon Claw', defenders: [...metaSets(dex, 3), ghost] });
  const bad = rows.find((r) => r.key === 'x')!;
  assert.equal(bad.ruler, null);
  assert.match(bad.error!, /calculator/);
  assert.equal(summarize(rows).skipped, 1);
  assert.equal(summarize(rows).n, 3);
  assert.equal(sortRows(rows, 'ruler').at(-1)!.key, 'x', 'rows without a result go last');
  assert.equal(sortRows(rows, 'ruler', true).at(-1)!.key, 'x', 'even sorted the other way');
});

test('metaCalc refuses a status move or an unknown move with a sentence', () => {
  assert.throws(() => metaCalc(engine, { attacker: CHOMP, move: 'Protect', defenders: metaSets(dex, 3) }), /status move/);
  assert.throws(() => metaCalc(engine, { attacker: CHOMP, move: 'Not A Move', defenders: metaSets(dex, 3) }), /not a move/);
});

test('sortRows: by ruler, usage, damage and name, either way', () => {
  const rows = metaCalc(engine, { attacker: CHOMP, move: 'Earthquake', defenders: metaSets(dex, 30) });
  const byRuler = sortRows(rows, 'ruler');
  assert.equal(byRuler[0]!.ruler!.sure, 1, 'guaranteed OHKOs first');
  assert.equal(byRuler.at(-1)!.ruler!.immune, true, 'immune last');
  const byDamage = sortRows(rows, 'damage');
  for (let i = 1; i < byDamage.length; i++) assert.ok(byDamage[i - 1]!.pct[1] >= byDamage[i]!.pct[1]);
  assert.deepEqual(sortRows(rows, 'usage').map((r) => r.key), rows.map((r) => r.key), 'usage order is the meta order');
  const byName = sortRows(rows, 'name', true).map((r: MetaRow) => r.name);
  assert.deepEqual(byName, [...byName].sort((a, b) => b.localeCompare(a)));
});

test('metaThreats: each meta Pokémon\'s best move into my Pokémon', () => {
  const meta = metaSets(dex, 30);
  const rows = metaThreats(engine, { defender: CHOMP, attackers: meta });
  assert.equal(rows.length, 30);
  const mence = rows.find((r) => r.name === 'Salamence-Mega')!;
  // Its best move is the one with the best ruler among its own damaging moves.
  for (const move of mence.set.moves) {
    const info = engine.moveInfo(move);
    if (info.category === 'Status') continue;
    const other = metaCalc(engine, { attacker: mence.set, move, defenders: [{ key: 'me', name: 'Garchomp', usage: 0, mega: false, set: CHOMP }] })[0]!;
    assert.ok((other.ruler!.hits ?? 9) >= (mence.ruler!.hits ?? 9), `${move} is no better than ${mence.move}`);
  }
  assert.ok(mence.set.moves.includes(mence.move));
});

test('own weather / terrain: Rillaboom\'s Grassy Surge halves Earthquake; Mega Charizard Y\'s Drought powers its Fire moves', () => {
  const meta = metaSets(dex, 30);
  const rilla = meta.filter((m) => m.name === 'Rillaboom');
  assert.equal(rilla[0]!.set.ability, 'Grassy Surge');
  const plain = metaCalc(engine, { attacker: CHOMP, move: 'Earthquake', defenders: rilla })[0]!.pct[1];
  const own = metaCalc(engine, { attacker: CHOMP, move: 'Earthquake', defenders: rilla, field: { ownField: true } })[0]!.pct[1];
  assert.ok(own < plain * 0.6, `${own} vs ${plain}`);
  // A weather or terrain picked by hand wins over the abilities.
  const picked = metaCalc(engine, { attacker: CHOMP, move: 'Earthquake', defenders: rilla, field: { ownField: true, terrain: 'Psychic' } })[0]!.pct[1];
  assert.equal(picked, plain);
  const zard = meta.filter((m) => m.name === 'Charizard-Mega-Y');
  const fire = zard[0]!.set.moves.find((m) => engine.moveInfo(m).type === 'Fire')!;
  const into = (ownField: boolean): number => metaCalc(engine, { attacker: zard[0]!.set, move: fire, defenders: [{ key: 'me', name: 'Garchomp', usage: 0, mega: false, set: CHOMP }], field: { ownField } })[0]!.pct[1];
  assert.ok(into(true) > into(false), 'Drought (the Mega\'s ability) sets sun');
});

test('Intimidate lowers only Attack-based moves', () => {
  const incin = metaSets(dex, 10).filter((m) => m.name === 'Incineroar');
  const floette = set('Floette-Eternal @ Floettite\nAbility: Flower Veil\nEVs: 2 HP / 32 SpA / 32 Spe\nTimid Nature\n- Moonblast');
  const pct = (attacker: PokemonSet, move: string, intimidate: boolean): number => metaCalc(engine, { attacker, move, defenders: incin, field: { intimidate } })[0]!.pct[1];
  assert.ok(pct(CHOMP, 'Dragon Claw', true) < pct(CHOMP, 'Dragon Claw', false));
  assert.equal(pct(floette, 'Moonblast', true), pct(floette, 'Moonblast', false));
});

test('summarize counts guaranteed OHKOs, OHKO chances, sure 2HKOs, immune and skipped rows', () => {
  const row = (ruler: MetaRow['ruler']): MetaRow => ({ key: String(Math.random()), name: 'x', usage: 1, set: CHOMP, move: 'm', pct: [0, 0], ruler });
  const rows = [
    row({ hits: 1, chance: 1, sure: 1, immune: false }),
    row({ hits: 1, chance: 1, sure: 1, immune: false }),
    row({ hits: 1, chance: 0.3, sure: 2, immune: false }),
    row({ hits: 2, chance: 1, sure: 2, immune: false }),
    row({ hits: 2, chance: 0.5, sure: 3, immune: false }),
    row({ hits: null, chance: 0, sure: null, immune: true }),
    row(null),
  ];
  rows.push({ ...row(null), statusOnly: true });
  assert.deepEqual(summarize(rows), { n: 6, skipped: 1, statusOnly: 1, ohko: 2, ohkoChance: 1, twohko: 2, immune: 1 });
  assert.equal(summaryLine(summarize(rows)), "OHKOs 2 of 6 meta sets (+1 more on a roll), 2HKOs 2; 1 not affected; 1 left out (not in the calculator's data); 1 only uses status moves");
});

test('every usage entry (all 150) can be calculated, both ways', () => {
  const meta = metaSets(dex, 1000);
  assert.equal(meta.length, dex.usage!.mons.length);
  const out = metaCalc(engine, { attacker: CHOMP, move: 'Dragon Claw', defenders: meta, field: { ownField: true } });
  assert.deepEqual(out.filter((r) => r.error).map((r) => `${r.name}: ${r.error}`), []);
  const back = metaThreats(engine, { defender: CHOMP, attackers: meta, field: { ownField: true } });
  assert.deepEqual(back.filter((r) => r.error && !r.statusOnly).map((r) => `${r.name}: ${r.error}`), []);
  // Two common sets carry only status moves; they are named as such, not as missing calc data.
  assert.deepEqual(back.filter((r) => r.statusOnly).map((r) => r.name).sort(), ['Audino', 'Sableye']);
  assert.equal(summarize(back).statusOnly, 2);
});
