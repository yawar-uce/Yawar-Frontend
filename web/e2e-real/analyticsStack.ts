import { execFileSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';

// What forecastToAlert.real.spec.ts reads from the test stack behind the screens: the history and the publications of
// ms-analytics (ClickHouse) and the invitations of ms-campaigns (MongoDB), each inside its container with the account that
// container already holds, so no secret passes through here. Read only. It also reads the text of a PDF report.

const PROJECT = process.env.E2E_REAL_COMPOSE_PROJECT;
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

function containerOf(service: string): string {
  const [id] = docker(
    'ps',
    '-q',
    ...(PROJECT ? ['--filter', `label=com.docker.compose.project=${PROJECT}`] : []),
    '--filter',
    `label=com.docker.compose.service=${service}`,
  )
    .split('\n')
    .filter(Boolean);
  if (!id) throw new Error(`no container of ${service} is running`);
  return id;
}

/** The rows of one SELECT on the database of ms-analytics. */
export function clickhouse<Row>(query: string): Row[] {
  const out = docker(
    'exec',
    containerOf('clickhouse'),
    'sh',
    '-c',
    'clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" -d "$CLICKHOUSE_DB" -q "$1"',
    'sh',
    `${query} FORMAT JSONEachRow`,
  );
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Row);
}

/** How many invitations ms-campaigns holds for a campaign. */
export function invitationsOf(campaignId: string): number {
  if (!/^[0-9a-f-]{36}$/.test(campaignId)) throw new Error('not the id of a campaign');
  const out = docker(
    'exec',
    containerOf('mongodb'),
    'sh',
    '-c',
    'mongosh --quiet -u "$CAMPAIGNS_DB_USER" -p "$CAMPAIGNS_DB_PASSWORD" --authenticationDatabase "$CAMPAIGNS_DB_NAME" "$CAMPAIGNS_DB_NAME" --eval "$1"',
    'sh',
    `db.invitations.countDocuments({ campaignId: '${campaignId}' })`,
  );
  return Number(out.trim());
}

/**
 * The lines of text of a PDF written by ms-analytics (PDFBox, standard Helvetica, one `Tj` per line, deflated streams),
 * page by page. Node has no PDF library here; this reads that one shape and no other.
 */
export function pdfPages(pdf: Buffer): string[][] {
  const pages: string[][] = [];
  const raw = pdf.toString('latin1');
  for (const match of raw.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    let content: string;
    try {
      content = inflateSync(pdf.subarray(start, end)).toString('latin1');
    } catch {
      continue;
    }
    if (!content.includes('BT')) continue;
    const lines: string[] = [];
    for (const [, literal, hex] of content.matchAll(/(?:\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f]+)>)\s*Tj/g)) {
      lines.push(
        hex !== undefined
          ? Buffer.from(hex, 'hex').toString('latin1')
          : literal.replace(/\\([0-7]{1,3}|.)/g, (_, escaped: string) => (/^[0-7]/.test(escaped) ? String.fromCharCode(parseInt(escaped, 8)) : escaped)),
      );
    }
    if (lines.length > 0) pages.push(lines);
  }
  return pages;
}
