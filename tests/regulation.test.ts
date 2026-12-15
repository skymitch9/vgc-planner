/**
 * Reg M-D support (2026-12-03): finding a team's regulation, legality per regulation, the "can't see the spreads"
 * regression (a Pokémon only M-D allows had no stats in the M-C data), and the library keeping old records as they
 * were while round-tripping the new optional `regulation` field.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { makeDex, withShowdownNames } from '../src/domain/calc-dex.ts';
import { buildExport, readExport, readLibrary, readLibraryStamp, readTeamFields, writeLibrary } from '../src/domain/codec.ts';
import { Dex, setProblems, teamProblems, toID, type DexData, type UsageData } from '../src/domain/dex.ts';
import { splitBulk } from '../src/domain/bulk-import.ts';
import { reconcileLibrary, snapshotLibrary } from '../src/domain/library-sync.ts';
import { cloneTeam, newTeam, setRegulation, teamRegulation, teamRegulationId } from '../src/domain/model.ts';
import { readPokepaste } from '../src/domain/paste-links.ts';
import { MD_ONLY, REGULATIONS, onlyInMD, regulationHeader, regulationIn, regulationOfPaste, regulationOfSets } from '../src/domain/regulation.ts';
import { parseShowdown } from '../src/domain/showdown.ts';
import { statPoints } from '../src/domain/stats.ts';
import type { Library } from '../src/domain/types.ts';
import { notAllowedHTML, statTable } from '../src/ui/views/builder-stats.ts';
import { ignoredItemsHTML } from '../src/ui/views/result-card.ts';
import { ignoredItems, ignoredItemsBanner, ignoredItemsOptimizerNote } from '../src/ui/calc-gaps.ts';

const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../src/data/${file}`, import.meta.url), 'utf8')) as T;
const MC_DATA = read<DexData>('champions-mc.json');
const MD_DATA = read<DexData>('champions-md.json');
const USAGE = read<UsageData>('usage-mc.json');
const USAGE_MD = read<UsageData>('usage-md.json');
const mc = new Dex(MC_DATA, USAGE);
const md = new Dex(MD_DATA, USAGE_MD);

/** A Reg M-D team made of what only M-D allows, written the way the owner's imported pastes are (EVs = Stat Points). */
const MD_TEAM = `Regidrago @ Life Orb
Ability: Dragon's Maw
Level: 50
EVs: 1 Def / 32 SpA / 1 SpD / 32 Spe
Timid Nature
- Draco Meteor
- Earth Power
- Dragon Energy
- Protect

Gholdengo @ Choice Specs
Ability: Good as Gold
Level: 50
EVs: 27 HP / 9 Def / 17 SpA / 1 SpD / 12 Spe
Modest Nature
- Make It Rain
- Shadow Ball
- Power Gem
- Trick

Dondozo @ Leftovers
Ability: Unaware
Level: 50
EVs: 32 Atk / 2 SpD / 32 Spe
Adamant Nature
- Wave Crash
- Earthquake
- Order Up
- Protect

Tatsugiri-Stretchy-Mega @ Tatsugirinite
Ability: Commander
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Draco Meteor
- Muddy Water
- Icy Wind
- Protect

Latias @ Latiasite
Ability: Levitate
Level: 50
EVs: 24 HP / 10 Def / 32 Spe
Timid Nature
- Draco Meteor
- Mist Ball
- Calm Mind
- Protect

Heatran @ Shuca Berry
Ability: Flash Fire
Level: 50
EVs: 14 HP / 18 Def / 10 SpA / 24 Spe
Modest Nature
- Heat Wave
- Flash Cannon
- Earth Power
- Protect
`;

const MC_TEAM = `Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 2 Atk / 32 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Parting Shot
- Protect

Garchomp @ Garchompite
Ability: Rough Skin
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Protect
`;

// ---- The data ---------------------------------------------------------------------------------------------------

