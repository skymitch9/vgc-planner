/**
 * KNOWN_ISSUES KI-8, per turn (2026-12-03): @smogon/calc 0.12.0 ignores the 12 items Reg M-C banned (Choice Specs,
 * Choice Band, Assault Vest...) and has no data for the 26 Pokémon Reg M-D added. A gameplan marks each hit, and each
 * turn card, whose damage ignores an item, and a turn it can't work out says "no calc data" instead of an error.
 * Runs the real calculator (the damage itself is its job); the "does it have this item" question is answered from
 * Reg M-D's list, so the tests don't depend on which release is installed.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as calc from '@smogon/calc';
import { newNode, newPlan, newTeam, sheetOf } from '../src/domain/model.ts';
import { onlyInMD } from '../src/domain/regulation.ts';
import type { CalcLib } from '../src/domain/simulation/calc-types.ts';
import { createEngine } from '../src/domain/simulation/engine.ts';
import type { LogEntry, TurnResult } from '../src/domain/simulation/log.ts';
import { simulateSheet } from '../src/domain/simulation/plan.ts';
import type { FlowNode, Side, TurnAction } from '../src/domain/types.ts';
import type { SimView } from '../src/state/sim-service.ts';
import { hitItemGaps, turnItemGaps } from '../src/ui/calc-gaps.ts';
import { resultHTML, summaryHTML } from '../src/ui/views/result-card.ts';

const engine = createEngine(calc as unknown as CalcLib);
/** The calculator lacks exactly what Reg M-D added (true of 0.12.0, measured: KNOWN_ISSUES KI-8). */
const calcKnows = (item: string): boolean => !onlyInMD('', item);

const mon = (name: string, ability: string, moves: string[], item = ''): string =>
  `${name}${item ? ` @ ${item}` : ''}\nAbility: ${ability}\nLevel: 50\nEVs: 32 HP / 32 Atk / 32 SpA / 2 Spe\nHardy Nature\n${moves.map((m) => `- ${m}`).join('\n')}`;
const paste = (...mons: string[]): string => mons.join('\n\n');
const act = (side: Side, who: string, move: string, target = ''): TurnAction => ({ side, mon: who, kind: 'move', move, target });

const GHOLDENGO = (item = 'Choice Specs'): string => mon('Gholdengo', 'Good as Gold', ['Shadow Ball', 'Protect'], item);
const GARCHOMP = mon('Garchomp', 'Rough Skin', ['Dragon Claw', 'Knock Off', 'Protect'], 'Life Orb');
const RILLABOOM = mon('Rillaboom', 'Grassy Surge', ['Wood Hammer', 'Protect'], 'Assault Vest');
const INCINEROAR = mon('Incineroar', 'Intimidate', ['Flare Blitz', 'Protect'], 'Sitrus Berry');
const REGIDRAGO = mon('Regidrago', "Dragon's Maw", ['Dragon Energy', 'Protect'], 'Life Orb');
const SINISTCHA = mon('Sinistcha', 'Hospitality', ['Matcha Gotcha', 'Protect'], 'Sitrus Berry');

/** One gameplan tab with these leads and turns, simulated by the real calculator, as the plan view gets it. */
function play(me: string, opp: string, leads: { me: string[]; opp: string[] }, back: { me: string[]; opp: string[] }, turns: FlowNode[]): { sim: Extract<SimView, { status: 'ready' }>; get: (n: FlowNode) => TurnResult } {
  const team = newTeam('T', me);
  const gameplan = newPlan('p', opp);
  const plan = sheetOf(gameplan, gameplan.tabs[0]!);
  plan.selection.me = { lead: leads.me, back: back.me };
  plan.selection.opp = { lead: leads.opp, back: back.opp };
  plan.children = turns;
  const { results, start } = simulateSheet(engine, team, plan);
  return { sim: { enabled: true, status: 'ready', results, start, native: engine.native }, get: (n) => results.get(n.id)! };
}

