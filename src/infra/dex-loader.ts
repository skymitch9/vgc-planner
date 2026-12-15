import type { Dex, DexData, UsageData } from '../domain/dex.ts';
import { DEFAULT_REGULATION, REGULATIONS } from '../domain/regulation.ts';
import type { RegulationId } from '../domain/regulation.ts';

const loaded = new Map<RegulationId, Dex>();
const pending = new Map<RegulationId, Promise<Dex>>();

/** The legality and usage data for a regulation, once loaded (null before). */
export const currentDex = (reg: RegulationId = DEFAULT_REGULATION): Dex | null => loaded.get(reg) ?? null;

/** Any regulation's data that has loaded (for what every regulation shares, such as a move's type). */
export const anyDex = (): Dex | null => loaded.get(DEFAULT_REGULATION) ?? [...loaded.values()][0] ?? null;

/** Each regulation's legality data, in its own chunk. */
const LEGALITY: Record<RegulationId, () => Promise<{ default: unknown }>> = {
  MC: () => import('../data/champions-mc.json'),
  MD: () => import('../data/champions-md.json'),
};
/** Usage stats by regulation; a regulation without its own uses the one named in its `usageFrom` (see regulation.ts). */
const USAGE: Partial<Record<RegulationId, () => Promise<{ default: unknown }>>> = {
  MC: () => import('../data/usage-mc.json'),
  MD: () => import('../data/usage-md.json'),
};

/**
 * Loads a regulation's legality data and usage stats. Dynamic imports keep them (about 400 KB each) in their own
 * chunks, downloaded the first time a team of that regulation is shown rather than with the app.
 */
export function loadDex(reg: RegulationId = DEFAULT_REGULATION): Promise<Dex> {
  let job = pending.get(reg);
  if (!job) {
    const usageReg = REGULATIONS[reg].usageFrom ?? reg;
    job = Promise.all([LEGALITY[reg](), USAGE[usageReg]?.() ?? Promise.resolve(null), import('../domain/dex.ts')])
      .then(([data, usage, mod]) => {
        const dex = new mod.Dex(data.default as DexData, (usage?.default ?? null) as UsageData | null);
        loaded.set(reg, dex);
        return dex;
      });
    job.catch(() => { pending.delete(reg); });
    pending.set(reg, job);
  }
  return job;
}
