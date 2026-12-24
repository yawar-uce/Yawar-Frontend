import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// web/.env.example is where a developer learns which VITE_* variables a local build reads. A variable that web/src/config.ts reads
// and the example does not name is found only by reading the source.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** The VITE_* variables that the configuration of the web app reads. */
export function variablesRead(source) {
  return [...new Set([...source.matchAll(/\benv\.(VITE_[A-Z0-9_]+)/g)].map((match) => match[1]))].sort((a, b) => a.localeCompare(b));
}

/** The variables that an example names: a line `NAME=...`, or the same line commented out for an optional one. */
export function variablesNamed(example) {
  return [...example.matchAll(/^(?:# ?)?(VITE_[A-Z0-9_]+)=/gm)].map((match) => match[1]);
}

describe('web/.env.example', () => {
  it('reads the names as config.ts and an example write them', () => {
    expect(variablesRead("env.VITE_B || env.VITE_A; env.VITE_B; other.VITE_C; 'VITE_D'")).toEqual(['VITE_A', 'VITE_B']);
    expect(variablesNamed('VITE_A=1\n# VITE_B=\n#VITE_C=x\n# about VITE_D\n  VITE_E=1\n')).toEqual(['VITE_A', 'VITE_B', 'VITE_C']);
  });

  it('names every variable that the configuration reads', () => {
    const read_ = variablesRead(read('web/src/config.ts'));

    expect(read_).toContain('VITE_API_URL');
    expect(read_.filter((name) => !variablesNamed(read('web/.env.example')).includes(name))).toEqual([]);
  });

  it('leaves the address of the WebSocket empty: it is the host of the API unless the environment says another', () => {
    expect(read('web/.env.example')).toMatch(/^VITE_WS_URL=$/m);
  });
});
