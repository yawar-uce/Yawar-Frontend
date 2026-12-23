#!/usr/bin/env node
// Keeps the OpenAPI snapshots of contracts/ equal to the backend files (YAW-238). GitHub CI cannot read the backend
// repository, so each snapshot is a vendored copy; this check, run on the developer's machine, compares it byte for byte
// with the original and fails with a summary of the difference. Without a backend checkout it skips (exit 0), so it never
// breaks CI; with --strict (or CONTRACTS_REQUIRED=1) a missing checkout is a failure (exit 1), for the check before a pull
// request, where "skipped" would hide a snapshot that is out of date.
//
// Usage: node scripts/check-contracts.mjs [--strict]   (`npm run contracts:check`, `npm run contracts:check -- --strict`)
// Env:   YAWAR_BACKEND_DIR    the backend checkout (default ../backend-ms next to this repository; the one used is printed)
//        CONTRACTS_REQUIRED=1 the same as --strict
//
// Convention: contracts/<service>.openapi.yaml is a copy of <backend>/docs/openapi/<service>.yaml.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A service name has no dot, so `<service>.provisional.openapi.yaml` (a front-end reading of the documents while the backend has
// published nothing, see contracts/README.md) is not a snapshot: there is no backend file to compare it with. It is a TRIPWIRE
// as well: once the backend has `docs/openapi/<service>.yaml`, the provisional file is a mistake and the check fails.
const SNAPSHOT = /^([^.]+)\.openapi\.yaml$/;
const PROVISIONAL = /^([^.]+)\.provisional\.openapi\.yaml$/;

/** The provisional contracts in a folder: listed by the check, never compared. */
export function provisionalContracts(contractsDir) {
  return readdirSync(contractsDir).filter((name) => PROVISIONAL.test(name)).sort((a, b) => a.localeCompare(b));
}

/** The provisional contracts whose service the backend has published: each one must be replaced by the real file. */
export function publishedProvisionals(contractsDir, backendDir) {
  return provisionalContracts(contractsDir).filter((name) => {
    const service = PROVISIONAL.exec(name)?.[1];
    return service !== undefined && existsSync(join(backendDir, 'docs', 'openapi', `${service}.yaml`));
  });
}

/** Where the backend keeps the original of a snapshot file name. */
export function backendFileOf(backendDir, snapshotName) {
  const service = SNAPSHOT.exec(snapshotName)?.[1];
  return service ? join(backendDir, 'docs', 'openapi', `${service}.yaml`) : undefined;
}

/** The first lines at which two texts differ, as "line N: snapshot ... / backend ...". Line endings are compared as they are. */
export function describeDifference(snapshot, original, limit = 3) {
  const a = snapshot.split('\n');
  const b = original.split('\n');
  const lines = [];
  for (let index = 0; index < Math.max(a.length, b.length) && lines.length < limit; index += 1) {
    if (a[index] !== b[index]) {
      lines.push(`line ${index + 1}: snapshot ${JSON.stringify(a[index] ?? '(end of file)')} / backend ${JSON.stringify(b[index] ?? '(end of file)')}`);
    }
  }
  return lines;
}

/**
 * Compares every snapshot in `contractsDir` with its backend file.
 * Returns { status: 'skipped' } when `backendDir` does not exist, otherwise { status: 'ok' | 'differs', results } with one
 * entry per snapshot: { name, state: 'equal' | 'differs' | 'missing', details }.
 */
export function checkContracts(contractsDir, backendDir) {
  if (!existsSync(backendDir)) return { status: 'skipped', results: [] };

  const results = readdirSync(contractsDir)
    .filter((name) => SNAPSHOT.test(name))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const original = backendFileOf(backendDir, name);
      if (!original || !existsSync(original)) {
        return { name, state: 'missing', details: [`no ${original ?? 'backend file'} to compare with`] };
      }
      const snapshot = readFileSync(join(contractsDir, name));
      if (snapshot.equals(readFileSync(original))) return { name, state: 'equal', details: [] };
      return {
        name,
        state: 'differs',
        details: describeDifference(snapshot.toString('utf8'), readFileSync(original, 'utf8')),
      };
    });
  return { status: results.every((result) => result.state === 'equal') ? 'ok' : 'differs', results };
}

/** The checkout used when YAWAR_BACKEND_DIR is not set: the folder next to this repository. */
export const DEFAULT_BACKEND_FOLDER = 'backend-ms';

/**
 * The backend checkout to compare with: YAWAR_BACKEND_DIR when set (used as given, even if it does not exist, so a typo is
 * reported instead of silently comparing with something else), else ../backend-ms next to the repository. There is no guessing
 * among several folders: another location is always chosen explicitly.
 */
export function resolveBackendDir(root, env = {}) {
  if (env.YAWAR_BACKEND_DIR) return { dir: resolve(root, env.YAWAR_BACKEND_DIR), source: 'YAWAR_BACKEND_DIR' };
  return { dir: resolve(root, '..', DEFAULT_BACKEND_FOLDER), source: 'default' };
}

/** Runs the check and prints the outcome; returns the exit code. */
export function main({ root, env = {}, argv = [], log = console.log, error = console.error }) {
  const strict = argv.includes('--strict') || ['1', 'true'].includes(env.CONTRACTS_REQUIRED ?? '');
  const { dir: backendDir, source } = resolveBackendDir(root, env);
  const { status, results } = checkContracts(join(root, 'contracts'), backendDir);

  if (status === 'skipped' && strict) {
    error(`::error::contracts: backend checkout not found at ${backendDir} and strict mode is on (set YAWAR_BACKEND_DIR)`);
    return 1;
  }
  if (status === 'skipped') {
    log(`contracts: skipped: backend checkout not found at ${backendDir} (set YAWAR_BACKEND_DIR to check against it)`);
    return 0;
  }
  log(`contracts: comparing with ${backendDir} (${source === 'default' ? `default ../${DEFAULT_BACKEND_FOLDER}` : source})`);
  for (const { name, state } of results) log(`${state === 'equal' ? 'ok  ' : 'FAIL'} ${name}: ${state}`);
  const published = publishedProvisionals(join(root, 'contracts'), backendDir);
  for (const name of provisionalContracts(join(root, 'contracts'))) {
    log(published.includes(name) ? `FAIL ${name}: provisional, but the backend has published it` : `skip ${name}: provisional, the backend has not published it`);
  }
  if (status === 'ok' && published.length === 0) {
    log(`contracts: ${results.length} snapshot(s) equal to the backend files.`);
    return 0;
  }
  for (const { name, state, details } of results) {
    if (state !== 'equal') error(`::error::${name} ${state}:\n  ${details.join('\n  ')}`);
  }
  for (const name of published) {
    error(
      `::error::${name} is provisional, but ${backendDir} already has the real file: replace it with the backend file ` +
        `(contracts/<service>.openapi.yaml), delete the provisional one and the assumptions listed for it in contracts/README.md.`,
    );
  }
  if (status !== 'ok') error('Refresh the snapshot (see contracts/README.md) and adjust the fixtures and the client to the new contract.');
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main({ root: resolve(dirname(fileURLToPath(import.meta.url)), '..'), env: process.env, argv: process.argv.slice(2) }));
}
