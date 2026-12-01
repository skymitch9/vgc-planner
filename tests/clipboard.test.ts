import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { copyText } from '../src/ui/clipboard.ts';

const legacy = (answer: boolean, log: string[]) => (text: string): boolean => { log.push(text); return answer; };

test('the Clipboard API is used where the page has it', async () => {
  const wrote: string[] = [], old: string[] = [];
  assert.equal(await copyText('abc', { clipboard: { writeText: async (t) => { wrote.push(t); } }, legacy: legacy(true, old) }), true);
  assert.deepEqual([wrote, old], [['abc'], []]);
});

test('a plain http page has no Clipboard API: the copy command is used, in the same turn as the click', async () => {
  const old: string[] = [];
  const done = copyText('abc', { clipboard: undefined, legacy: legacy(true, old) });
  assert.deepEqual(old, ['abc']); // before any await: later the browser no longer counts it as the user's click
  assert.equal(await done, true);
});

test('a refused Clipboard API falls back to the copy command', async () => {
  const old: string[] = [];
  const clipboard = { writeText: () => Promise.reject(new Error('denied')) };
  assert.equal(await copyText('abc', { clipboard, legacy: legacy(true, old) }), true);
  assert.deepEqual(old, ['abc']);
});

test('false, never an exception, when nothing works', async () => {
  const clipboard = { writeText: () => Promise.reject(new Error('denied')) };
  assert.equal(await copyText('abc', { clipboard, legacy: () => false }), false);
  assert.equal(await copyText('abc', { clipboard: undefined, legacy: () => { throw new Error('gone'); } }), false);
});

test('no other file calls navigator.clipboard itself (it is undefined on a plain http page)', () => {
  const root = join(import.meta.dirname, '../src');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length > 30);
  const users = files.filter((f) => readFileSync(join(root, f), 'utf8').includes('navigator.clipboard'));
  assert.deepEqual(users, [join('ui', 'clipboard.ts')]);
});
