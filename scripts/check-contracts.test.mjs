import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backendFileOf, checkContracts, describeDifference, main, publishedProvisionals } from './check-contracts.mjs';

let root;

const write = (path, text) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};
const snapshot = (name, text) => write(join(root, 'repo', 'contracts', name), text);
const original = (service, text) => write(join(root, 'backend', 'docs', 'openapi', `${service}.yaml`), text);

/** Runs main with the repo and backend of the temp folder, collecting the output. */
function run(env = {}, argv = []) {
  const out = [];
  const err = [];
  const code = main({
    root: join(root, 'repo'),
    env: { YAWAR_BACKEND_DIR: join(root, 'backend'), ...env },
    argv,
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yawar-contracts-'));
  mkdirSync(join(root, 'repo', 'contracts'), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('backendFileOf', () => {
  it('maps contracts/<service>.openapi.yaml to <backend>/docs/openapi/<service>.yaml', () => {
    expect(backendFileOf('/b', 'ms-appointments.openapi.yaml')).toBe(join('/b', 'docs', 'openapi', 'ms-appointments.yaml'));
  });

  it('knows nothing of other file names', () => {
    expect(backendFileOf('/b', 'README.md')).toBeUndefined();
  });
});

describe('describeDifference', () => {
  it('names the first differing lines and stops at the limit', () => {
    expect(describeDifference('a\nb\nc\nd', 'a\nX\nc\nY', 1)).toEqual(['line 2: snapshot "b" / backend "X"']);
    expect(describeDifference('a\nb\nc\nd', 'a\nX\nc\nY')).toHaveLength(2);
  });

  it('reports a file that ends early', () => {
    expect(describeDifference('a', 'a\nb')).toEqual(['line 2: snapshot "(end of file)" / backend "b"']);
    expect(describeDifference('a\n', 'a\nb\n')).toEqual([
      'line 2: snapshot "" / backend "b"',
      'line 3: snapshot "(end of file)" / backend ""',
    ]);
  });
});

describe('check-contracts', () => {
  it('exits 0 when every snapshot equals its backend file', () => {
    snapshot('ms-a.openapi.yaml', 'openapi: 3.1.0\n');
    original('ms-a', 'openapi: 3.1.0\n');

    const { code, out } = run();

    expect(code).toBe(0);
    expect(out).toContain('ok   ms-a.openapi.yaml: equal');
    expect(out).toContain('1 snapshot(s) equal');
  });

  it('exits 1 with a summary when a snapshot differs', () => {
    snapshot('ms-a.openapi.yaml', 'openapi: 3.1.0\nname: nombre\n');
    original('ms-a', 'openapi: 3.1.0\nname: name\n');

    const { code, err } = run();

    expect(code).toBe(1);
    expect(err).toContain('ms-a.openapi.yaml differs');
    expect(err).toContain('line 2: snapshot "name: nombre" / backend "name: name"');
    expect(err).toContain('contracts/README.md');
  });

  it('compares bytes: a different line ending or a missing final newline is a difference', () => {
    snapshot('ms-a.openapi.yaml', 'a\r\nb\r\n');
    original('ms-a', 'a\nb\n');

    expect(run().code).toBe(1);
  });

  it('lists a provisional contract and does not compare it while the backend has no file for it', () => {
    snapshot('ms-a.openapi.yaml', 'x\n');
    original('ms-a', 'x\n');
    snapshot('ms-cold.provisional.openapi.yaml', 'provisional\n');

    const { code, out } = run();

    expect(code).toBe(0);
    expect(out).toContain('skip ms-cold.provisional.openapi.yaml: provisional');
    expect(out).toContain('1 snapshot(s) equal');
  });

  it('fails when a provisional contract is still here and the backend has published the real file', () => {
    snapshot('ms-a.openapi.yaml', 'x\n');
    original('ms-a', 'x\n');
    snapshot('ms-cold.provisional.openapi.yaml', 'provisional\n');
    original('ms-cold', 'real\n');

    const { code, out, err } = run();

    expect(code).toBe(1);
    expect(out).toContain('FAIL ms-cold.provisional.openapi.yaml: provisional, but the backend has published it');
    expect(err).toContain('ms-cold.provisional.openapi.yaml is provisional');
    expect(err).toContain('delete the provisional one');
  });

  it('knows no backend file for a provisional contract, and tells the two kinds apart', () => {
    expect(backendFileOf('/b', 'ms-cold.provisional.openapi.yaml')).toBeUndefined();
    expect(publishedProvisionals(join(root, 'repo', 'contracts'), join(root, 'backend'))).toEqual([]);
  });

  it('exits 1 when the backend has no file for a snapshot', () => {
    snapshot('ms-gone.openapi.yaml', 'x\n');
    mkdirSync(join(root, 'backend'), { recursive: true });

    const { code, err } = run();

    expect(code).toBe(1);
    expect(err).toContain('ms-gone.openapi.yaml missing');
  });

  it('exits 0 and says it skipped when there is no backend checkout', () => {
    snapshot('ms-a.openapi.yaml', 'x\n');

    const { code, out } = run({ YAWAR_BACKEND_DIR: join(root, 'nowhere') });

    expect(code).toBe(0);
    expect(out).toContain('skipped: backend checkout not found');
  });

  describe('strict mode (--strict or CONTRACTS_REQUIRED=1)', () => {
    const nowhere = () => ({ YAWAR_BACKEND_DIR: join(root, 'nowhere') });

    it.each([
      ['the --strict flag', {}, ['--strict']],
      ['CONTRACTS_REQUIRED=1', { CONTRACTS_REQUIRED: '1' }, []],
      ['CONTRACTS_REQUIRED=true', { CONTRACTS_REQUIRED: 'true' }, []],
    ])('exits 1 when there is no backend checkout, with %s', (_name, env, argv) => {
      snapshot('ms-a.openapi.yaml', 'x\n');

      const { code, out, err } = run({ ...nowhere(), ...env }, argv);

      expect(code).toBe(1);
      expect(err).toContain('backend checkout not found');
      expect(err).toContain('strict mode is on');
      expect(out).not.toContain('skipped');
    });

    it('does not turn on for CONTRACTS_REQUIRED=0 or an empty value', () => {
      snapshot('ms-a.openapi.yaml', 'x\n');

      expect(run({ ...nowhere(), CONTRACTS_REQUIRED: '0' }).code).toBe(0);
      expect(run({ ...nowhere(), CONTRACTS_REQUIRED: '' }).code).toBe(0);
    });

    it('still passes when the checkout exists and every snapshot is equal', () => {
      snapshot('ms-a.openapi.yaml', 'x\n');
      original('ms-a', 'x\n');

      expect(run({}, ['--strict']).code).toBe(0);
    });

    it('still fails on a difference', () => {
      snapshot('ms-a.openapi.yaml', 'x\n');
      original('ms-a', 'y\n');

      expect(run({}, ['--strict']).code).toBe(1);
    });
  });

  it('looks for ../backend-ms next to the repository by default', () => {
    snapshot('ms-a.openapi.yaml', 'x\n');
    write(join(root, 'repo', '..', 'backend-ms', 'docs', 'openapi', 'ms-a.yaml'), 'y\n');

    const { code } = run({ YAWAR_BACKEND_DIR: '' });

    expect(code).toBe(1);
  });

  describe('which backend checkout it compares with', () => {
    const backendOf = (name, text) => write(join(root, name, 'docs', 'openapi', 'ms-a.yaml'), text);

    it('compares with ../backend-ms by default and says so', () => {
      snapshot('ms-a.openapi.yaml', 'old\n');
      backendOf('backend-ms', 'old\n');

      const { code, out } = run({ YAWAR_BACKEND_DIR: '' });

      expect(code).toBe(0);
      expect(out).toContain(`comparing with ${join(root, 'backend-ms')} (default ../backend-ms)`);
    });

    it('never looks at another folder by itself, even when it exists and matches', () => {
      snapshot('ms-a.openapi.yaml', 'new\n');
      backendOf('backend-ms-events', 'new\n');

      const { code, out } = run({ YAWAR_BACKEND_DIR: '' });

      expect(code).toBe(0);
      expect(out).toContain('skipped: backend checkout not found');
      expect(out).toContain(join(root, 'backend-ms'));
    });

    it('compares with another location only when YAWAR_BACKEND_DIR names it', () => {
      snapshot('ms-a.openapi.yaml', 'new\n');
      backendOf('backend-ms-events', 'new\n');
      backendOf('backend-ms', 'old\n');

      const { code, out } = run({ YAWAR_BACKEND_DIR: join(root, 'backend-ms-events') });

      expect(code).toBe(0);
      expect(out).toContain(`comparing with ${join(root, 'backend-ms-events')} (YAWAR_BACKEND_DIR)`);
    });

    it('fails on a difference with the default checkout', () => {
      snapshot('ms-a.openapi.yaml', 'new\n');
      backendOf('backend-ms', 'old\n');

      expect(run({ YAWAR_BACKEND_DIR: '' }).code).toBe(1);
    });

    it('uses YAWAR_BACKEND_DIR as given and names it', () => {
      snapshot('ms-a.openapi.yaml', 'x\n');
      backendOf('backend-ms', 'other\n');
      original('ms-a', 'x\n');

      const { code, out } = run();

      expect(code).toBe(0);
      expect(out).toContain(`comparing with ${join(root, 'backend')} (YAWAR_BACKEND_DIR)`);
    });
  });

  it('ignores files in contracts/ that are not snapshots', () => {
    snapshot('README.md', '# docs');
    snapshot('ms-a.openapi.yaml', 'x\n');
    original('ms-a', 'x\n');

    expect(checkContracts(join(root, 'repo', 'contracts'), join(root, 'backend')).results).toHaveLength(1);
  });
});
