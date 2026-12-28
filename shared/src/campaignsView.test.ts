import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { CAMPAIGN_ORIGINS, CAMPAIGN_STATUSES, CLOSE_REASONS, type Campaign, type CampaignResults } from './campaigns';
import { campaignsFailure, campaignsFailureText, canRepeat, needsReload } from './campaignsFailure';
import { audienceNote, audienceText, campaignActions, campaignPointText, campaignStatusText, closeReasonText, durationText, originText, resultsView, totalText } from './campaignsView';
import { ROLES } from './roles';
import {
  CAMPAIGN_ACTIVE, CAMPAIGN_CANCELLED, CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_DRAFT, CAMPAIGN_PROBLEMS as PROBLEMS, CAMPAIGN_READY, CAMPAIGN_READY_DEMO, CAMPAIGN_READY_EMPTY,
  CAMPAIGN_RESULTS, CAMPAIGN_RESULTS_MASKED, CAMPAIGNS,
} from './testing/campaignsFixtures';

const failed = (problem: { status: number }, retryAfter?: number) => campaignsFailure(new ApiError(problem.status, problem, retryAfter), { write: true });

describe('the words of a campaign', () => {
  it('has a word for every status of the contract and shows an unknown one as it came', () => {
    expect(CAMPAIGN_STATUSES.map(campaignStatusText)).toEqual(['Borrador', 'Lista para lanzar', 'En curso', 'Cerrada', 'Cancelada']);
    expect(campaignStatusText('PAUSED')).toBe('PAUSED');
    expect(campaignStatusText('toString')).toBe('toString');
  });

  it('says where a campaign came from', () => {
    expect(originText(CAMPAIGN_DRAFT, 'Cruz Roja Quito')).toBe('Creada por el personal');
    expect(originText(CAMPAIGN_READY, 'Cruz Roja Quito')).toBe('Stock crítico en Cruz Roja Quito');
    expect(originText({ ...CAMPAIGN_READY, pointId: null }, 'Todos los puntos')).toBe('Stock crítico en todos los puntos');
    expect(originText(CAMPAIGN_ACTIVE, 'Todos los puntos')).toBe('Escasez prevista para la semana del 4 de enero de 2027');
    // A forecast without its week (an older service): said without inventing one.
    expect(originText({ ...CAMPAIGN_ACTIVE, forecastWeek: null }, 'Todos los puntos')).toBe('Escasez prevista por el pronóstico de demanda');
    expect(originText({ origin: 'PARTNER' as Campaign['origin'], pointId: null }, 'Todos los puntos')).toBe('PARTNER');
    expect(new Set(CAMPAIGN_ORIGINS.map((origin) => originText({ origin, pointId: null }, ''))).size).toBe(CAMPAIGN_ORIGINS.length);
  });

  it('names the point with the catalog of ms-appointments, and says when it is not there', () => {
    const names = new Map([[CAMPAIGN_READY.pointId!, 'Cruz Roja Quito']]);
    const nameOf = (id: string) => names.get(id);

    expect(campaignPointText(CAMPAIGN_READY.pointId, nameOf)).toBe('Cruz Roja Quito');
    expect(campaignPointText(null, nameOf)).toBe('Todos los puntos');
    expect(campaignPointText(undefined, nameOf)).toBe('Todos los puntos');
    expect(campaignPointText(CAMPAIGN_CANCELLED.pointId, nameOf)).toBe('Punto no disponible');
  });

  it('says why a campaign is closed, and that nobody to invite is not an error', () => {
    expect(CLOSE_REASONS.map((reason) => closeReasonText(reason).title)).toEqual(['Cerrada por el personal', 'Cerrada al cumplirse su plazo', 'Cerrada sin invitaciones']);
    expect(closeReasonText('NO_RECIPIENTS').detail).toBe(
      'Al lanzarla ya no quedaba nadie a quien invitar: las personas que podían recibirla retiraron su permiso, dejaron de poder donar o ya habían recibido otra invitación. No es un error.',
    );
    for (const reason of CLOSE_REASONS) expect(closeReasonText(reason).detail).not.toBe('');
    expect(closeReasonText('MERGED')).toEqual({ title: 'MERGED', detail: '' });
  });

  it('says how many people could be invited, never who', () => {
    expect(audienceText(CAMPAIGN_DRAFT.audience)).toBe('Contando donantes…');
    expect(audienceText(CAMPAIGN_READY.audience)).toBe('Hasta 128 personas');
    expect(audienceText({ status: 'COUNTED', total: 1 })).toBe('Hasta 1 persona');
    expect(audienceText(CAMPAIGN_READY_EMPTY.audience)).toBe('Nadie a quien invitar por ahora');
    expect(audienceText({ status: 'COUNTED', total: null })).toBe('Sin datos');
    expect(audienceText({ status: 'COUNTED' })).toBe('Sin datos');
  });

  it('says «menos de 5» when the service did not give a number between 1 and 4, and never a number in its place', () => {
    const masked = { status: 'COUNTED', total: null, masked: true } as const;
    expect(audienceText(masked)).toBe('Hasta menos de 5 personas');
    expect(audienceNote(masked)).toBe(
      'Un total de 1 a 4 personas se muestra como «menos de 5» para no señalar a nadie. Es el máximo. No recibirán la invitación quienes se dieron de baja de las invitaciones ni quienes ya recibieron una hace poco.',
    );
    // There is somebody to invite: the campaign can be launched, and nothing says that the count is pending.
    expect(campaignActions({ status: 'READY', audience: masked }, ['administrator'])).toEqual({ edit: true, count: true, launch: true, cancel: true, close: false });
    // «masked» false is a number as always.
    expect(audienceText({ status: 'COUNTED', total: 3, masked: false })).toBe('Hasta 3 personas');
  });

  it('warns that the number is a ceiling: who unsubscribed or was invited lately gets no invitation', () => {
    const note = 'Es el máximo. No recibirán la invitación quienes se dieron de baja de las invitaciones ni quienes ya recibieron una hace poco.';
    expect(audienceNote(CAMPAIGN_READY.audience)).toBe(note);
    expect(audienceNote({ status: 'COUNTED', total: 1 })).toBe(note);
    // No number on screen, nothing to explain.
    expect(audienceNote(CAMPAIGN_DRAFT.audience)).toBeNull();
    expect(audienceNote(CAMPAIGN_READY_EMPTY.audience)).toBeNull();
    expect(audienceNote({ status: 'COUNTED', total: null })).toBeNull();
  });

  it('says the days in words', () => {
    expect([1, 14].map(durationText)).toEqual(['1 día', '14 días']);
  });
});

