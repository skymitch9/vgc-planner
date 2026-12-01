interface ImportMetaEnv {
  /** Where sprites are served from. Defaults to "/sprites" (self-hosted); see README. */
  readonly VITE_SPRITE_BASE_URL?: string;
  /**
   * The feed the Top teams picker starts with: a full address, or a path on the app's own site ("/vgc-meta/feed.json",
   * the Docker image's proxy). Unset or empty keeps the default (see config.ts).
   */
  readonly VITE_TEAM_FEED_URL?: string;
  /** Set by Vite: true under `vite` (the dev server), false in builds. */
  readonly DEV?: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
