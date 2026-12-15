import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Dex, type DexData, type UsageData, type UsageMon } from '../src/domain/dex.ts';
import { parseShowdown } from '../src/domain/showdown.ts';
import {
  NO_FIELD, NO_SIDE, SCARF_ROW_MIN, SPEED_ABILITY_ROW_MIN, abilityWeather, applyStage, filterMeta, finalSpeed, matchup,
  metaEntries, metaMatchup, metaSpeedEntries, metaSpeedList, speedTiers, teamEntries,
  type MetaEntry, type SpeedEntry, type SpeedField,
} from '../src/domain/speed-tiers.ts';

const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../src/data/${file}`, import.meta.url), 'utf8')) as T;
const MD_DATA = read<DexData>('champions-md.json');
const md = new Dex(MD_DATA, read<UsageData>('usage-md.json'));
const mc = new Dex(read<DexData>('champions-mc.json'), read<UsageData>('usage-mc.json'));

/** A list entry with only what a test needs. */
const row = (key: string, speed: number, mine: boolean, extra: Partial<SpeedEntry> = {}): SpeedEntry => ({
  key, name: key, mine, speed, nature: '', speSp: 0, ability: '', item: '', usage: null, rank: null, tag: null,
  scarf: false, unburden: false, onlyIn: null, ...extra,
});
const mine = (key: string, speed: number, extra: Partial<SpeedEntry> = {}): SpeedEntry => row(key, speed, true, extra);
const foe = (key: string, speed: number, extra: Partial<SpeedEntry> = {}): SpeedEntry => row(key, speed, false, extra);
const field = (f: Partial<SpeedField> = {}): SpeedField => ({ ...NO_FIELD, ...f });

// ---------- the effective-Speed math ----------

test('every stage −6…+6 uses the game multipliers (2/2…8/2 up, 2/3…2/8 down), rounded down and clamped', () => {
  const up = [100, 150, 200, 250, 300, 350, 400];
  const down = [100, 66, 50, 40, 33, 28, 25];
  for (let s = 0; s <= 6; s++) assert.equal(applyStage(100, s), up[s], `+${s}`);
  for (let s = 0; s <= 6; s++) assert.equal(applyStage(100, -s), down[s], `−${s}`);
  assert.equal(applyStage(101, 1), 151);
  assert.equal(applyStage(101, -1), 67);
  assert.equal(applyStage(100, 9), 400);
  assert.equal(applyStage(100, -9), 25);
});

test('Tailwind doubles only its own side; stages apply per side', () => {
  const list = [mine('me', 101), foe('them', 150)];
  const mineTw = speedTiers(list, field({ mine: { ...NO_SIDE, tailwind: true } }));
  assert.deepEqual(mineTw.map((r) => [r.key, r.effective]), [['me', 202], ['them', 150]]);
  const theirTw = speedTiers(list, field({ theirs: { ...NO_SIDE, tailwind: true } }));
  assert.deepEqual(theirTw.map((r) => [r.key, r.effective]), [['them', 300], ['me', 101]]);
  const both = speedTiers(list, field({ mine: { ...NO_SIDE, tailwind: true }, theirs: { ...NO_SIDE, tailwind: true } }));
  assert.deepEqual(both.map((r) => [r.key, r.effective]), [['them', 300], ['me', 202]]);
  const stages = speedTiers(list, field({ mine: { ...NO_SIDE, stage: 2 }, theirs: { ...NO_SIDE, stage: -1 } }));
  assert.deepEqual(stages.map((r) => [r.key, r.effective]), [['me', 202], ['them', 100]]);
  // Stage first, then Tailwind (−1 then ×2: 101 → 67 → 134).
  assert.equal(finalSpeed(101, { ...NO_SIDE, stage: -1, tailwind: true }, null), 134);
});

test('weather abilities double Speed in their own weather only', () => {
  const cases: [string, 'Sun' | 'Rain' | 'Sand' | 'Snow'][] = [['Chlorophyll', 'Sun'], ['Swift Swim', 'Rain'], ['Sand Rush', 'Sand'], ['Slush Rush', 'Snow']];
  for (const [ability, weather] of cases) {
    assert.equal(abilityWeather(ability), weather);
    assert.equal(finalSpeed(100, NO_SIDE, weather, { ability }), 200, `${ability} in ${weather}`);
    assert.equal(finalSpeed(100, NO_SIDE, null, { ability }), 100, `${ability} with no weather`);
    for (const other of ['Sun', 'Rain', 'Sand', 'Snow'] as const) {
      if (other !== weather) assert.equal(finalSpeed(100, NO_SIDE, other, { ability }), 100, `${ability} in ${other}`);
    }
  }
  assert.equal(finalSpeed(100, NO_SIDE, 'Rain', { ability: 'Adaptability' }), 100);
  assert.equal(abilityWeather('Surge Surfer'), null); // terrain, not one of the panel's controls
});

test('Unburden ×2, Choice Scarf ×1.5 (rounded down), paralysis ×1/2, in the simulator order', () => {
  assert.equal(finalSpeed(172, NO_SIDE, null, { unburden: true }), 344);
  assert.equal(finalSpeed(101, NO_SIDE, null, { scarf: true }), 151);
  assert.equal(finalSpeed(189, { ...NO_SIDE, paralyzed: true }, null), 94);
  // +1, Scarf, Unburden, Rain + Swift Swim, Tailwind: 100 → 150 → 225 → 450 → 900 → 1800.
  assert.equal(finalSpeed(100, { ...NO_SIDE, stage: 1, tailwind: true }, 'Rain', { scarf: true, unburden: true, ability: 'Swift Swim' }), 1800);
  // Paralysis comes after Scarf and before Tailwind: 101 → 151 → 75 → 150.
  assert.equal(finalSpeed(101, { ...NO_SIDE, paralyzed: true, tailwind: true }, null, { scarf: true }), 150);
});

test('fastest first, ties marked (team first within a tie), Trick Room reverses the order', () => {
  const list = [foe('a', 100), mine('me', 120), foe('b', 120), foe('c', 80)];
  const rows = speedTiers(list, NO_FIELD);
  assert.deepEqual(rows.map((r) => r.key), ['me', 'b', 'a', 'c']);
  assert.deepEqual(rows.map((r) => r.tie), [true, true, false, false]);
  const tr = speedTiers(list, field({ trickRoom: true }));
  assert.deepEqual(tr.map((r) => r.key), ['c', 'a', 'me', 'b']);
  assert.deepEqual(tr.map((r) => r.tie), [false, false, true, true]);
  // A tie that only appears after the field (their Tailwind 60 → 120) is marked too.
  const tw = speedTiers([mine('me', 120), foe('slow', 60)], field({ theirs: { ...NO_SIDE, tailwind: true } }));
  assert.deepEqual(tw.map((r) => r.tie), [true, true]);
});

test('weather-only rows appear only in their weather; Scarf and Unburden rows always', () => {
  const list = [foe('basc', 150, { ability: 'Adaptability' }), foe('basc-ss', 150, { ability: 'Swift Swim', tag: 'Swift Swim', onlyIn: 'Rain' }),
    foe('basc-scarf', 150, { scarf: true, tag: 'Choice Scarf' }), foe('sneas-ub', 172, { unburden: true, tag: 'Unburden' })];
  assert.deepEqual(speedTiers(list, NO_FIELD).map((r) => [r.key, r.effective]), [['sneas-ub', 344], ['basc-scarf', 225], ['basc', 150]]);
  assert.deepEqual(speedTiers(list, field({ weather: 'Rain' })).map((r) => [r.key, r.effective]), [['sneas-ub', 344], ['basc-ss', 300], ['basc-scarf', 225], ['basc', 150]]);
});

test('matchup counts meta rows outsped, tied and slower, Trick Room aware', () => {
  const list = [mine('me', 100), mine('mate', 50), foe('a', 120), foe('b', 100), foe('c', 80), foe('d', 60)];
  assert.deepEqual(matchup(speedTiers(list, NO_FIELD), 'me', false), { outspeeds: 2, ties: 1, slower: 1 });
  assert.deepEqual(matchup(speedTiers(list, field({ trickRoom: true })), 'me', true), { outspeeds: 1, ties: 1, slower: 2 });
});

// ---------- the owner's six, hand-checked ----------

const SIX = `Froslass @ Froslassite
Ability: Cursed Body
Level: 50
EVs: 19 HP / 2 Def / 24 SpA / 3 SpD / 18 Spe
Modest Nature
- Blizzard

