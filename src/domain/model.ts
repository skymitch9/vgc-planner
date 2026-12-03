import { newId } from './ids.ts';
import { REGULATIONS, regulationOfPaste, regulationOfSets } from './regulation.ts';
import type { Regulation, RegulationId } from './regulation.ts';
import { parseShowdown } from './showdown.ts';
import type { FlowNode, Library, Plan, PlanTab, PokemonSet, Sheet, Side, SideSelection, Team, TurnAction } from './types.ts';
import { SIDES, SLOT_KINDS } from './types.ts';

export const emptySideSelection = (): SideSelection => ({ lead: [null, null], back: [null, null] });
export const emptySelection = (): Record<Side, SideSelection> => ({ me: emptySideSelection(), opp: emptySideSelection() });

export function newTeam(name = '', paste = ''): Team {
  return { id: newId(), name: name || 'My team', paste, plans: [] };
}

/**
 * A team's regulation: the one it carries, else the one its paste names in a format header or `Format:` line, else
 * the one its Pokémon and items point to (M-D when anything is M-D only, otherwise M-C). Never stored by reading.
 */
export const teamRegulationId = (team: Pick<Team, 'regulation' | 'paste'>): RegulationId =>
  team.regulation ?? regulationOfPaste(team.paste) ?? regulationOfSets(parseShowdown(team.paste));
export const teamRegulation = (team: Pick<Team, 'regulation' | 'paste'>): Regulation => REGULATIONS[teamRegulationId(team)];

/** Sets (or, with null, clears) the regulation a team is built for. Cleared, it is inferred from the paste again. */
export function setRegulation(team: Team, id: RegulationId | null): void {
  if (id) team.regulation = id;
  else delete team.regulation;
}

/**
 * Drops species from the team's "estimated spread" list: the given ones (their spread was just edited by hand), or
 * all of them when none are given (the paste was replaced). Species no longer on the team are dropped too.
 */
export function clearEstimated(team: Team, species?: readonly string[]): void {
  if (!team.estimatedSpreads) return;
  const onTeam = new Set(parseShowdown(team.paste).map((m) => m.species));
  const keep = species ? team.estimatedSpreads.filter((s) => !species.includes(s) && onTeam.has(s)) : [];
  if (keep.length) team.estimatedSpreads = keep;
  else delete team.estimatedSpreads;
}

/** Sets the team's "estimated spread" species (an empty list removes the field). */
export function setEstimated(team: Team, species: readonly string[]): void {
  if (species.length) team.estimatedSpreads = [...new Set(species)];
  else delete team.estimatedSpreads;
}

export function newTab(name = 'Plan 1'): PlanTab {
  return { id: newId(), name, selection: emptySelection(), children: [] };
}

export function newPlan(name = '', opponentPaste = ''): Plan {
  return { id: newId(), name: name || 'New gameplan', opponent: { name: '', paste: opponentPaste }, tabs: [newTab()] };
}

/** "Plan N" with the first N not already used by a tab of this gameplan. */
export function nextTabName(plan: Plan): string {
  const used = new Set(plan.tabs.map((t) => t.name.trim().toLowerCase()));
  let n = plan.tabs.length + 1;
  while (used.has(`plan ${n}`)) n++;
  return `Plan ${n}`;
}

/** The tab with this id, or the first tab. */
export const findTab = (plan: Plan, id: string | null | undefined): PlanTab => plan.tabs.find((t) => t.id === id) ?? plan.tabs[0]!;

/** A tab together with its gameplan's opponent (see {@link Sheet}). */
export const sheetOf = (plan: Plan, tab: PlanTab): Sheet => ({ ...tab, opponent: plan.opponent });

/** Deep copy of a tab with fresh ids, for "duplicate tab". */
export function cloneTab(tab: PlanTab, name: string): PlanTab {
  const copy = structuredClone(tab);
  copy.id = newId();
  copy.name = name;
  reidNodes(copy.children);
  return copy;
}

/** A copy of one turn (its actions, chance results, title, tags, notes...) with a fresh id and none of its follow-up turns. */
export function copyTurn(turn: FlowNode): FlowNode {
  const { children, ...rest } = turn;
  void children;
  return { ...structuredClone(rest), id: newId(), children: [] };
}

