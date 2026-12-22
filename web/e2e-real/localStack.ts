/** Throws unless the suite runs on this machine and every address it uses is of this machine. */
export function assertLocalStack(env: Record<string, string | undefined>, urls: readonly string[]): void {
  if (env.CI) throw new Error('web/e2e-real writes to a real local backend: it does not run in CI.');
  for (const url of urls) {
    if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error(`web/e2e-real runs only against localhost, not ${url}`);
  }
}

/** The password of `yw.hospital01` in the `YW_HOSPITAL01=...` lines the seed of the directory writes. No error shows a value. */
export function passwordIn(text: string, user: string): string {
  const key = `${user.replaceAll('.', '_').toUpperCase()}=`;
  const line = text.split(/\r?\n/).find((candidate) => candidate.startsWith(key));
  if (!line) throw new Error(`no password for ${user} in the secrets file of the seed (make ad-seed in Yawar-Backend)`);
  return line.slice(key.length);
}

/** How long a service lets every request pass after its Redis failed (`failOpenCooldown` of the backend). */
const FAIL_OPEN_MS = 10_000;

/**
 * Whether the limit per user was off at some moment since `start`: the service could not reach Redis and let the requests pass,
 * as designed. `log` is the output of the container, a JSON object per line.
 */
export function failedOpen(log: string, start: number): boolean {
  return log
    .split('\n')
    .filter((line) => line.includes('rate limit store is not reachable'))
    .some((line) => Date.parse((JSON.parse(line) as { '@timestamp': string })['@timestamp']) >= start - FAIL_OPEN_MS);
}
