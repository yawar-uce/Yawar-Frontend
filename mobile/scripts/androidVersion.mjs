// The version of the Android app (YAW-251): one source, mobile/package.json. android/app/build.gradle reads it when Gradle
// runs, so Android Studio, `gradlew` and CI all agree, and nothing is written to the project. The rules are here, with their
// tests; build.gradle repeats the one line of arithmetic (Groovy cannot import this file), and a test runs that line.
//
//   versionName  the version of the package as it is, `0.1.0` (a pre-release such as `0.2.0-rc.1` keeps its suffix)
//   versionCode  major * 10000 + minor * 100 + patch: 0.1.0 is 100, 1.2.3 is 10203, 12.34.56 is 123456.
//
// Android needs a whole number that grows with every release, and Play caps it at 2 100 000 000. The formula is monotonic for
// minor and patch up to 99, so a version beyond that is refused instead of giving a code lower than an earlier release. A
// pre-release has the code of its release. That does not stop one from installing over the other: Android accepts an equal
// versionCode as an update. What keeps them apart is the signing key (rc builds are debug-signed APKs that are never
// published, the release has its own key). If release candidates are ever distributed, give each build its own code (see
// mobile/README.md, "Version").

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
export const MAX_MAJOR = 209999;
export const MAX_PART = 99;

/** `[major, minor, patch]` of a semver string; throws for anything else, and for a number that does not fit the formula. */
export function parseVersion(version) {
  const match = SEMVER.exec(String(version));
  if (!match) throw new Error(`"${version}" is not a version like 1.2.3.`);
  const [major, minor, patch] = match.slice(1, 4).map(Number);
  if (minor > MAX_PART || patch > MAX_PART || major > MAX_MAJOR) {
    throw new Error(`"${version}" does not fit versionCode: minor and patch go up to ${MAX_PART} and major up to ${MAX_MAJOR}.`);
  }
  return [major, minor, patch];
}

/** The versionCode of Android for a version. */
export function versionCode(version) {
  const [major, minor, patch] = parseVersion(version);
  return major * 10000 + minor * 100 + patch;
}

/** The versionName of Android for a version: the version itself, once it is known to be valid. */
export function versionName(version) {
  parseVersion(version);
  return String(version);
}