describe('campaignActions', () => {
  const NONE = { edit: false, count: false, launch: false, cancel: false, close: false };
  const allowed = (campaign: Campaign, roles: readonly string[] = ['recruitment']) => {
    const actions = campaignActions(campaign, roles);
    return (['edit', 'count', 'launch', 'cancel', 'close'] as const).filter((action) => actions[action]).join();
  };

  it('offers what the status allows', () => {
    expect(CAMPAIGNS.map((campaign) => `${campaign.status}: ${allowed(campaign)}`)).toEqual([
      'DRAFT: edit,count,cancel',
      'READY: edit,count,launch,cancel',
      // Nobody to invite: everything but the launch.
      'READY: edit,count,cancel',
      'READY: edit,count,launch,cancel',
      'ACTIVE: cancel,close',
      'CLOSED: ',
      'CANCELLED: ',
      'CLOSED: ',
      'CLOSED: ',
    ]);
  });

  it.each(ROLES.map((role) => [role]))('as %s', (role) => {
    const writes = role === 'recruitment' || role === 'administrator';

    expect(allowed(CAMPAIGN_READY, [role])).toBe(writes ? 'edit,count,launch,cancel' : '');
    expect(allowed(CAMPAIGN_ACTIVE, [role])).toBe(writes ? 'cancel,close' : '');
    if (!writes) expect(campaignActions(CAMPAIGN_READY_EMPTY, [role])).toEqual(NONE);
  });

  it('gives the widest of several roles', () => {
    expect(allowed(CAMPAIGN_READY, ['auditor', 'administrator'])).toBe('edit,count,launch,cancel');
    expect(campaignActions(CAMPAIGN_READY, [])).toEqual(NONE);
  });

  it('says why a campaign cannot be launched yet, only to who could launch it', () => {
    expect(campaignActions(CAMPAIGN_DRAFT, ['recruitment']).launchBlocked).toBe('Estamos contando a cuántas personas se puede invitar. Podrás lanzarla cuando termine el conteo.');
    expect(campaignActions(CAMPAIGN_READY_EMPTY, ['administrator']).launchBlocked).toBe(
      'No se puede lanzar: por ahora no hay donantes de ese tipo de sangre y ese punto que puedan donar, hayan aceptado recibir comunicaciones y no hayan sido invitados en los últimos 30 días. Actualiza el conteo más tarde.',
    );
    expect(campaignActions({ ...CAMPAIGN_READY, audience: { status: 'COUNTED', total: null } }, ['recruitment'])).toMatchObject({ launch: false, launchBlocked: expect.stringContaining('contando') });
    for (const campaign of [CAMPAIGN_READY, CAMPAIGN_READY_DEMO, CAMPAIGN_ACTIVE, CAMPAIGN_CLOSED_MANUAL]) expect(campaignActions(campaign, ['recruitment']).launchBlocked, campaign.status).toBeUndefined();
    expect(campaignActions(CAMPAIGN_READY_EMPTY, ['auditor']).launchBlocked).toBeUndefined();
  });

  it('offers nothing for a status this client does not know', () => {
    expect(campaignActions({ ...CAMPAIGN_READY, status: 'PAUSED' as Campaign['status'] }, ['administrator'])).toEqual(NONE);
  });
});

