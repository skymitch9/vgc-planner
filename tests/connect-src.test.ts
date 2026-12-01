import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addConnectSrc } from '../deploy/connect-src.ts';

const deploy = (name: string): string => fileURLToPath(new URL(`../deploy/${name}`, import.meta.url));
const shipped = readFileSync(deploy('security-headers.inc'), 'utf8');
const policy = (headers: string): string => /Content-Security-Policy "([^"]*)"/.exec(headers)?.[1] ?? '';

test('an origin is added to connect-src of the shipped headers, and nothing else changes', () => {
  for (const origin of ['http://127.0.0.1:4410', 'http://localhost:4410', 'https://name.example', 'https://name.example:8443']) {
    const out = addConnectSrc(shipped, ` ${origin} `);
    assert.ok(policy(out).includes(`connect-src 'self' ${origin} https://cloudflareinsights.com `));
    assert.equal(out.replace(`${origin} `, ''), shipped);
  }
});

test('anything but one exact origin is refused: it would land inside an nginx directive', () => {
  for (const bad of ['*', 'https:', 'https://*.example', 'https://a.example/path', 'https://a.example https://b.example', 'https://a.example;', "'unsafe-inline'",
    'https://a.example" always; return 200 "', 'http://name.example', 'http://127.0.0.1.example', 'ws://localhost:1', 'https://a.example\nx']) {
    assert.throws(() => addConnectSrc(shipped, bad), /not one exact origin/, bad);
  }
  assert.throws(() => addConnectSrc('no policy here', 'https://a.example'), /expected one/);
});

test('run as the Dockerfile runs it: unset leaves the file byte for byte, an origin is written, a bad one fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'connect-src-'));
  try {
    const file = join(dir, 'security-headers.inc');
    const run = (...args: string[]) => { copyFileSync(deploy('security-headers.inc'), file); return spawnSync(process.execPath, [deploy('connect-src.ts'), file, ...args]).status; };
    for (const unset of [[], [''], ['  ']]) {
      assert.equal(run(...unset), 0);
      assert.ok(readFileSync(file).equals(readFileSync(deploy('security-headers.inc'))));
    }
    assert.equal(run('http://127.0.0.1:4410'), 0);
    assert.equal(readFileSync(file, 'utf8'), addConnectSrc(shipped, 'http://127.0.0.1:4410'));
    assert.notEqual(run('*'), 0);
    assert.ok(readFileSync(file).equals(readFileSync(deploy('security-headers.inc'))));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
