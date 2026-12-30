import { describe, expect, it } from 'vitest';
import { ANALYTICS_PROBLEMS } from './analyticsFixtures';
import * as appointments from './appointmentsFixtures';
import * as booking from './bookingFixtures';
import { CAMPAIGN_PROBLEMS } from './campaignsFixtures';
import * as coldChain from './coldChainFixtures';
import { TRACEABILITY_PROBLEMS } from './traceabilityFixtures';
import { NOTIFICATION_PROBLEMS } from './notificationsFixtures';
import { DISTRIBUTION_PROBLEMS } from './distributionFixtures';
import * as donors from './donorsFixtures';
import * as intake from './intakeFixtures';
import { gateway } from './inventoryBackend';
import * as inventory from './inventoryFixtures';
import { problemTextErrors, type ProblemService } from './problemTexts';

// The contracts fix the code and the shape of an error, not its words: contracts/problem-texts.json has the words the services
// really answer, and every simulated error must use them (YAW-345).

const isProblem = (value: unknown): value is { type: string } => typeof value === 'object' && value !== null && 'type' in value && String((value as { type: unknown }).type).includes('/problems/');
const problemsOf = (module: object) => Object.entries(module).filter((entry): entry is [string, { type: string }] => isProblem(entry[1]));

describe('the simulated errors say what the services say', () => {
  it.each<[ProblemService, object]>([
    ['ms-analytics', ANALYTICS_PROBLEMS],
    ['ms-appointments', { ...appointments, ...booking, ...intake }],
    ['ms-campaigns', CAMPAIGN_PROBLEMS],
    ['ms-cold-chain', coldChain],
    ['ms-distribution', DISTRIBUTION_PROBLEMS],
    ['ms-donors', donors],
    ['ms-inventory', inventory],
    ['ms-notifications', NOTIFICATION_PROBLEMS],
    ['ms-traceability', TRACEABILITY_PROBLEMS],
  ])('%s', (service, module) => {
    const problems = problemsOf(module);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.flatMap(([name, body]) => problemTextErrors(service, body).map((error) => `${name}: ${error}`))).toEqual([]);
  });

  it('reports a text, a status or a code the service does not have', () => {
    const body = { type: 'https://yawar.ec/problems/slot-full', title: 'Horario completo', status: 409, detail: 'Ya no quedan lugares en ese horario.' };
    expect(problemTextErrors('ms-appointments', body)).toEqual([]);
    expect(problemTextErrors('ms-appointments', { ...body, title: 'Cupo agotado' })).toHaveLength(1);
    expect(problemTextErrors('ms-appointments', { ...body, status: 422 })).toHaveLength(1);
    expect(problemTextErrors('ms-inventory', body)).toHaveLength(1);
  });

  it.each([401, 403])('a %i of a service has no body', async (status) => {
    const answer = gateway(status);
    expect(answer.status).toBe(status);
    expect(await answer.text()).toBe('');
  });

  it('a 429 is the problem of the limit per user, with its Retry-After', async () => {
    const answer = gateway(429, { 'Retry-After': '2' });
    expect(answer.headers.get('Retry-After')).toBe('2');
    expect(problemTextErrors('ms-inventory', await answer.json())).toEqual([]);
  });
});
