import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config, defaultFeedUrl } from '../src/config.ts';
import { resolvePaste } from '../src/domain/team-feed.ts';
import { checkFeedUrl } from '../src/infra/team-feed.ts';

test('without VITE_TEAM_FEED_URL the default feed is what it always was', () => {
  for (const unset of [undefined, '', '  ']) {
    assert.equal(defaultFeedUrl(unset, true, 'http://localhost:5173'), 'http://localhost:4400/feed.json');
    assert.equal(defaultFeedUrl(unset, false, 'https://app.example'), '');
  }
  assert.equal(config.teamFeed.defaultUrl, '', 'outside Vite there is no default');
});

test('a path is a feed on the page’s own site, usable by the picker and by the pastes', () => {
  const url = defaultFeedUrl('/vgc-meta/feed.json', false, 'https://app.example:8443');
  assert.equal(url, 'https://app.example:8443/vgc-meta/feed.json');
  assert.equal(checkFeedUrl(url), url);
  assert.equal(resolvePaste(url, { paste: 'pastes/a-1.txt' }), 'https://app.example:8443/vgc-meta/pastes/a-1.txt');
});

test('a full address is used as it is; a path with no page to resolve it against means no default', () => {
  assert.equal(defaultFeedUrl('https://feeds.example/feed.json', true, 'http://localhost:5173'), 'https://feeds.example/feed.json');
  assert.equal(defaultFeedUrl('/vgc-meta/feed.json', false, undefined), '');
  // What Git Bash on Windows makes of "/vgc-meta/feed.json" given as a build argument.
  assert.equal(defaultFeedUrl('C:/Program Files/Git/vgc-meta/feed.json', false, 'https://app.example'), '');
});
