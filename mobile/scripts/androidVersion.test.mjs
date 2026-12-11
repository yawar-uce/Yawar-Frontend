import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_MAJOR, parseVersion, versionCode, versionName } from './androidVersion.mjs';

const mobile = path.join(import.meta.dirname, '..');
const gradle = readFileSync(path.join(mobile, 'android', 'app', 'build.gradle'), 'utf8');

describe('versionCode', () => {
  it.each([
    ['0.0.1', 1],
    ['0.1.0', 100],
    ['0.1.7', 107],
    ['1.0.0', 10000],
    ['1.2.3', 10203],
    ['12.34.56', 123456],
    ['99.99.99', 999999],
  ])('is major * 10000 + minor * 100 + patch: %s gives %i', (version, code) => {
    expect(versionCode(version)).toBe(code);
  });

  it('grows with every release in the order of semver', () => {
    const releases = ['0.1.0', '0.1.1', '0.1.99', '0.2.0', '0.99.99', '1.0.0', '1.0.1', '1.1.0', '2.0.0', '10.0.0'];
    const codes = releases.map(versionCode);

    expect(codes).toEqual([...codes].sort((a, b) => a - b));
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('gives a pre-release and a build the code of their release', () => {
    expect(versionCode('0.2.0-rc.1')).toBe(versionCode('0.2.0'));
    expect(versionCode('1.0.0+build.5')).toBe(10000);
    expect(versionName('0.2.0-rc.1')).toBe('0.2.0-rc.1');
  });

  it('stays under the cap of Google Play, 2 100 000 000, at the largest version', () => {
    expect(versionCode(`${MAX_MAJOR}.99.99`)).toBeLessThanOrEqual(2_100_000_000);
  });

  it.each(['1', '1.2', 'a.b.c', '1.2.3.4', '', 'v1.2.3', '1.2.x'])('refuses "%s", which is not a version', (version) => {
    expect(() => versionCode(version)).toThrow('not a version');
  });

  it('refuses a minor, a patch or a major that would give a lower code than an earlier release', () => {
    expect(() => parseVersion('1.100.0')).toThrow('does not fit versionCode');
    expect(() => parseVersion('1.0.100')).toThrow('does not fit versionCode');
    expect(() => parseVersion(`${MAX_MAJOR + 1}.0.0`)).toThrow('does not fit versionCode');
  });
});

describe('the Gradle build', () => {
  it('reads the version of mobile/package.json and keeps no number of its own', () => {
    expect(gradle).toContain("file('../../package.json')");
    expect(gradle).not.toMatch(/versionCode\s+\d/);
    expect(gradle).not.toMatch(/versionName\s+["']/);
    expect(gradle).toMatch(/versionName\s+appVersion/);
  });

  it('computes the code with the same arithmetic as versionCode()', () => {
    const expression = /^\s*versionCode\s+(.+)$/m.exec(gradle)[1];
    const compute = new Function('major', 'minor', 'patch', `return ${expression};`);

    for (const version of ['0.1.0', '1.2.3', '12.34.56', '0.0.1']) {
      const [major, minor, patch] = parseVersion(version);
      expect(compute(major, minor, patch), version).toBe(versionCode(version));
    }
  });

  it('refuses in Gradle the versions that versionCode() refuses', () => {
    expect(gradle).toContain(`bigMinor <= ${99}`);
    expect(gradle).toContain(`bigPatch <= ${99}`);
    expect(gradle).toContain(`bigMajor <= ${MAX_MAJOR}`);
    // The same shape of version as the JavaScript rules, and a GradleException with a clear message for each refusal.
    const pattern = /"\$\{appVersion\}" =~ \/(.+)\/\)/.exec(gradle)[1];
    expect(pattern).toBe('^(\\d+)\\.(\\d+)\\.(\\d+)(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?$');
    for (const version of ['1.2.3', '1.2.3-rc.1', '1.2.3+b.5']) expect(new RegExp(pattern).test(version), version).toBe(true);
    for (const version of ['1', '1.2', 'v1.2.3', '1.2.3.4', '1.2.x']) expect(new RegExp(pattern).test(version), version).toBe(false);
    expect(gradle.match(/throw new GradleException\(/g)).toHaveLength(2);
    expect(gradle).toContain('is not a version like 1.2.3');
    expect(gradle).toContain('does not fit versionCode');
  });

  it('has a package version that fits the rules', () => {
    const { version } = JSON.parse(readFileSync(path.join(mobile, 'package.json'), 'utf8'));

    expect(() => versionCode(version)).not.toThrow();
  });
});