Salamence @ Salamencite
Ability: Intimidate
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Tailwind

Heatran @ Shuca Berry
Ability: Flash Fire
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Heat Wave

Rillaboom @ Assault Vest
Ability: Grassy Surge
Level: 50
EVs: 24 HP / 15 Atk / 14 SpD / 13 Spe
Adamant Nature
- Fake Out

Primarina @ Leftovers
Ability: Liquid Voice
Level: 50
EVs: 26 HP / 3 Def / 14 SpA / 23 Spe
Modest Nature
- Moonblast

Sneasler @ White Herb
Ability: Unburden
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Fake Out
`;

test("the owner's six: Mega Salamence 189, Mega Froslass 158, Sneasler 172 (344 Unburden), Heatran 129, Rillaboom 118, Primarina 103", () => {
  const rows = teamEntries(parseShowdown(SIX), md);
  const speeds = Object.fromEntries(rows.map((r) => [r.tag ? `${r.name} (${r.tag})` : r.name, r.speed]));
  assert.deepEqual(speeds, {
    Froslass: 148, 'Froslass-Mega': 158, Salamence: 167, 'Salamence-Mega': 189, Heatran: 129, Rillaboom: 118, Primarina: 103,
    Sneasler: 172, 'Sneasler (Unburden)': 172,
  });
  const tiers = speedTiers(rows, NO_FIELD);
  assert.equal(tiers.find((r) => r.tag === 'Unburden')!.effective, 344);
  // The Mega rows carry the Mega's ability; the base rows the paste's.
  assert.equal(rows.find((r) => r.name === 'Froslass-Mega')!.ability, 'Snow Warning');
  assert.equal(rows.find((r) => r.name === 'Froslass')!.ability, 'Cursed Body');
  const heatran = rows.find((r) => r.name === 'Heatran')!;
  assert.deepEqual([heatran.nature, heatran.speSp, heatran.ability, heatran.item, heatran.mine], ['Modest', 32, 'Flash Fire', 'Shuca Berry', true]);
  // My Tailwind: Mega Salamence 378, the Unburden Sneasler 688.
  const tw = speedTiers(rows, field({ mine: { ...NO_SIDE, tailwind: true } }));
  assert.equal(tw[0]!.effective, 688);
  assert.equal(tw.find((r) => r.name === 'Salamence-Mega')!.effective, 378);
});

test('a team Choice Scarf holder is scarfed on its own row (and Swift Swim doubles in Rain); an Unburden holder gets one Unburden row', () => {
  const rows = teamEntries(parseShowdown(`Basculegion @ Choice Scarf\nAbility: Swift Swim\nEVs: 32 Atk / 32 Spe\nJolly Nature\n- Wave Crash\n\nSneasler @ Focus Sash\nAbility: Unburden\nEVs: 32 Spe\nJolly Nature\n- Protect\n`), md);
  const basc = rows.find((r) => r.name === 'Basculegion')!;
  assert.equal(basc.scarf, true);
  const base = basc.speed;
  assert.equal(speedTiers([basc], field({ weather: 'Rain' }))[0]!.effective, Math.floor(base * 1.5) * 2);
  assert.equal(rows.filter((r) => r.tag === 'Unburden').length, 1);
});

// ---------- the meta from the Reg M-D snapshot ----------

test('usage-md.json loads and the M-D newcomers (Heatran, Regieleki, Regidrago) are in the meta list', () => {
  assert.ok(md.usage && md.usage.mons.length >= 100);
  const names = new Set(metaSpeedEntries(md, 30).map((r) => r.name));
  for (const n of ['Heatran', 'Regieleki', 'Regidrago']) assert.ok(names.has(n), n);
  const regieleki = metaSpeedEntries(md, 30).find((r) => r.name === 'Regieleki' && !r.tag)!;
  assert.ok(regieleki.rank && regieleki.rank <= 10);
  assert.ok(regieleki.speed > 200, `Regieleki ${regieleki.speed}`);
});

const mon = (over: Partial<UsageMon>): UsageMon => ({
  name: 'Basculegion', species: 'Basculegion', usage: 50, rank: 11,
  abilities: [['Adaptability', 92.4], ['Swift Swim', 7.5]],
  items: [['Choice Scarf', 45], ['Focus Sash', 15.4]],
  moves: [], spreads: [['Jolly', '2/32/0/0/0/32', 30]], mates: [], ...over,
});
const fakeDex = (mons: UsageMon[]): Dex => new Dex(MD_DATA, { format: MD_DATA.format, month: 'x', cutoff: 0, battles: 0, basis: 'rank', mons });

test('meta rows: top set (nature, Speed SP, ability, item other than Scarf), plus Scarf and Speed-ability extra rows', () => {
  const rows = metaSpeedEntries(fakeDex([mon({})]), 30);
  assert.deepEqual(rows.map((r) => [r.key, r.tag, r.scarf, r.onlyIn]), [
    ['meta-Basculegion', null, false, null],
    ['meta-Basculegion-scarf', 'Choice Scarf', true, null],
    ['meta-Basculegion-swiftswim', 'Swift Swim', false, 'Rain'],
  ]);
  const top = rows[0]!;
  assert.deepEqual([top.nature, top.speSp, top.ability, top.item, top.rank], ['Jolly', 32, 'Adaptability', 'Focus Sash', 11]);
  // Below the thresholds: no extra rows.
  const quiet = metaSpeedEntries(fakeDex([mon({ items: [['Choice Scarf', SCARF_ROW_MIN - 0.1]], abilities: [['Adaptability', 95.1], ['Swift Swim', SPEED_ABILITY_ROW_MIN - 0.1]] })]), 30);
  assert.deepEqual(quiet.map((r) => r.tag), [null]);
});

test('meta rows: a top weather ability boosts the normal row; Unburden always gets its own row; Megas get no extras', () => {
  const dex = fakeDex([
    mon({ name: 'Excadrill', species: 'Excadrill', abilities: [['Sand Rush', 94.3], ['Mold Breaker', 4.4]], items: [['Focus Sash', 50]] }),
    mon({ name: 'Sneasler', species: 'Sneasler', abilities: [['Unburden', 92.2]], items: [['White Herb', 44.9]], spreads: [['Adamant', '2/32/0/0/0/32', 26.9]] }),
    mon({ name: 'Swampert-Mega', species: 'Swampert', mega: 'Swampertite', abilities: [['Swift Swim', 100]], items: [['Swampertite', 100]], spreads: [['Adamant', '2/32/0/0/0/32', 20]] }),
  ]);
  const rows = metaSpeedEntries(dex, 30);
  assert.deepEqual(rows.map((r) => r.key), ['meta-Excadrill', 'meta-Sneasler', 'meta-Sneasler-unburden', 'meta-Swampert-Mega']);
  const exca = rows[0]!;
  assert.equal(speedTiers([exca], field({ weather: 'Sand' }))[0]!.effective, exca.speed * 2);
  assert.equal(speedTiers(rows, NO_FIELD).find((r) => r.tag === 'Unburden')!.effective, 344);
  const mega = rows[3]!;
  assert.equal(mega.ability, 'Swift Swim');
  assert.equal(mega.item, 'Swampertite');
  assert.equal(speedTiers([mega], field({ weather: 'Rain' }))[0]!.effective, mega.speed * 2);
});

test('Rain with the real M-D meta: Swift Swim Basculegion appears at double Speed', () => {
  const entries = metaSpeedEntries(md, 30);
  const ss = entries.find((r) => r.name === 'Basculegion' && r.tag === 'Swift Swim');
  assert.ok(ss, 'Swift Swim Basculegion row');
  assert.equal(speedTiers(entries, NO_FIELD).some((r) => r.key === ss.key), false);
  assert.equal(speedTiers(entries, field({ weather: 'Rain' })).find((r) => r.key === ss.key)!.effective, ss.speed * 2);
});

// ---------- the benchmark view (Min / Max / Max+) ----------

test('benchmark entries: Min (0 Spe neutral), Max (32 neutral), Max+ (32 +Spe), with usage and rank', () => {
  for (const n of [30, 60, 100]) assert.equal(metaEntries(mc, n).length, n);
  const sneasler = metaEntries(mc, 60).find((m) => m.name === 'Sneasler')!;
  assert.deepEqual([sneasler.min, sneasler.max, sneasler.maxPlus], [140, 172, 189]);
  assert.equal(sneasler.usage, mc.usage!.mons.find((m) => m.name === 'Sneasler')!.usage);
  const heatran = metaEntries(md, 30).find((m) => m.name === 'Heatran')!;
  assert.deepEqual([heatran.min, heatran.max, heatran.maxPlus, heatran.rank], [97, 129, 141, 3]);
});

const meta = (key: string, min: number, max: number, maxPlus: number): MetaEntry => ({ key, name: key, usage: 10, rank: null, min, max, maxPlus });

test('benchmark order: opponents by Max+, by Min under Trick Room; team after its side, theirs after theirs', () => {
  const team = [mine('me', 150)];
  const foes = [meta('fast', 140, 172, 189), meta('mid', 105, 137, 150), meta('slow', 80, 112, 123)];
  assert.deepEqual(metaSpeedList(team, foes, NO_FIELD).map((r) => r.key), ['fast', 'me', 'mid', 'slow']);
  assert.deepEqual(metaSpeedList(team, foes, field({ trickRoom: true })).map((r) => r.key), ['slow', 'mid', 'fast', 'me']);
  assert.deepEqual(metaSpeedList(team, foes, field({ mine: { ...NO_SIDE, tailwind: true } })).map((r) => r.key), ['me', 'fast', 'mid', 'slow']);
  const icy = metaSpeedList(team, foes, field({ theirs: { ...NO_SIDE, stage: -1 } }));
  assert.equal(icy.find((r) => r.key === 'fast')!.maxPlus, 126);
  const para = metaSpeedList(team, foes, field({ theirs: { ...NO_SIDE, paralyzed: true } }));
  assert.equal(para.find((r) => r.key === 'fast')!.maxPlus, 94);
});

test('benchmark filter keeps the team; matchup counts opponents beaten at each benchmark', () => {
  const rows = metaSpeedList([mine('me', 150)], [meta('Sneasler', 140, 172, 189), meta('Rillaboom', 105, 137, 150), meta('Incineroar', 80, 112, 123)], NO_FIELD);
  assert.deepEqual(filterMeta(rows, 'rilla').map((r) => r.key), ['me', 'Rillaboom']);
  assert.equal(filterMeta(rows, '').length, 4);
  assert.deepEqual(metaMatchup(rows, 'me', false), { min: 3, max: 2, maxPlus: 1, of: 3 });
  assert.deepEqual(metaMatchup(rows, 'me', true), { min: 0, max: 1, maxPlus: 1, of: 3 });
  assert.deepEqual(metaMatchup(rows, 'Sneasler', false), { min: 0, max: 0, maxPlus: 0, of: 0 });
});