const hitOn = (log: readonly LogEntry[], who: string, move: string) => {
  const e = log.find((l): l is Extract<LogEntry, { type: 'hit' }> => l.type === 'hit' && l.mon === who && l.move === move);
  assert.ok(e, `${who} used ${move}`);
  return e;
};

test('KI-8: a Choice Specs hit is marked "damage understated" on the turn card and in its log; other hits are not', () => {
  const turn = newNode({ actions: [
    act('me', 'Gholdengo', 'Shadow Ball', 'Incineroar'), act('me', 'Garchomp', 'Dragon Claw', 'Rillaboom'),
    act('opp', 'Rillaboom', 'Protect'), act('opp', 'Incineroar', 'Flare Blitz', 'Gholdengo'),
  ] });
  const { sim, get } = play(paste(GHOLDENGO(), GARCHOMP), paste(RILLABOOM, INCINEROAR),
    { me: ['Gholdengo', 'Garchomp'], opp: ['Rillaboom', 'Incineroar'] }, { me: [], opp: [] }, [turn]);
  const r = get(turn);
  assert.equal(r.status, 'ready', JSON.stringify(r));
  if (r.status !== 'ready') return;
  const ball = hitOn(r.log, 'Gholdengo', 'Shadow Ball');
  assert.equal(ball.category, 'Special');
  assert.equal(ball.results[0]?.attackerItem, 'Choice Specs', 'the item the calculator was given is on the hit');
  assert.deepEqual(turnItemGaps(r, calcKnows), [{ item: 'Choice Specs', effect: 'understated' }]);

  const summary = summaryHTML(turn, sim, sim.start, {}, calcKnows);
  assert.match(summary, /class="gap-chip"[^>]*>item ignored: Choice Specs — damage understated</);
  const log = resultHTML(turn, sim, sim.start, {}, calcKnows);
  assert.match(log, /Incineroar <span class="dmg">[^<]+<\/span>.*item ignored: Choice Specs — damage understated/);
  assert.equal((log.match(/gap-chip/g) ?? []).length, 1, 'only the Specs hit: Life Orb and Sitrus Berry are known, and Dragon Claw into the Vest is physical');

  // Once the calculator has the item, the marks go away by themselves; without a lookup nothing is marked.
  assert.doesNotMatch(summaryHTML(turn, sim, sim.start, {}, () => true), /gap-chip/);
  assert.doesNotMatch(resultHTML(turn, sim, sim.start), /gap-chip/);
});

test('KI-8: a Choice Specs move that has no effect (Thunderbolt into Garchomp) is not marked, on the card or in the log', () => {
  const turn = newNode({ actions: [
    act('me', 'Gholdengo', 'Thunderbolt', 'Garchomp'), act('me', 'Rillaboom', 'Wood Hammer', 'Incineroar'),
    act('opp', 'Garchomp', 'Dragon Claw', 'Rillaboom'), act('opp', 'Incineroar', 'Flare Blitz', 'Rillaboom'),
  ] });
  const { sim, get } = play(paste(mon('Gholdengo', 'Good as Gold', ['Thunderbolt'], 'Choice Specs'), mon('Rillaboom', 'Grassy Surge', ['Wood Hammer'])),
    paste(GARCHOMP, INCINEROAR), { me: ['Gholdengo', 'Rillaboom'], opp: ['Garchomp', 'Incineroar'] }, { me: [], opp: [] }, [turn]);
  const r = get(turn);
  assert.equal(r.status, 'ready', JSON.stringify(r));
  if (r.status !== 'ready') return;
  assert.equal(hitOn(r.log, 'Gholdengo', 'Thunderbolt').results[0]?.immune, true);
  assert.doesNotMatch(summaryHTML(turn, sim, sim.start, {}, calcKnows), /gap-chip/);
  assert.doesNotMatch(resultHTML(turn, sim, sim.start, {}, calcKnows), /gap-chip/);
});