describe('the results', () => {
  it('writes a total: the number, «Menos de 5» as it came, or that there is none', () => {
    expect([{ value: 64, masked: false }, { value: 0, masked: false }, { value: null, masked: true }, { value: null, masked: false }].map(totalText)).toEqual(['64', '0', 'Menos de 5', 'Sin datos']);
    // Masked wins: a number that came with it by mistake is not shown.
    expect(totalText({ value: 3, masked: true })).toBe('Menos de 5');
  });

  it('gives each total with its figure and its words', () => {
    expect(resultsView(CAMPAIGN_RESULTS).rows).toEqual([
      { key: 'recipients', label: 'Personas a invitar', figure: '86', text: '86 personas a invitar' },
      { key: 'invited', label: 'Invitaciones enviadas', figure: '64', text: '64 invitaciones enviadas' },
      { key: 'pending', label: 'Invitaciones por enviar', figure: '20', text: '20 invitaciones por enviar' },
      { key: 'notSent', label: 'Invitaciones no enviadas', figure: '2', text: '2 invitaciones no enviadas' },
      { key: 'appointments', label: 'Citas reservadas', figure: '12', text: '12 citas reservadas' },
      { key: 'donations', label: 'Donaciones', figure: '3', text: '3 donaciones' },
    ]);
  });

  it('says the same in one sentence', () => {
    expect(resultsView(CAMPAIGN_RESULTS).summary).toBe('De 64 personas invitadas, 12 reservaron una cita y 3 donaron.');
    expect(resultsView(CAMPAIGN_RESULTS_MASKED).summary).toBe('De 28 personas invitadas, 9 reservaron una cita y menos de 5 donaron.');
  });

  it('keeps a masked total masked everywhere, and uses the singular', () => {
    const rows = resultsView(CAMPAIGN_RESULTS_MASKED).rows;
    expect(rows.filter(({ figure }) => figure === 'Menos de 5').map(({ text }) => text)).toEqual(['Menos de 5 invitaciones no enviadas', 'Menos de 5 donaciones']);
    expect(JSON.stringify(resultsView(CAMPAIGN_RESULTS_MASKED))).not.toMatch(/null|undefined/);

    const one = { value: 1, masked: false };
    const single: CampaignResults = { ...CAMPAIGN_RESULTS, recipients: one, invited: one, pending: one, notSent: one, appointments: one, donations: one };
    expect(resultsView(single).rows.map(({ text }) => text)).toEqual([
      '1 persona a invitar', '1 invitación enviada', '1 invitación por enviar', '1 invitación no enviada', '1 cita reservada', '1 donación',
    ]);
    expect(resultsView(single).summary).toBe('De 1 persona invitada, 1 reservó una cita y 1 donó.');
  });

  it('says that nobody was invited yet instead of a sentence of zeros', () => {
    const zero = { value: 0, masked: false };
    expect(resultsView({ ...CAMPAIGN_RESULTS, invited: zero, appointments: zero, donations: zero }).summary).toBe('Todavía no se envió ninguna invitación.');
    const unknown = { value: null, masked: false };
    expect(resultsView({ ...CAMPAIGN_RESULTS, invited: unknown, appointments: unknown, donations: unknown }).summary).toBe('Todavía no hay datos de esta campaña.');
  });
});

