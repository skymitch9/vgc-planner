/**
 * Adds one origin to the Docker image's connect-src, so the page may fetch from it (e.g. the coach's pack by URL).
 * Run by the Dockerfile with the CONNECT_SRC_ORIGIN build argument; empty leaves security-headers.inc untouched.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const HTTPS = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;
// Plain http only to the viewer's own machine: browsers block any other http address on an https page.
const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
const ANCHOR = "connect-src 'self' ";

/** `headers` with `origin` added; unchanged when it is blank. The value ends up inside an nginx string: exact origins only. */
export function addConnectSrc(headers: string, origin: string): string {
  const text = origin.trim();
  if (!text) return headers;
  if (!HTTPS.test(text) && !LOOPBACK.test(text)) {
    throw new Error(`CONNECT_SRC_ORIGIN: "${text}" is not one exact origin, such as https://name.example:8443 or http://127.0.0.1:4410 (lower case, no path, no wildcard).`);
  }
  if (headers.split(ANCHOR).length !== 2) throw new Error(`expected one "${ANCHOR}" in the headers file`);
  return headers.replace(ANCHOR, `${ANCHOR}${text} `);
}

if (import.meta.main) {
  const [file = '', origin = ''] = process.argv.slice(2);
  if (origin.trim()) writeFileSync(file, addConnectSrc(readFileSync(file, 'utf8'), origin));
}
