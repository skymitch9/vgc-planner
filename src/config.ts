/**
 * Build-time configuration. Values come from Vite env files (`.env.development`, `.env.production`) or the
 * environment of the build; `import.meta.env` is undefined outside Vite (e.g. in Node tests), hence the guards.
 */
const env = import.meta.env as ImportMetaEnv | undefined;

const LOCAL_DEV_FEED = 'http://localhost:4400/feed.json';

/**
 * The team feed a build starts with. A path ("/vgc-meta/feed.json") means "on this site": it is made absolute with
 * the page's address, so one build works from a desktop and from a phone, where "localhost" is another machine.
 * Without a setting: the local feed in development, none in production builds.
 */
export function defaultFeedUrl(setting: string | undefined, dev: boolean, origin: string | undefined): string {
  const text = setting?.trim() ?? '';
  if (!text) return dev ? LOCAL_DEV_FEED : '';
  try {
    const url = new URL(text, origin);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}

export const config = {
  sprites: {
    /** Base URL for Pokémon and item icons. The local copy in public/sprites (npm run sprites), unless a CDN is set. */
    baseUrl: (env?.VITE_SPRITE_BASE_URL ?? '/sprites').replace(/\/+$/, ''),
    pokemonDir: 'pokemon-champions',
    itemDir: 'items',
    extension: 'webp',
    /** Showdown species names that have a differently named sprite file. */
    fileAliases: { Aegislash: 'Aegislash-Shield' } as Readonly<Record<string, string>>,
  },
  storage: {
    libraryKey: 'vgc-planner:library',
    prefsKey: 'vgc-planner:prefs',
    /** The player's own details for the official team list: this device only, never in the library or an export. */
    playerDetailsKey: 'vgc-planner:player-details',
    /** Key used before the project was restructured; read once so existing data is not lost. */
    legacyKey: 'vgc-gameplan-planner:v1',
    /** Delay before changes are written, so typing doesn't write on every keystroke. */
    saveDelayMs: 200,
  },
  zoom: { min: 0.4, max: 1.6, step: 0.1 },
  teamFeed: {
    /**
     * The feed the "★ Top teams" picker opens with until the user picks one. None in production builds: a team feed
     * is something the user chooses. In development, a feed served locally (e.g. `npx serve <dir> -l 4400 --cors`).
     * `VITE_TEAM_FEED_URL` at build time replaces either.
     */
    defaultUrl: defaultFeedUrl(env?.VITE_TEAM_FEED_URL, env?.DEV ?? false, globalThis.location?.origin),
    timeoutMs: 15_000,
    /** Size caps for what a feed site sends back. */
    maxFeedChars: 3_000_000,
    maxPasteChars: 20_000,
  },
  backupUrl: {
    /** Fetching a backup file from a web address (Import dialog, `?import=` links). */
    timeoutMs: 15_000,
    /** The same cap as a chosen backup file. */
    maxBytes: 2_000_000,
  },
} as const;