describe('the sentence of the results with nothing to count', () => {
  const zero = { value: 0, masked: false };
  const unknown = { value: null, masked: false };

  it('says «ninguna» instead of a zero', () => {
    expect(resultsView({ ...CAMPAIGN_RESULTS, appointments: zero, donations: zero }).summary).toBe('De 64 personas invitadas, ninguna reservó una cita y ninguna donó.');
    expect(resultsView({ ...CAMPAIGN_RESULTS, donations: zero }).summary).toBe('De 64 personas invitadas, 12 reservaron una cita y ninguna donó.');
  });

  it('says that a total is not known yet, never «null»', () => {
    expect(resultsView({ ...CAMPAIGN_RESULTS, appointments: unknown, donations: unknown }).summary).toBe('Se enviaron 64 invitaciones. Todavía no hay datos de citas ni de donaciones.');
    expect(resultsView({ ...CAMPAIGN_RESULTS, donations: unknown }).summary).toBe('De 64 personas invitadas, 12 reservaron una cita. Todavía no hay datos de donaciones.');
    expect(resultsView({ ...CAMPAIGN_RESULTS, appointments: unknown }).summary).toBe('De 64 personas invitadas, 3 donaron. Todavía no hay datos de citas.');
    expect(resultsView({ ...CAMPAIGN_RESULTS, invited: { value: 1, masked: false }, appointments: unknown, donations: unknown }).summary).toBe(
      'Se envió 1 invitación. Todavía no hay datos de citas ni de donaciones.',
    );
    expect(resultsView({ ...CAMPAIGN_RESULTS, invited: { value: null, masked: true }, appointments: unknown, donations: unknown }).summary).toBe(
      'Se enviaron menos de 5 invitaciones. Todavía no hay datos de citas ni de donaciones.',
    );
  });

  it('writes a row without data in words too', () => {
    expect(resultsView({ ...CAMPAIGN_RESULTS, donations: unknown }).rows.at(-1)).toEqual({ key: 'donations', label: 'Donaciones', figure: 'Sin datos', text: 'Sin datos de donaciones' });
  });
});