test('KI-8: the same hit with Life Orb is not marked', () => {
  const turn = newNode({ actions: [
    act('me', 'Gholdengo', 'Shadow Ball', 'Incineroar'), act('me', 'Garchomp', 'Protect'),
    act('opp', 'Rillaboom', 'Protect'), act('opp', 'Incineroar', 'Flare Blitz', 'Gholdengo'),
  ] });
  const { sim, get } = play(paste(GHOLDENGO('Life Orb'), GARCHOMP), paste(RILLABOOM, INCINEROAR),
    { me: ['Gholdengo', 'Garchomp'], opp: ['Rillaboom', 'Incineroar'] }, { me: [], opp: [] }, [turn]);
  assert.equal(get(turn).status, 'ready');
  assert.doesNotMatch(summaryHTML(turn, sim, sim.start, {}, calcKnows) + resultHTML(turn, sim, sim.start, {}, calcKnows), /gap-chip/);
});

test('KI-8: Assault Vest on the target of a special move is "damage overstated"; a physical move into it is not marked', () => {
  const turn = newNode({ actions: [
    act('me', 'Gholdengo', 'Shadow Ball', 'Rillaboom'), act('me', 'Garchomp', 'Dragon Claw', 'Rillaboom'),
    act('opp', 'Rillaboom', 'Wood Hammer', 'Garchomp'), act('opp', 'Incineroar', 'Protect'),
  ] });
  const { sim, get } = play(paste(GHOLDENGO('Life Orb'), GARCHOMP), paste(RILLABOOM, INCINEROAR),
    { me: ['Gholdengo', 'Garchomp'], opp: ['Rillaboom', 'Incineroar'] }, { me: [], opp: [] }, [turn]);
  const r = get(turn);
  assert.equal(r.status, 'ready', JSON.stringify(r));
  if (r.status !== 'ready') return;
  assert.deepEqual(turnItemGaps(r, calcKnows), [{ item: 'Assault Vest', effect: 'overstated' }]);
  const log = resultHTML(turn, sim, sim.start, {}, calcKnows);
  assert.match(log, /item ignored: Assault Vest — damage overstated/);
  assert.doesNotMatch(log, /understated/);
  assert.equal((log.match(/gap-chip/g) ?? []).length, 1, 'Dragon Claw into the Vest is unaffected');
});

test('KI-8: an item knocked off before the hit is not marked', () => {
  // Garchomp (faster) knocks off Gholdengo's Specs before it moves.
  const turn = newNode({ actions: [
    act('me', 'Gholdengo', 'Shadow Ball', 'Incineroar'), act('me', 'Rillaboom', 'Protect'),
    act('opp', 'Garchomp', 'Knock Off', 'Gholdengo'), act('opp', 'Incineroar', 'Flare Blitz', 'Rillaboom'),
  ] });
  const { sim, get } = play(paste(GHOLDENGO(), RILLABOOM), paste(GARCHOMP, INCINEROAR),
    { me: ['Gholdengo', 'Rillaboom'], opp: ['Garchomp', 'Incineroar'] }, { me: [], opp: [] }, [turn]);
  const r = get(turn);
  assert.equal(r.status, 'ready', JSON.stringify(r));
  if (r.status !== 'ready') return;
  assert.ok(r.log.findIndex((l) => l.type === 'hit' && l.move === 'Knock Off') < r.log.findIndex((l) => l.type === 'hit' && l.move === 'Shadow Ball'), 'Knock Off goes first');
  assert.equal(r.end.find((x) => x.name === 'Gholdengo')?.lostItem, 'Choice Specs');
  assert.equal(hitOn(r.log, 'Gholdengo', 'Shadow Ball').results[0]?.attackerItem, undefined);
  assert.doesNotMatch(summaryHTML(turn, sim, sim.start, {}, calcKnows), /Choice Specs/);
});

