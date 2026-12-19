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
