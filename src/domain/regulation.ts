/**
 * The regulations the tool supports, and how a team's regulation is found. Add an entry to REGULATIONS (and its data
 * file, `npm run champions-data -- <showdown> --reg <id>`) when a new regulation arrives.
 *
 * A team's regulation is `team.regulation` when it was set (picked by hand, or read from a format header / pokepaste
 * note on import), otherwise inferred from what the team holds: anything only Reg M-D allows makes it M-D, and
 * everything else stays M-C, the regulation every team made before 2026-12-03 was built for. The inferred value is
 * never written back, so an old library loads unchanged.
 */
import { toID } from './strings.ts';

export type RegulationId = 'MC' | 'MD';

export interface Regulation {
  id: RegulationId;
  label: string;
  /** Pokémon Showdown's format id, as in a teambuilder header `=== [gen9championsvgc2026regmc] … ===`. */
  showdown: string;
  /** Team rule used for warnings (not enforced). */
  maxMegas: number;
  teamSize: number;
  /**
   * The regulation whose usage stats stand in for this one's, while it has none of its own (a new regulation before
   * any usage data exists). Absent when the regulation has its own; Reg M-D has had its own since 2026-12-15
   * (src/data/usage-md.json, from Pokémon Champions Battle Data).
   */
  usageFrom?: RegulationId;
}

export const REGULATIONS: Readonly<Record<RegulationId, Regulation>> = {
  MC: { id: 'MC', label: 'Reg M-C', showdown: 'gen9championsvgc2026regmc', maxMegas: 2, teamSize: 6 },
  MD: { id: 'MD', label: 'Reg M-D', showdown: 'gen9championsvgc2026regmd', maxMegas: 2, teamSize: 6 },
};
export const REGULATION_IDS: readonly RegulationId[] = ['MC', 'MD'];

/** The regulation of a team that says nothing about it and holds nothing newer: every team made before Reg M-D. */
export const DEFAULT_REGULATION: RegulationId = 'MC';

/** The rules every supported regulation shares (team size, Megas): for code with no team in hand. */
export const REGULATION = REGULATIONS[DEFAULT_REGULATION];

export const isRegulationId = (v: unknown): v is RegulationId => typeof v === 'string' && (REGULATION_IDS as readonly string[]).includes(v);

/** Only a Showdown format id ("gen9championsvgc2026regmd"): the one token prose never contains by accident. */
export function regulationFormatId(text: string | null | undefined): RegulationId | null {
  const reg = /gen9champions\w*?reg(m[a-z])/i.exec(String(text ?? ''))?.[1]?.toUpperCase();
  return isRegulationId(reg) ? reg : null;
}

/**
 * The regulation named in a format tag or `Format:` line: a Showdown format id ("gen9championsvgc2026regmd"), a format
 * name ("[Gen 9 Champions] VGC 2026 Reg M-D"), or "Reg M-D" / "Regulation M-D". Null when none is named or the text
 * names a regulation this tool doesn't support. Never called on prose, and a bare "M-D" never counts (review B-2:
 * "changes once M-D drops" named a regulation nobody chose).
 */
export function regulationIn(text: string | null | undefined): RegulationId | null {
  const t = String(text ?? '');
  const id = regulationFormatId(t) ?? /\breg(?:ulation)?[\s._-]*(m)[\s._-]*([a-z])\b/i.exec(t)?.slice(1).join('');
  const reg = id?.toUpperCase();
  return isRegulationId(reg) ? reg : null;
}

/**
 * The regulation a paste says it is for: a teambuilder header (`=== [gen9championsvgc2026regmd] Name ===`) or a
 * `Format:` line (Showdown exports and pokepast.es notes). Only those two places are read, so a nickname or a
 * move name can never decide it. Null when neither names one.
 */
export function regulationOfPaste(paste: string | null | undefined): RegulationId | null {
  for (const raw of String(paste ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^===\s*\[([^\]]*)\]/.exec(line);
    if (header) { const r = regulationIn(header[1]); if (r) return r; continue; }
    const format = /^format\s*:\s*(.+)$/i.exec(line);
    if (format) { const r = regulationIn(format[1]); if (r) return r; }
  }
  return null;
}

/** A teambuilder header line naming the regulation, for pastes that carry it in a note instead (pokepast.es). */
export const regulationHeader = (id: RegulationId, name = ''): string => `=== [${REGULATIONS[id].showdown}] ${name.trim()} ===`.replace(/\s+===$/, ' ===');

/**
 * What only Reg M-D allows (Showdown ids). A team holding any of it is M-D unless it says otherwise. Checked against
 * the two data files by tests/regulation.test.ts, so it can't drift from them.
 */
export const MD_ONLY = {
  species: [
    'grumpig', 'flygon', 'zangoose', 'seviper', 'kecleon', 'regirock', 'regice', 'registeel', 'latias', 'latios', 'porygonz',
    'heatran', 'regigigas', 'cryogonal', 'cobalion', 'terrakion', 'virizion', 'greninjabond', 'regieleki', 'regidrago',
    'grafaiai', 'flamigo', 'dondozo', 'tatsugiri', 'tatsugiridroopy', 'tatsugiristretchy',
  ],
  megas: ['latiasmega', 'latiosmega', 'heatranmega', 'tatsugiricurlymega', 'tatsugiridroopymega', 'tatsugiristretchymega'],
  items: [
    'adrenalineorb', 'assaultvest', 'choiceband', 'choicespecs', 'flameorb', 'heatranite', 'latiasite', 'latiosite',
    'mirrorherb', 'tatsugirinite', 'toxicorb', 'weaknesspolicy',
  ],
} as const;
const MD_SPECIES = new Set<string>([...MD_ONLY.species, ...MD_ONLY.megas, 'tatsugiricurly']);
const MD_ITEMS = new Set<string>(MD_ONLY.items);

/** True when a Pokémon (species as pasted, item) is only allowed from Reg M-D on. */
export const onlyInMD = (species: string, item = ''): boolean => MD_SPECIES.has(toID(species)) || MD_ITEMS.has(toID(item));

/** The regulation a team's contents point to: M-D when anything on it is M-D only, else the default. */
export const regulationOfSets = (sets: readonly { species: string; item: string }[]): RegulationId =>
  (sets.some((s) => onlyInMD(s.species, s.item)) ? 'MD' : DEFAULT_REGULATION);