test('MD_ONLY is exactly what the M-D data has and the M-C data has not (and M-C has nothing M-D lacks)', () => {
  const ids = (d: DexData): Set<string> => new Set(d.species.map((s) => s.id));
  const megas = (d: DexData): Set<string> => new Set(d.species.flatMap((s) => (s.megas ?? []).map((m) => toID(m.name))));
  const items = (d: DexData): Set<string> => new Set(d.items.map((i) => toID(i.name)));
  const minus = (a: Set<string>, b: Set<string>): string[] => [...a].filter((x) => !b.has(x)).sort();
  assert.deepEqual(minus(ids(MD_DATA), ids(MC_DATA)), [...MD_ONLY.species].sort());
  assert.deepEqual(minus(megas(MD_DATA), megas(MC_DATA)), [...MD_ONLY.megas].sort());
  assert.deepEqual(minus(items(MD_DATA), items(MC_DATA)), [...MD_ONLY.items].sort());
  assert.deepEqual(minus(ids(MC_DATA), ids(MD_DATA)), []);
  assert.deepEqual(minus(items(MC_DATA), items(MD_DATA)), []);
  assert.equal(md.label, 'Reg M-D');
  assert.equal(mc.label, 'Reg M-C');
});

test('Reg M-D has its own usage (Pokémon Champions Battle Data snapshot, rank-based); no stand-in any more', () => {
  assert.equal(REGULATIONS.MD.usageFrom, undefined);
  assert.equal(USAGE_MD.format, MD_DATA.format);
  assert.equal(md.usageStandIn, false);
  assert.equal(md.usageLabel, 'Reg M-D');
  assert.equal(md.usageByRank, true);
  assert.equal(USAGE_MD.source?.url, 'https://championsbattledata.com/');
  assert.equal(mc.usageStandIn, false);
  assert.equal(mc.usageByRank, false);
  // The M-D newcomers are in it, with their rank, and every entry names a species and Mega the M-D Dex knows.
  for (const name of ['Heatran', 'Regieleki', 'Regidrago']) {
    const entry = USAGE_MD.mons.find((m) => m.name === name);
    assert.ok(entry && entry.rank && entry.rank <= 30, `${name} is near the top`);
    assert.equal(md.speciesRank(md.species(name)!), entry.rank);
  }
  for (const m of USAGE_MD.mons) {
    const species = md.species(m.species);
    assert.ok(species, m.species);
    if (m.mega) assert.equal(md.megaFor(species, m.mega)?.name, m.name);
    for (const [nature] of m.spreads) assert.ok(md.nature(nature), nature);
  }
  // Ordered by rank, so a top-N slice is the N best-ranked entries.
  const ranks = USAGE_MD.mons.map((m) => m.rank!);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
});

// ---- Finding a team's regulation ----------------------------------------------------------------------------------

test('regulationIn reads Showdown format ids, format names and "Reg M-D"; unknown regulations are null', () => {
  assert.equal(regulationIn('gen9championsvgc2026regmd'), 'MD');
  assert.equal(regulationIn('gen9championsvgc2026regmdbo3'), 'MD');
  assert.equal(regulationIn('[Gen 9 Champions] VGC 2026 Reg M-D (Bo3)'), 'MD');
  assert.equal(regulationIn('gen9championsvgc2026regmc'), 'MC');
  assert.equal(regulationIn('Regulation M-C'), 'MC');
  assert.equal(regulationIn('reg md'), 'MD');
  assert.equal(regulationIn('gen9championsvgc2026regme'), null, 'a regulation this tool does not support');
  assert.equal(regulationIn('gen9vgc2025regi'), null);
  assert.equal(regulationIn(''), null);
});

test('regulationOfPaste reads only a teambuilder header or a Format: line, never a nickname or a move', () => {
  assert.equal(regulationOfPaste(`=== [gen9championsvgc2026regmd] Folder/Rain ===\n${MC_TEAM}`), 'MD');
  assert.equal(regulationOfPaste(`Format: gen9championsvgc2026regmd\n\n${MC_TEAM}`), 'MD');
  assert.equal(regulationOfPaste(`Format: [Gen 9 Champions] VGC 2026 Reg M-C\n${MD_TEAM}`), 'MC');
  assert.equal(regulationOfPaste(`Reg M-D (Incineroar) @ Sitrus Berry\nAbility: Intimidate\n- Fake Out`), null);
  assert.equal(regulationOfPaste(MD_TEAM), null);
  assert.equal(regulationOfPaste(`=== [gen9vgc2025regi] Old ===\n${MC_TEAM}`), null);
  assert.equal(regulationHeader('MD'), '=== [gen9championsvgc2026regmd] ===');
  assert.equal(regulationOfPaste(regulationHeader('MD', 'Rain')), 'MD');
});

