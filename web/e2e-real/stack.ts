import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, type APIRequestContext } from '@playwright/test';

// What veinToVein.real.spec.ts does to the local stack from outside the screens: it stops and starts a service, reads and alters
// the test databases as their superuser, publishes an event and reads the logs. PostgreSQL is reached inside its container, with
// the user that container already holds. The only secret read here is the user of RabbitMQ, from the .env of the backend next
// to the passwords of the seed, and it is never printed.

/** `E2E_REAL_COMPOSE_PROJECT`: the compose project of the stack, when the machine has containers of another one. */
const PROJECT = process.env.E2E_REAL_COMPOSE_PROJECT;
const SECRETS = process.env.E2E_REAL_STAFF_PASSWORDS ?? resolve(import.meta.dirname, '../../../Yawar-Backend/deploy/ad/.secrets/passwords.env');
const BACKEND_ENV = resolve(dirname(SECRETS), '../../local/.env');
export const RABBITMQ = process.env.E2E_RABBITMQ_URL ?? 'http://localhost:15672';
export const GRAFANA = process.env.E2E_GRAFANA_URL ?? 'http://localhost:3000';
const VHOST = encodeURIComponent(process.env.E2E_RABBITMQ_VHOST ?? 'yawar-dev');
const BIG = 512 * 1024 * 1024;

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: BIG, stdio: ['ignore', 'pipe', 'pipe'] });
const labels = (service?: string) => [
  ...(PROJECT ? ['--filter', `label=com.docker.compose.project=${PROJECT}`] : []),
  ...(service ? ['--filter', `label=com.docker.compose.service=${service}`] : []),
];

function containerOf(service: string): string {
  const [id] = docker('ps', '-aq', ...labels(service)).split('\n').filter(Boolean);
  if (!id) throw new Error(`the stack has no container of ${service}`);
  return id;
}

/** The services of the stack that are running, by their compose name. */
export function runningServices(): string[] {
  return [...new Set(docker('ps', '--format', '{{.Label "com.docker.compose.service"}}', ...labels()).split('\n').filter(Boolean))].sort();
}

export function stop(service: string): void {
  docker('stop', containerOf(service));
}

/** Starts the container and waits until its health check passes. */
export async function start(service: string): Promise<void> {
  const id = containerOf(service);
  docker('start', id);
  const state = () => docker('inspect', '-f', '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}', id).trim();
  await expect.poll(state, { message: `${service} is healthy again`, timeout: 240_000, intervals: [2_000] }).toMatch(/^(healthy|running)$/);
}

/**
 * Runs a one-shot service of the compose file of the backend until it ends (the simulated sensors of the cold chain), with the
 * environment given here, and returns what it wrote.
 */
export function runOnce(service: string, profiles: readonly string[], environment: Record<string, string>): string {
  const compose = resolve(dirname(BACKEND_ENV), 'compose.yaml');
  const settings = Object.entries(environment).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  const args = ['compose', ...(PROJECT ? ['-p', PROJECT] : []), '--env-file', BACKEND_ENV, '-f', compose, ...profiles.flatMap((profile) => ['--profile', profile]), 'run', '--rm', '--no-deps', ...settings, service];
  const { stdout, stderr, status } = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: BIG, timeout: 10 * 60_000 });
  if (status !== 0) throw new Error(`${service} ended with ${status}`);
  return `${stdout}\n${stderr}`;
}

/** One statement, or several in one transaction, as the superuser of the test database. Rows come one per line, columns by `|`. */
export function sql(database: string, statement: string): string {
  return docker('exec', containerOf('postgres'), 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$1" -At -v ON_ERROR_STOP=1 -c "$2"', 'sh', database, statement).trim();
}

/** How many lines of the data of a database hold a text, whatever its case. */
export function linesWith(database: string, text: string): number {
  const count = docker('exec', containerOf('postgres'), 'sh', '-c', 'pg_dump -U "$POSTGRES_USER" --data-only "$1" | grep -c -i -F -e "$2" || true', 'sh', database, text);
  return Number(count.trim());
}

/** What the container of a service wrote since a moment, both outputs. */
export function logsSince(service: string, since: Date): string {
  const { stdout, stderr } = spawnSync('docker', ['logs', '--since', since.toISOString(), containerOf(service)], { encoding: 'utf8', maxBuffer: BIG });
  return `${stdout}\n${stderr}`;
}

function rabbit(): Record<string, string> {
  const env = readFileSync(BACKEND_ENV, 'utf8');
  const of = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(env)?.[1]?.replace(/^"|"$/g, '');
  const [user, password] = [of('RABBITMQ_USER'), of('RABBITMQ_PASSWORD')];
  if (!user || !password) throw new Error('the .env of the backend does not name the user of RabbitMQ');
  return { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` };
}

/** An event as docs/asyncapi of the backend writes it: the standard envelope around the payload of its type. */
export interface DomainEvent {
  eventId: string;
  eventType: string;
  aggregateId: string;
  aggregateVersion: number;
  occurredAt: string;
  correlationId: string;
  producer: string;
  payload: unknown;
}

/** Publishes an event on `yawar.events` as the outbox of its producer does; it must reach at least one queue. */
export async function publish(request: APIRequestContext, event: DomainEvent): Promise<void> {
  const answer = await request.post(`${RABBITMQ}/api/exchanges/${VHOST}/yawar.events/publish`, {
    headers: rabbit(),
    data: {
      routing_key: event.eventType,
      payload: JSON.stringify({ ...event, schemaVersion: 1, causationId: null, traceparent: null }),
      payload_encoding: 'string',
      properties: { message_id: event.eventId, type: event.eventType, app_id: event.producer, content_type: 'application/json', delivery_mode: 2, headers: { 'x-correlation-id': event.correlationId } },
    },
  });
  expect(answer.status(), `RabbitMQ took ${event.eventType}`).toBe(200);
  expect((await answer.json()).routed, `${event.eventType} reached a queue`).toBe(true);
}

interface Queue {
  name: string;
  messages?: number;
  consumers?: number;
}

/** The queues of the events, with what waits in each one. */
export async function queues(request: APIRequestContext): Promise<Queue[]> {
  const answer = await request.get(`${RABBITMQ}/api/queues/${VHOST}`, { headers: rabbit(), params: { columns: 'name,messages,consumers' } });
  expect(answer.status()).toBe(200);
  return (await answer.json()) as Queue[];
}

/** The bodies of the messages that wait in a queue, which stay in it. */
export async function waitingIn(request: APIRequestContext, queue: string): Promise<string[]> {
  const answer = await request.post(`${RABBITMQ}/api/queues/${VHOST}/${encodeURIComponent(queue)}/get`, {
    headers: rabbit(),
    data: { count: 200, ackmode: 'reject_requeue_true', encoding: 'auto' },
  });
  expect(answer.status()).toBe(200);
  return ((await answer.json()) as Array<{ payload: string }>).map(({ payload }) => payload);
}