test('KI-8: which hits an ignored item changes, and in which direction', () => {
  const dealt = { minPct: 40, maxPct: 48 };
  const gaps = (attackerItem: string, targetItem: string, move: string, category?: string) =>
    hitItemGaps({ ...dealt, attackerItem, targetItem }, move, category, calcKnows);
  assert.deepEqual(gaps('Choice Band', '', 'Earthquake', 'Physical'), [{ item: 'Choice Band', effect: 'understated' }]);
  assert.deepEqual(gaps('Choice Band', '', 'Body Press', 'Physical'), [], 'Body Press attacks with Defense');
  assert.deepEqual(gaps('Choice Band', '', 'Shadow Ball', 'Special'), []);
  assert.deepEqual(gaps('Choice Specs', '', 'Earthquake', 'Physical'), []);
  assert.deepEqual(gaps('', 'Assault Vest', 'Psyshock', 'Special'), [], 'Psyshock hits Defense');
  assert.deepEqual(gaps('Assault Vest', '', 'Shadow Ball', 'Special'), [], 'the Vest on the attacker changes nothing');
  assert.deepEqual(gaps('', 'Choice Specs', 'Shadow Ball', 'Special'), [], 'Specs on the target changes nothing');
  // The planner applies these itself, or they don't touch damage: the page banner names them, hits aren't marked.
  for (const item of ['Weakness Policy', 'Mirror Herb', 'Adrenaline Orb', 'Latiasite']) {
    assert.deepEqual(gaps(item, item, 'Shadow Ball', 'Special'), [], item);
  }
  // An item the calculator lacks with no known role, or no category: not exact, either way.
  const unknown = (i: string): boolean => i !== 'Mystery Charm' && calcKnows(i);
  assert.deepEqual(hitItemGaps({ ...dealt, attackerItem: 'Mystery Charm' }, 'Tackle', 'Physical', unknown), [{ item: 'Mystery Charm', effect: 'may be off' }]);
  // No damage shown, no mark (the card and the log agree).
  for (const shown of [{ immune: true }, { substitute: 'hit' as const }, { protected: true }, { missed: true }, {}]) {
    assert.deepEqual(hitItemGaps({ ...shown, attackerItem: 'Choice Specs' }, 'Shadow Ball', 'Special', calcKnows), [], JSON.stringify(shown));
  }
  assert.deepEqual(gaps('Choice Specs', '', 'Shadow Ball'), [{ item: 'Choice Specs', effect: 'may be off' }]);
});