const reidNodes = (list: FlowNode[]): void => list.forEach((n) => { n.id = newId(); reidNodes(n.children); });

/** Every turn in every tab of a gameplan. */
export const countPlanTurns = (plan: Plan): number => plan.tabs.reduce((n, t) => n + countNodes(t.children), 0);

export function newNode(init: Partial<Omit<FlowNode, 'id'>> = {}): FlowNode {
  return { id: newId(), title: '', tags: [], note: '', actions: [], children: [], ...init };
}

export const teamMons = (team: Pick<Team, 'paste'> | null | undefined): PokemonSet[] => parseShowdown(team?.paste);
export const oppMons = (plan: Pick<Plan, 'opponent'> | null | undefined): PokemonSet[] => parseShowdown(plan?.opponent.paste);
export const monsFor = (side: Side, team: Team, plan: Pick<Plan, 'opponent'>): PokemonSet[] => (side === 'me' ? teamMons(team) : oppMons(plan));

export const findTeam = (library: Library, id: string | null | undefined): Team | undefined => library.teams.find((t) => t.id === id);
export const findPlan = (team: Team | undefined, id: string | null | undefined): Plan | undefined => team?.plans.find((p) => p.id === id);

export interface NodeLocation {
  node: FlowNode;
  parent: FlowNode | null;
  /** The array that contains `node` (its parent's children, or the plan's first-level turns). */
  siblings: FlowNode[];
  /** 1 for first-level turns. */
  depth: number;
}

export function findNode(list: FlowNode[], id: string | null | undefined, parent: FlowNode | null = null, depth = 1): NodeLocation | null {
  if (!id) return null;
  for (const node of list) {
    if (node.id === id) return { node, parent, siblings: list, depth };
    const hit = findNode(node.children, id, node, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export const countNodes = (list: readonly FlowNode[]): number => list.reduce((n, node) => n + 1 + countNodes(node.children), 0);

/** Drops lead/back picks that are no longer in the pasted team. */
export function cleanSelection(sel: SideSelection, mons: readonly PokemonSet[]): void {
  const names = new Set(mons.map((m) => m.species));
  for (const kind of SLOT_KINDS) sel[kind] = sel[kind].map((s) => (s && names.has(s) ? s : null));
}

/** Deep copy with fresh ids (gameplan, tabs and turns), for "duplicate gameplan". */
export function clonePlan(plan: Plan): Plan {
  const copy = structuredClone(plan);
  copy.id = newId();
  copy.name = `${plan.name} (copy)`;
  for (const tab of copy.tabs) { tab.id = newId(); reidNodes(tab.children); }
  return copy;
}

/**
 * Deep copy of a team with fresh ids, for "duplicate team": its paste and "estimated spread" labels, and, when
 * `withPlans`, its gameplans under their own names (fresh ids for every gameplan, tab and turn). Shares nothing with
 * the original.
 */
export function cloneTeam(team: Team, options: { name: string; withPlans: boolean }): Team {
  const copy: Team = {
    id: newId(),
    name: options.name,
    paste: team.paste,
    plans: options.withPlans ? team.plans.map((p) => ({ ...clonePlan(p), name: p.name })) : [],
  };
  if (team.estimatedSpreads?.length) copy.estimatedSpreads = [...team.estimatedSpreads];
  if (team.regulation) copy.regulation = team.regulation;
  return copy;
}

/** Drops picks that are no longer in the pasted team, in every tab of every gameplan given. */
export function cleanSelections(plans: readonly Plan[], side: Side, mons: readonly PokemonSet[]): void {
  for (const plan of plans) for (const tab of plan.tabs) cleanSelection(tab.selection[side], mons);
}

/** A new turn starts with the Pokémon that acted in the previous one (or the leads). */
export function seedActions(parent: FlowNode | null, plan: Pick<PlanTab, 'selection'>): TurnAction[] {
  const out: TurnAction[] = [];
  for (const side of SIDES) {
    let mons = parent ? parent.actions.filter((a) => a.side === side && a.mon).map((a) => a.mon) : [];
    if (!mons.length) mons = plan.selection[side].lead.filter((n): n is string => !!n);
    [...new Set(mons)].slice(0, 2).forEach((mon) => out.push({ side, mon, kind: 'move', move: '', target: '' }));
  }
  return out;
}