describe('campaignsFailure', () => {
  it.each([
    [PROBLEMS.notFound, 'not-found'],
    [PROBLEMS.alreadyOpen, 'rejected'],
    [PROBLEMS.withoutRecipients, 'rejected'],
    [PROBLEMS.concurrent, 'concurrent-change'],
    [PROBLEMS.invalidRequest, 'invalid-request'],
  ])('shows the words of the service for %j', (problem, kind) => {
    const failure = failed(problem);
    expect(failure.kind).toBe(kind);
    expect(campaignsFailureText(failure)).toEqual({ title: problem.title, detail: problem.detail });
  });

  it('keeps the campaign that is already open, to link it', () => {
    expect(failed(PROBLEMS.alreadyOpen).campaignId).toBe(CAMPAIGN_READY.id);
    expect(failed(PROBLEMS.notFound).campaignId).toBeUndefined();
    // A member of another type (a newer or a broken service) is not taken.
    const odd = { ...PROBLEMS.alreadyOpen, campaignId: 7 };
    expect(failed(odd).campaignId).toBeUndefined();
  });

  it('names the fields the service refused', () => {
    expect(failed(PROBLEMS.invalidRequest).fields).toEqual(['durationDays']);
  });

  it('reads an old version and a refused transition alike: the campaign changed and is read again', () => {
    const text = { title: 'La campaña cambió, se recargó.', detail: 'Revisa cómo quedó y repite la acción si aún la quieres.' };
    for (const problem of [PROBLEMS.stale, PROBLEMS.transition]) {
      const failure = failed(problem);
      expect(failure.kind, problem.type).toBe('stale');
      expect(needsReload(failure), problem.type).toBe(true);
      // The detail of the transition names the statuses in English: it is never shown.
      expect(campaignsFailureText(failure), problem.type).toEqual(text);
    }
    expect(needsReload(failed(PROBLEMS.withoutRecipients))).toBe(false);
  });

  it('says that the service is down and that nothing was done, and lets repeat', () => {
    const failure = failed(PROBLEMS.unavailable, 5);
    expect(failure).toMatchObject({ kind: 'unavailable', retryAfterSeconds: 5 });
    expect(campaignsFailureText(failure)).toEqual({ title: 'El servicio no está disponible.', detail: 'No se hizo ningún cambio. Inténtalo de nuevo.' });
    expect(canRepeat(failure)).toBe(true);
  });

  it('says how long to wait after too many requests', () => {
    expect(campaignsFailureText(failed({ status: 429 }, 12))).toEqual({ title: 'Demasiadas solicitudes en poco tiempo.', detail: 'Espera 12 s y vuelve a intentarlo.' });
    expect(campaignsFailureText(failed({ status: 429 })).detail).toBe('Espera un minuto y vuelve a intentarlo.');
    expect(canRepeat(failed({ status: 429 }, 12))).toBe(true);
  });

  it('reads a refused header as a bug, and a used key as already sent', () => {
    for (const problem of [PROBLEMS.keyRequired, PROBLEMS.keyInvalid, PROBLEMS.ifMatch]) {
      expect(failed(problem).kind, problem.type).toBe('client-bug');
      expect(campaignsFailureText(failed(problem)).title).toBe('No pudimos enviar la solicitud.');
    }
    expect(failed(PROBLEMS.keyReused).kind).toBe('already-sent');
    expect(campaignsFailureText(failed(PROBLEMS.keyReused))).toEqual({ title: 'Esta campaña ya fue enviada.', detail: 'Actualiza la lista para verla.' });
  });

  it('says that a lost write may have been saved, and asks to read again', () => {
    expect(campaignsFailure(new Error('bug')).kind).toBe('client-bug');
    expect([0, 500, 503, 504].map((status) => failed({ status }).kind)).toEqual(['unknown-outcome', 'unknown-outcome', 'unavailable', 'unknown-outcome']);
    expect(needsReload(failed({ status: 504 }))).toBe(true);
    expect(campaignsFailureText(failed({ status: 504 })).title).toBe('No sabemos si el cambio se guardó.');
    expect(campaignsFailure(new ApiError(504)).kind).toBe('unavailable');
  });

  it('leaves the answers of the gateway as they are everywhere', () => {
    expect([0, 401, 403, 404, 429, 503].map((status) => campaignsFailure(new ApiError(status)).kind)).toEqual(['unreachable', 'session-expired', 'forbidden', 'not-found', 'rate-limited', 'unavailable']);
    expect(campaignsFailureText(campaignsFailure(new ApiError(401)))).toEqual({ title: 'Tu sesión expiró.', detail: 'Vuelve a ingresar para continuar.' });
    expect(campaignsFailureText(campaignsFailure(new ApiError(403)))).toEqual({ title: 'Sin permiso', detail: 'Tu cuenta no tiene permiso para esta acción.' });
    expect(campaignsFailureText(campaignsFailure(new ApiError(404)))).toEqual({ title: 'No encontramos esa campaña.', detail: 'Puede que el enlace esté incompleto.' });
    expect(campaignsFailureText(campaignsFailure(new ApiError(0))).title).toBe('No pudimos conectar con el servicio.');
    expect(campaignsFailureText(failed({ status: 418 }))).toEqual({ title: 'No se pudo completar la acción.', detail: 'Inténtalo de nuevo más tarde.' });
    expect([401, 403, 404].some((status) => canRepeat(campaignsFailure(new ApiError(status))))).toBe(false);
  });
});