test('a team is M-D when anything on it only M-D allows (species, Mega, or item); otherwise M-C', () => {
  assert.equal(regulationOfSets(parseShowdown(MC_TEAM)), 'MC');
  assert.equal(regulationOfSets(parseShowdown(MD_TEAM)), 'MD');
  assert.ok(onlyInMD('Regidrago'));
  assert.ok(onlyInMD('Tatsugiri-Stretchy-Mega'));
  assert.ok(onlyInMD('Rillaboom', 'Assault Vest'), 'an item M-C banned');
  assert.ok(!onlyInMD('Garchomp', 'Garchompite'));
  assert.equal(regulationOfSets([]), 'MC', 'an empty team is M-C');
});

test('teamRegulationId: the team\'s own value, else the paste\'s header, else its contents', () => {
  const team = newTeam('T', MC_TEAM);
  assert.equal(teamRegulationId(team), 'MC');
  team.paste = MD_TEAM;
  assert.equal(teamRegulationId(team), 'MD');
  team.paste = `=== [gen9championsvgc2026regmd] X ===\n${MC_TEAM}`;
  assert.equal(teamRegulationId(team), 'MD', 'the header names it');
  setRegulation(team, 'MC');
  assert.equal(teamRegulationId(team), 'MC', 'set by hand wins over the header');
  assert.equal(teamRegulation(team).label, 'Reg M-C');
  setRegulation(team, null);
  assert.ok(!('regulation' in team), 'cleared, it is inferred again');
  team.paste = MD_TEAM;
  assert.ok(!('regulation' in team), 'reading the regulation never writes it');
});

// ---- Legality per regulation, and the spreads -----------------------------------------------------------------

test('legality follows the regulation: M-D Pokémon and items are refused in M-C and allowed in M-D', () => {
  const sets = parseShowdown(MD_TEAM);
  const inMC = sets.flatMap((s) => setProblems(s, mc));
  for (const name of ['Regidrago', 'Dondozo', 'Tatsugiri-Stretchy-Mega', 'Latias', 'Heatran']) {
    assert.ok(inMC.some((p) => p.includes(`${name} isn't allowed in VGC 2026 Reg M-C`)), name);
  }
  assert.ok(inMC.some((p) => p.includes("Choice Specs isn't an allowed item")));
  assert.deepEqual(sets.flatMap((s) => setProblems(s, md)), []);
  assert.deepEqual(teamProblems(sets, md), []);
  // An M-C team is legal in both.
  const mcSets = parseShowdown(MC_TEAM);
  assert.deepEqual(mcSets.flatMap((s) => setProblems(s, mc)), []);
  assert.deepEqual(mcSets.flatMap((s) => setProblems(s, md)), []);
});

test('"I can\'t see the spreads": every Pokémon of an M-D team has base stats in its regulation\'s data, and its Stat Points read', () => {
  for (const set of parseShowdown(MD_TEAM)) {
    assert.equal(mc.species(set.species)?.baseStats ?? null, set.species === 'Gholdengo' ? mc.species('Gholdengo')!.baseStats : null,
      `${set.species}: the M-C data (what the Builder used for every team before) has no stats for it, which hid its spread`);
    const species = md.species(set.species);
    assert.ok(species, `${set.species} is in the M-D data`);
    assert.ok(Object.values(species.baseStats).every((v) => v > 0), `${set.species} has base stats`);
    assert.ok(statPoints(set), `${set.species}'s EVs line reads as Stat Points`);
  }
  // M-C teams keep every stat in the M-C data.
  for (const set of parseShowdown(MC_TEAM)) assert.ok(mc.species(set.species)?.baseStats);
});