test('KI-8: a turn with a Reg M-D newcomer on the field says "no calc data", not an error; in the back it works', () => {
  const first = newNode({ actions: [
    act('me', 'Gholdengo', 'Shadow Ball', 'Incineroar'), act('me', 'Regidrago', 'Dragon Energy', 'Incineroar'),
    act('opp', 'Rillaboom', 'Protect'), act('opp', 'Incineroar', 'Protect'),
  ] });
  const next = newNode({ actions: [] });
  first.children.push(next);
  const { sim, get } = play(paste(GHOLDENGO('Life Orb'), REGIDRAGO, GARCHOMP), paste(RILLABOOM, INCINEROAR),
    { me: ['Gholdengo', 'Regidrago'], opp: ['Rillaboom', 'Incineroar'] }, { me: ['Garchomp'], opp: [] }, [first]);
  assert.deepEqual(get(first), { status: 'error', message: "Regidrago isn't in the calculator's data", noCalc: 'Regidrago' });
  assert.deepEqual(get(next), { status: 'blocked', noCalc: 'Regidrago' });

  const card = summaryHTML(first, sim, sim.start);
  assert.match(card, /class="sum-msg nocalc"[^>]*>No calc data: Regidrago</);
  assert.doesNotMatch(card, /\bbad\b/, 'not shown as a fault');
  assert.match(resultHTML(first, sim, sim.start), /No calc data: Regidrago isn&#39;t in the damage calculator&#39;s data for Champions yet/);
  // The turn after it can't run either; it says why, instead of "finish the previous turn".
  assert.match(summaryHTML(next, sim, null), /No calc data: Regidrago \(earlier turn\)/);
  assert.doesNotMatch(summaryHTML(next, sim, null), /Finish the previous turn/);

  // The same team with Regidrago in the back: the turn has a result.
  const back = newNode({ actions: [
    act('me', 'Gholdengo', 'Shadow Ball', 'Incineroar'), act('me', 'Garchomp', 'Protect'),
    act('opp', 'Rillaboom', 'Protect'), act('opp', 'Incineroar', 'Protect'),
  ] });
  const benched = play(paste(GHOLDENGO('Life Orb'), REGIDRAGO, GARCHOMP), paste(RILLABOOM, INCINEROAR),
    { me: ['Gholdengo', 'Garchomp'], opp: ['Rillaboom', 'Incineroar'] }, { me: ['Regidrago'], opp: [] }, [back]);
  assert.equal(benched.get(back).status, 'ready');
});

test('KI-8: an entry ability that needs a newcomer (Hospitality) gives "no calc data" turns, not a whole-plan error', () => {
  const first = newNode({ actions: [
    act('me', 'Sinistcha', 'Protect'), act('me', 'Regidrago', 'Protect'),
    act('opp', 'Rillaboom', 'Protect'), act('opp', 'Incineroar', 'Protect'),
  ] });
  const next = newNode({ actions: [] });
  first.children.push(next);
  // Before: simulateSheet threw from the entry abilities, and the whole plan read "Turn results aren't available".
  const { sim, get } = play(paste(SINISTCHA, REGIDRAGO), paste(RILLABOOM, INCINEROAR),
    { me: ['Sinistcha', 'Regidrago'], opp: ['Rillaboom', 'Incineroar'] }, { me: [], opp: [] }, [first]);
  assert.equal(get(first).status, 'error');
  assert.equal((get(first) as { noCalc?: string }).noCalc, 'Regidrago');
  assert.deepEqual(get(next), { status: 'blocked', noCalc: 'Regidrago' });
  assert.deepEqual(sim.start.active, { me: ['Sinistcha', 'Regidrago'], opp: ['Rillaboom', 'Incineroar'] }, 'the leads are still known');
  assert.match(summaryHTML(first, sim, sim.start), /No calc data: Regidrago/);
});

test('KI-8 review C-1: Flame Orb and Toxic Orb are marked "may be off" (nothing applies them, so Guts / Facade / burn damage is wrong)', () => {
  const dealt = { minPct: 40, maxPct: 48 };
  for (const item of ['Flame Orb', 'Toxic Orb']) {
    assert.deepEqual(hitItemGaps({ ...dealt, attackerItem: item }, 'Facade', 'Physical', calcKnows), [{ item, effect: 'may be off' }], `${item} on the attacker`);
    assert.deepEqual(hitItemGaps({ ...dealt, targetItem: item }, 'Shadow Ball', 'Special', calcKnows), [{ item, effect: 'may be off' }], `${item} on the target`);
  }
  // Through a real turn: a Flame Orb Garchomp's Dragon Claw is marked on the card.
  const turn = newNode({ actions: [
    act('me', 'Gholdengo', 'Protect'), act('me', 'Garchomp', 'Dragon Claw', 'Incineroar'),
    act('opp', 'Rillaboom', 'Wood Hammer', 'Gholdengo'), act('opp', 'Incineroar', 'Flare Blitz', 'Gholdengo'),
  ] });
  const { sim, get } = play(paste(GHOLDENGO('Life Orb'), mon('Garchomp', 'Rough Skin', ['Dragon Claw'], 'Flame Orb')), paste(RILLABOOM, INCINEROAR),
    { me: ['Gholdengo', 'Garchomp'], opp: ['Rillaboom', 'Incineroar'] }, { me: [], opp: [] }, [turn]);
  assert.equal(get(turn).status, 'ready', JSON.stringify(get(turn)));
  assert.match(summaryHTML(turn, sim, sim.start, {}, calcKnows), /item ignored: Flame Orb — damage may be off/);
});
