import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assertLocalStack, passwordIn } from '../web/e2e-real/localStack.ts';

// The suite of web/e2e-real writes to a real backend with real staff accounts: it must never run in CI nor against anything
// that is not this machine, and it must never show a password (YAW-342).
const root = new URL('..', import.meta.url);
const filesOf = (folder) =>
  readdirSync(new URL(folder, root), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(`${entry.parentPath}/${entry.name}`, 'utf8'));

describe('the real suite stays on this machine', () => {
  it('refuses to start in CI', () => {
    expect(() => assertLocalStack({ CI: 'true' }, ['http://localhost:8000'])).toThrow(/CI/);
  });

  it.each(['https://api.example.com', 'http://localhost.example.com:8000', 'http://10.0.0.4:8000'])('refuses %s', (url) => {
    expect(() => assertLocalStack({}, ['http://localhost:5173', url])).toThrow(/localhost/);
  });

  it('accepts the local stack', () => {
    expect(() => assertLocalStack({}, ['http://localhost:8000', 'http://127.0.0.1:8080'])).not.toThrow();
  });

  it('is named by no workflow, suite or script of CI', () => {
    for (const text of filesOf('.github/')) expect(text).not.toMatch(/e2e:real|e2e-real|playwright\.real/);
  });
});

describe('the password of a staff account', () => {
  const file = '# seed\nYW_HOSPITAL01=Aa=1-x\nYW_HOSPITAL02=other\n';

  it('is read by the name of the user, whatever characters it has', () => {
    expect(passwordIn(file, 'yw.hospital01')).toBe('Aa=1-x');
  });

  it('when it is missing, the error names the user and no value of the file', () => {
    expect(() => passwordIn(file, 'yw.nobody')).toThrow(/yw\.nobody/);
    expect(() => passwordIn(file, 'yw.nobody')).not.toThrow(/Aa=1-x|other/);
  });
});