test('"I can\'t see the spreads", on the page: the Builder shows a stat table with the paste\'s Stat Points', () => {
  const sets = parseShowdown(MD_TEAM);
  const regidrago = sets[0]!;
  const inputs = (html: string): string[] => [...html.matchAll(/<input class="sp-in"[^>]*value="(\d+)"[^>]*>/g)].map((m) => m[0]);
  // In its own regulation: the editable table, the paste's numbers.
  const own = statTable(regidrago, md.species('Regidrago')!, md);
  assert.deepEqual(inputs(own).map((i) => /value="(\d+)"/.exec(i)![1]), ['0', '0', '1', '32', '1', '32']);
  assert.ok(inputs(own).every((i) => !i.includes('disabled')));
  // On a team read as M-C (the bug): the warning AND the table, read-only, from the M-D data.
  const html = notAllowedHTML(regidrago, mc, [mc, md]);
  assert.match(html, /Regidrago isn't allowed in Reg M-C\. It is allowed in Reg M-D/);
  assert.ok(html.includes('class="stat-table"'), 'the stat table is on the page');
  assert.deepEqual(inputs(html).map((i) => /value="(\d+)"/.exec(i)![1]), ['0', '0', '1', '32', '1', '32']);
  assert.ok(inputs(html).every((i) => i.includes('disabled')));
  // With no data that knows it (a typo, or M-D not loaded yet): the Stat Points as pasted, never nothing.
  const bare = notAllowedHTML(regidrago, mc, [mc]);
  assert.ok(!bare.includes('stat-table'));
  assert.match(bare, /SP 1 Def \/ 32 SpA \/ 1 SpD \/ 32 Spe/);
});

test('the Cards editor names gain what only the Showdown data has; the calculator\'s own entries win', () => {
  const calc = makeDex(
    [{ name: 'Garchomp', types: ['Dragon', 'Ground'], base: { hp: 1, atk: 1, def: 1, spa: 1, spd: 1, spe: 1 }, abilities: ['Rough Skin'] }],
    [{ name: 'Earthquake', type: 'Ground', category: 'Physical', bp: 100 }],
    [{ name: 'Life Orb', megaStone: false, berry: false, megaFor: {} }],
    ['Rough Skin'],
  );
  const named = withShowdownNames(calc, MD_DATA);
  assert.deepEqual(named.findSpecies('Garchomp')?.base, { hp: 1, atk: 1, def: 1, spa: 1, spd: 1, spe: 1 }, 'kept from the calculator');
  assert.deepEqual(named.findSpecies('Regidrago')?.base, md.species('Regidrago')!.baseStats);
  assert.ok(named.findSpecies('Latias-Mega'));
  assert.deepEqual(named.findItem('Latiasite')?.megaFor, { Latias: 'Latias-Mega' });
  assert.ok(named.findItem('Choice Specs') && !named.findItem('Choice Specs')!.megaStone);
  assert.ok(named.findMove('Order Up'));
  assert.ok(named.hasAbility("Dragon's Maw"));
});

test('a gameplan says when the calculator ignores an item (Reg M-D items @smogon/calc 0.12.0 lacks), and only then', () => {
  const ready = { enabled: true, status: 'ready', results: new Map(), start: null, native: true } as unknown as Parameters<typeof ignoredItemsHTML>[0];
  const calcKnows = (i: string): boolean => !onlyInMD('', i);
  const sets = [...parseShowdown(MD_TEAM), ...parseShowdown(MC_TEAM)];
  const html = ignoredItemsHTML(ready, sets, calcKnows);
  assert.match(html, /Damage ignores Choice Specs, Tatsugirinite and Latiasite:/);
  assert.equal(ignoredItemsHTML(ready, parseShowdown(MC_TEAM), calcKnows), '', 'nothing to say for an M-C team');
  assert.equal(ignoredItemsHTML(ready, sets, () => true), '', 'gone once the calculator has them');
  assert.equal(ignoredItemsHTML({ enabled: true, status: 'loading' }, sets, calcKnows), '');
});

// ---- Import paths ---------------------------------------------------------------------------------------------

test('bulk import carries the regulation in a teambuilder header\'s format tag', () => {
  const items = splitBulk(`=== [gen9championsvgc2026regmd] Folder/Dragons ===\n${MD_TEAM}\n=== [gen9championsvgc2026regmc] Old ===\n${MC_TEAM}\n---\n${MC_TEAM}`);
  const pastes = items.filter((i) => i.kind === 'paste');
  assert.deepEqual(pastes.map((p) => [p.name ?? '', p.regulation ?? '']), [['Dragons', 'MD'], ['Old', 'MC'], ['', '']]);
});

test('a pokepast.es team whose notes or title name the regulation gets it as a header line', () => {
  const fromNotes = readPokepaste({ title: 'Rain', notes: 'Format: gen9championsvgc2026regmd\nGood luck', paste: MC_TEAM });
  assert.equal(regulationOfPaste(fromNotes.paste), 'MD');
  assert.equal(parseShowdown(fromNotes.paste).length, 2, 'the header line is not a Pokémon');
  assert.equal(regulationOfPaste(readPokepaste({ title: 'Rain gen9championsvgc2026regmd', notes: '', paste: MC_TEAM }).paste), 'MD', 'a format id in the title');
  assert.equal(readPokepaste({ title: 'Rain', notes: 'nothing', paste: MC_TEAM }).paste, MC_TEAM.trimEnd(), 'no note, no change');
});

test('review B-2: prose in a pokepast.es note or title never names the regulation; only an explicit token does', () => {
  // Fable's reproduction: an M-C team whose note mentions M-D in passing got an M-D header, then a stored MD.
  const prose = readPokepaste({ title: 'Vegas top cut', notes: 'Top cut at Vegas. Will need changes once M-D drops', paste: MC_TEAM });
  assert.equal(prose.paste, MC_TEAM.trimEnd(), 'the paste is left alone');
  assert.equal(regulationOfPaste(prose.paste), null);
  for (const title of ['Reg M-D prep', 'M-D Rain', 'for Reg M-D later']) {
    assert.equal(regulationOfPaste(readPokepaste({ title, notes: '', paste: MC_TEAM }).paste), null, title);
  }
  assert.equal(regulationIn('changes once M-D drops'), null, 'a bare M-D is not a format');
  // Explicit tokens still count.
  assert.equal(regulationOfPaste(readPokepaste({ title: 'x', notes: 'Format: [Gen 9 Champions] VGC 2026 Reg M-D', paste: MC_TEAM }).paste), 'MD');
  assert.equal(regulationOfPaste(readPokepaste({ title: 'x', notes: 'gl\nFormat: gen9championsvgc2026regmd', paste: MC_TEAM }).paste), 'MD');
  // And through bulk import nothing is stored for the prose team: the split carries no regulation.
  const items = splitBulk(prose.paste).filter((i) => i.kind === 'paste');
  assert.ok(items.every((i) => !('regulation' in i)));
});

test('review B-1: the SP optimizer says when its answer ignores an item the calculator lacks, like the gameplan banner', () => {
  const calcKnows = (i: string): boolean => !onlyInMD('', i);
  const specs = parseShowdown(MD_TEAM)[1]!; // Gholdengo @ Choice Specs
  const target = parseShowdown(MC_TEAM)[1]!; // Garchomp @ Garchompite
  const items = ignoredItems([specs, target], calcKnows);
  assert.deepEqual(items, ['Choice Specs']);
  const note = ignoredItemsOptimizerNote(items);
  assert.match(note, /This result ignores Choice Specs: the damage calculator doesn't have this item for Champions yet/);
  const av = parseShowdown(`Rillaboom @ Assault Vest
Ability: Grassy Surge
- Fake Out`)[0]!;
  assert.match(ignoredItemsOptimizerNote(ignoredItems([target, av], calcKnows)), /ignores Assault Vest/);
  assert.equal(ignoredItemsOptimizerNote(ignoredItems(parseShowdown(MC_TEAM), calcKnows)), '', 'nothing for M-C items');
  assert.equal(ignoredItemsOptimizerNote(ignoredItems([specs], () => true)), '', 'gone once the calculator has it');
  // The gameplan banner names the same items from the same helper.
  assert.match(ignoredItemsBanner(items), /Damage ignores Choice Specs:/);
});

// ---- The library: old records unchanged, the new field round-trips ----------------------------------------------

const FIXTURE = readFileSync(new URL('./fixtures/library-fork-947a764.json', import.meta.url), 'utf8');

test('an existing library (no regulation anywhere) reads, infers M-C, and writes back byte-for-byte unchanged', () => {
  const raw = JSON.parse(FIXTURE) as unknown;
  const lib = readLibrary(raw);
  for (const t of lib.teams) {
    assert.ok(!('regulation' in t));
    assert.equal(teamRegulationId(t), 'MC');
  }
  assert.deepEqual(JSON.parse(JSON.stringify(writeLibrary(lib, readLibraryStamp(raw)))), raw);
});

test('the regulation field round-trips through storage, export, account records, clones and cross-tab merges', () => {
  const lib = readLibrary(JSON.parse(FIXTURE) as unknown);
  setRegulation(lib.teams[0]!, 'MD');
  const again = readLibrary(JSON.parse(JSON.stringify(writeLibrary(lib))));
  assert.equal(again.teams[0]!.regulation, 'MD');
  assert.ok(!('regulation' in again.teams[1]!));
  // Everything else about the team is as it was.
  assert.deepEqual({ ...again.teams[0]!, regulation: undefined }, { ...lib.teams[0]!, regulation: undefined });

  const file = buildExport(again, { type: 'all' });
  assert.equal(file.regulation, 'mixed');
  assert.equal(file.teams[0]!.regulation, 'MD');
  assert.ok(!('regulation' in file.teams[1]!));
  const back = readExport(JSON.parse(JSON.stringify(file)));
  assert.equal(back.regulationWarning, null);
  assert.equal(back.teams[0]!.regulation, 'MD');
  assert.ok(!('regulation' in back.teams[1]!));

  assert.equal(readTeamFields({ name: 'A', paste: '', regulation: 'MD' }).regulation, 'MD');
  assert.ok(!('regulation' in readTeamFields({ name: 'A', paste: '' })));
  assert.equal(cloneTeam(again.teams[0]!, { name: 'Copy', withPlans: false }).regulation, 'MD');

  // Another tab sets the regulation; this tab, unchanged since loading, takes it.
  const base = snapshotLibrary(lib);
  const local = readLibrary(JSON.parse(JSON.stringify(writeLibrary(lib))));
  const stored = readLibrary(JSON.parse(JSON.stringify(writeLibrary(lib))));
  stored.teams[1]!.regulation = 'MD';
  const merged = reconcileLibrary(base, local, stored);
  assert.equal(merged.library.teams[1]!.regulation, 'MD');
});

test('an unknown regulation value is dropped (the team is inferred), never a reason to refuse the library', () => {
  const lib: Library = readLibrary({ schemaVersion: 2, teams: [{ id: 'a', name: 'Future', paste: MC_TEAM, plans: [], regulation: 'ME' }] });
  assert.equal(lib.teams.length, 1);
  assert.ok(!('regulation' in lib.teams[0]!));
  assert.equal(teamRegulationId(lib.teams[0]!), 'MC');
  // An old export (file-level "MC") gives its teams nothing; a file-level "MD" applies to teams that say nothing.
  const oldFile = { format: 'vgc-gameplan-planner', version: 2, regulation: 'MC', exportedAt: '', teams: [{ name: 'X', paste: MD_TEAM, plans: [] }] };
  const parsed = readExport({ ...oldFile, format: buildExport({ teams: [] }, { type: 'all' }).format });
  assert.ok(!('regulation' in parsed.teams[0]!));
  assert.equal(teamRegulationId(parsed.teams[0]!), 'MD', 'still M-D by its contents');
  const mdFile = readExport({ ...oldFile, format: buildExport({ teams: [] }, { type: 'all' }).format, regulation: 'MD', teams: [{ name: 'Y', paste: MC_TEAM, plans: [] }] });
  assert.equal(mdFile.teams[0]!.regulation, 'MD');
});
