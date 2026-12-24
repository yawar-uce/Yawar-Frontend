import type { NotificationSettings } from '@yawar/shared/notifications';
import { gateway, problem } from '@yawar/shared/testing/inventoryBackend';
import { NOTIFICATION_PROBLEMS, NOTIFICATIONS_NOW, SETTINGS_EMAIL, SETTINGS_TELEGRAM, TELEGRAM_LINK } from '@yawar/shared/testing/notifications';
import { createNotificationsBackend, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { encode } from 'uqr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DonorChannels } from './DonorChannels';
import { renderScreens } from './inventory/inventoryHarness';
import Qr from './notifications/Qr';

const PATH = '/donor/notifications/settings';

function open(serve: Partial<ServeNotifications> = {}, preferredChannel: string | null = null) {
  const next = async (input: RequestInfo | URL) =>
    String(input).endsWith('/api/v1/donors/me') && preferredChannel !== 'FAILS' ? Response.json({ preferredChannel, consents: [] }) : new Response(null, { status: 503 });
  const backend = createNotificationsBackend({ roles: ['donor'], next, ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: <DonorChannels /> }], PATH, backend.fetch, ['donor']) };
}
const settings = (fields: Partial<NotificationSettings>): NotificationSettings => ({ ...SETTINGS_EMAIL, ...fields });
const ready = () => screen.findByRole('group', { name: 'Canal' });
const option = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar canal' }));
const pointer = (fine: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: fine, addEventListener: () => {}, removeEventListener: () => {} }));

beforeEach(() => {
  pointer(false);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOTIFICATIONS_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
});

describe('the channel of the donor', () => {
  it('says by which channel the messages go out now, and lets the donor choose', async () => {
    const { log } = open({ settings: SETTINGS_TELEGRAM });
    expect(screen.getByRole('heading', { level: 1, name: 'Canal de los avisos' })).toBeDefined();
    await ready();

    expect(screen.getByText('Ahora te escribimos por Telegram.')).toBeDefined();
    expect(option('Telegram').checked).toBe(true);
    expect(screen.getByRole('link', { name: 'Volver a las notificaciones' }).getAttribute('href')).toBe('/donor/notifications');

    fireEvent.click(option('Correo electrónico'));
    save();

    expect(await screen.findByText('Guardado. Ahora te escribimos por correo electrónico (persona@example.com).')).toBeDefined();
    expect(log()).toContain('PUT /settings');
    expect(option('Correo electrónico').checked).toBe(true);
  });

  it('sends the ETag of what is on screen', async () => {
    const { calls } = open({ settings: SETTINGS_TELEGRAM });
    await ready();
    fireEvent.click(option('Correo electrónico'));
    save();
    await screen.findByText(/^Guardado/);
    expect(calls.find(({ method }) => method === 'PUT')).toMatchObject({ ifMatch: '"5"', body: { channel: 'EMAIL' } });
  });

  it('reloads and says so when the settings changed elsewhere (412), and the next try works', async () => {
    const { touchSettings, log } = open({ settings: SETTINGS_TELEGRAM });
    await ready();
    touchSettings();
    fireEvent.click(option('Correo electrónico'));
    save();

    expect((await screen.findByRole('alert')).textContent).toContain('Tus preferencias cambiaron, se recargaron.');
    await waitFor(() => expect(log().filter((call) => call === 'GET /settings')).toHaveLength(2));
    await waitFor(() => expect(option('Telegram').checked).toBe(true));

    fireEvent.click(option('Correo electrónico'));
    save();
    expect(await screen.findByText(/^Guardado/)).toBeDefined();
  });

  it('asks to connect Telegram before choosing it, without calling the service', async () => {
    const { calls } = open();
    await ready();
    fireEvent.click(option('Telegram'));
    save();

    expect(screen.getByRole('alert').textContent).toContain('Vincula primero tu cuenta de Telegram.');
    // The next save is the only one: a wrong one of Telegram would be before it.
    fireEvent.click(option('Correo electrónico'));
    save();
    await screen.findByText(/^Guardado/);
    expect(calls.filter(({ method }) => method === 'PUT').map(({ body }) => body)).toEqual([{ channel: 'EMAIL' }]);
  });

  it('chooses Telegram once it is connected', async () => {
    const { calls } = open({ settings: { ...SETTINGS_TELEGRAM, channel: 'EMAIL', effectiveChannel: 'EMAIL' } });
    await ready();
    fireEvent.click(option('Telegram'));
    save();

    expect(await screen.findByText('Guardado. Ahora te escribimos por Telegram.')).toBeDefined();
    expect(calls.find(({ method }) => method === 'PUT')!.body).toEqual({ channel: 'TELEGRAM' });
    expect(option('Telegram').checked).toBe(true);
  });

  it('starts with the channel the donor chose in the profile while Telegram is not connected', async () => {
    open({}, 'TELEGRAM');
    await ready();

    await waitFor(() => expect(option('Telegram').checked).toBe(true));
    expect(screen.getByText(/En tu perfil elegiste Telegram/)).toBeDefined();
    expect(screen.getByText('Ahora te escribimos por correo electrónico (persona@example.com).')).toBeDefined();
  });

  it('does not let the profile change what the donor chose here', async () => {
    open({ settings: { ...SETTINGS_TELEGRAM, channel: 'EMAIL', effectiveChannel: 'EMAIL' } }, 'TELEGRAM');
    await ready();
    await act(async () => {});

    expect(option('Correo electrónico').checked).toBe(true);
    expect(screen.queryByText(/En tu perfil elegiste/)).toBeNull();
  });

  it('explains to who chose the notices on the phone that they go by email for now', async () => {
    open({}, 'PUSH');
    expect(await screen.findByText(/Los avisos en el teléfono todavía no existen/)).toBeDefined();
    cleanup();
    open({ settings: settings({ channel: 'PUSH' }) });
    expect(await screen.findByText(/Los avisos en el teléfono todavía no existen/)).toBeDefined();
    expect(option('Correo electrónico').checked).toBe(true);
  });

  it('works without the profile', async () => {
    open({}, 'FAILS');
    await ready();
    expect(option('Correo electrónico').checked).toBe(true);
  });

  it('saves once however many times the button is pressed', async () => {
    let answer: () => void = () => {};
    const { calls } = open({ settings: SETTINGS_TELEGRAM, intercept: ({ method }) => (method === 'PUT' ? new Promise<undefined>((resolve) => (answer = () => resolve(undefined))) : undefined) });
    await ready();
    const puts = () => calls.filter(({ method }) => method === 'PUT');
    fireEvent.click(option('Correo electrónico'));
    save();
    save();
    await waitFor(() => expect(puts()).toHaveLength(1));
    answer();

    await screen.findByText(/^Guardado/);
    expect(puts()).toHaveLength(1);
  });

  it('says that only the inbox is left when there is no address', async () => {
    open({ settings: settings({ effectiveChannel: null, email: null }) });
    await ready();
    expect(screen.getByText('Por ahora solo verás los mensajes aquí: no tenemos un correo verificado ni un Telegram vinculado.')).toBeDefined();
  });
});

describe('Telegram', () => {
  const connect = () => fireEvent.click(screen.getByRole('button', { name: 'Vincular Telegram' }));

  it('opens the bot with the code in the link and says until when it works', async () => {
    const { log } = open();
    await ready();
    connect();

    const link = await screen.findByRole('link', { name: 'Abrir Telegram' });
    expect(link.getAttribute('href')).toBe(TELEGRAM_LINK.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(/Presiona Iniciar en Telegram/)).toBeDefined();
    expect(screen.getByText('10:15').parentElement!.textContent).toBe('El enlace vence a las 10:15.');
    expect(log().filter((call) => call.startsWith('POST'))).toEqual(['POST /telegram-links']);
    // A phone opens the link itself.
    expect(screen.queryByRole('img', { name: /Código QR/ })).toBeNull();
  });

  it('shows a QR on a computer', async () => {
    pointer(true);
    open();
    await ready();
    connect();
    expect(await screen.findByRole('img', { name: 'Código QR para abrir Telegram en tu celular' })).toBeDefined();
  });

  it('does not draw the QR on a phone, which opens the link by itself', async () => {
    // Drawn once first: from then on its chunk is there and its absence means something.
    pointer(true);
    open();
    await ready();
    connect();
    await screen.findByRole('img', { name: /^Código QR/ });
    cleanup();

    pointer(false);
    open();
    await ready();
    connect();
    expect(await screen.findByRole('link', { name: 'Abrir Telegram' })).toBeDefined();
    expect(screen.queryByRole('img', { name: /^Código QR/ })).toBeNull();
  });

  it('never follows a link that is not of Telegram', async () => {
    open({ intercept: ({ path }) => (path.endsWith('/telegram-links') ? Response.json({ ...TELEGRAM_LINK, url: 'https://evil.example/?start=1' }, { status: 201 }) : undefined) });
    await ready();
    connect();
    expect((await screen.findByRole('alert')).textContent).toContain('No pudimos preparar el enlace');
    expect(screen.queryByRole('link', { name: 'Abrir Telegram' })).toBeNull();
  });

  it('says that it is connected when the donor comes back from Telegram', async () => {
    const { linkTelegram } = open();
    await ready();
    connect();
    await screen.findByRole('link', { name: 'Abrir Telegram' });

    linkTelegram();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect(await screen.findByText(/^Vinculado el 23 de diciembre de 2026/)).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Abrir Telegram' })).toBeNull();
    expect(option('Telegram').checked).toBe(true);
    expect(screen.queryByText('123456789')).toBeNull();
  });

  it('says when the link expired and offers another', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(NOTIFICATIONS_NOW));
    open();
    await ready();
    connect();
    await screen.findByRole('link', { name: 'Abrir Telegram' });

    act(() => void vi.advanceTimersByTime(11 * 60_000));

    expect(screen.getByText('El enlace venció.')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Abrir Telegram' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir otro enlace' }));
    await act(async () => {});
  });

  it('disconnects it and goes back to email', async () => {
    const { log } = open({ settings: SETTINGS_TELEGRAM });
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular Telegram' }));

    expect(await screen.findByText('Telegram quedó desvinculado.')).toBeDefined();
    expect(log()).toContain('DELETE /telegram-link');
    await waitFor(() => expect(option('Correo electrónico').checked).toBe(true));
    expect(screen.getByRole('button', { name: 'Vincular Telegram' })).toBeDefined();
  });

  it('is not offered where there is no bot', async () => {
    open({ settings: settings({ telegram: { available: false, linked: false } }) }, 'TELEGRAM');
    await ready();
    await act(async () => {});

    expect(option('Telegram').disabled).toBe(true);
    expect(option('Correo electrónico').checked).toBe(true);
    expect(screen.getByText('Por ahora solo podemos escribirte por correo.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Vincular Telegram' })).toBeNull();
  });

  it.each([
    [() => problem(NOTIFICATION_PROBLEMS.linkLimit, { 'Retry-After': '1200' }), 'Demasiados enlaces'],
    [() => problem(NOTIFICATION_PROBLEMS.noBot), 'Telegram no disponible'],
    [() => gateway(503), 'El servicio no está disponible.'],
    [() => gateway(403), 'Sin permiso'],
  ])('explains a link that was refused (%#)', async (answer, title) => {
    open({ intercept: ({ method }) => (method === 'POST' ? answer() : undefined) });
    await ready();
    connect();
    expect((await screen.findByRole('alert')).textContent).toContain(title);
  });
});

describe('the consents', () => {
  it('says which messages depend on each one, and leads to them', async () => {
    open();
    await ready();
    const region = within(screen.getByRole('region', { name: 'Tus consentimientos' }));

    expect(region.getByText('Mensajes de tus citas').parentElement!.textContent).toContain('Los recibes');
    expect(region.getByText('«Ya puedes volver a donar»').parentElement!.textContent).toContain('No los recibes');
    expect(region.getByRole('link', { name: 'Cambiar mis consentimientos' }).getAttribute('href')).toBe('/donor/consents');
  });
});

describe('a read that fails', () => {
  it.each([
    [401, 'Ingresar de nuevo'],
    [403, null],
    [404, null],
    [429, null],
    [503, 'Reintentar'],
  ])('explains a %i', async (status, name) => {
    open({ intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });
    expect(await screen.findByText('No pudimos cargar tu canal')).toBeDefined();
    for (const button of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name: button }) !== null, button).toBe(button === name);
  });

  it('asks a donor who has just registered to wait', async () => {
    open({ intercept: () => problem(NOTIFICATION_PROBLEMS.notReady, { 'Retry-After': '42' }) });
    expect(await screen.findByText(/Tu perfil se está preparando/)).toBeDefined();
  });
});

describe('Qr', () => {
  it('draws the text in modules, with a quiet zone and dark on light in both themes', () => {
    const { container } = render(<Qr text="https://t.me/yawar_bot?start=ONE" label="Código" />);
    const svg = screen.getByRole('img', { name: 'Código' });
    const size = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
    // Version 1 to 40: 17 + 4 n modules, and 4 of quiet zone on each side.
    expect((size - 8 - 17) % 4).toBe(0);
    // Each module drawn is one the encoder made dark for this very text.
    const drawn = [...container.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => `${x},${y}`);
    const { data } = encode('https://t.me/yawar_bot?start=ONE', { ecc: 'M', border: 4 });
    expect(drawn).toEqual(data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`${x},${y}`] : []))));
    expect(container.querySelector('rect')!.getAttribute('fill')).toBe('#fff');
    // The code is in the drawing only, not in the text of the page.
    expect(container.textContent).toBe('');
  });
});

// Agreed for YAW-410 of the backend: `campaignInvitations` in the settings, apart from the consents and from the channel.
describe('the campaign invitations of the donor', () => {
  const invitations = () => screen.findByRole<HTMLInputElement>('switch', { name: 'Recibir invitaciones a donar' });
  const puts = (calls: ReadonlyArray<{ method: string }>) => calls.filter(({ method }) => method === 'PUT');
  const OFF = 'Ya no recibirás invitaciones a donar. Los avisos de tus citas siguen llegando.';

  it('shows them on, in a section of their own, and says that the appointment notices do not depend on them', async () => {
    open();
    expect((await invitations()).checked).toBe(true);

    const section = within(screen.getByRole('region', { name: 'Invitaciones a donar' }));
    expect(section.getByText('Te escribimos cuando hace falta sangre de tu tipo. Si las apagas, seguirás recibiendo los avisos de tus citas.')).toBeDefined();
    expect(section.getByText('Apagarlas no cambia tus consentimientos.')).toBeDefined();
    // Apart from the consents: their section has no switch and still says what each consent allows.
    expect(within(screen.getByRole('region', { name: 'Tus consentimientos' })).queryByRole('switch')).toBeNull();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });

  it('turns them off at once, with the version on screen and the channel as it is stored, and says what follows', async () => {
    const { calls } = open({ settings: SETTINGS_TELEGRAM });
    const toggle = await invitations();
    // A channel chosen and not saved stays out of this.
    fireEvent.click(option('Correo electrónico'));

    fireEvent.click(toggle);

    expect(await screen.findByText(OFF)).toBeDefined();
    expect(puts(calls)).toHaveLength(1);
    expect(puts(calls)[0]).toMatchObject({ ifMatch: '"5"', body: { channel: 'TELEGRAM', campaignInvitations: false } });
    await waitFor(async () => expect((await invitations()).checked).toBe(false));
  });

  it('turns them on again from the same place', async () => {
    const { calls } = open({ settings: settings({ campaignInvitations: false }) });
    const toggle = await invitations();
    expect(toggle.checked).toBe(false);

    fireEvent.click(toggle);

    expect(await screen.findByText('Volverás a recibir invitaciones a donar.')).toBeDefined();
    expect(puts(calls)[0]).toMatchObject({ ifMatch: '"4"', body: { channel: 'EMAIL', campaignInvitations: true } });
    await waitFor(async () => expect((await invitations()).checked).toBe(true));
  });

  it('asks once, however many times the switch is pressed', async () => {
    const { calls } = open();
    const toggle = await invitations();

    fireEvent.click(toggle);
    fireEvent.click(toggle);

    await screen.findByText(OFF);
    expect(puts(calls)).toHaveLength(1);
  });

  it('reads the settings again and says so when they changed elsewhere (412), leaving the switch as the service has it', async () => {
    const { touchSettings, log } = open();
    const toggle = await invitations();
    touchSettings();

    fireEvent.click(toggle);

    const section = within(screen.getByRole('region', { name: 'Invitaciones a donar' }));
    expect((await section.findByRole('alert')).textContent).toContain('Tus preferencias cambiaron, se recargaron.');
    await waitFor(() => expect(log().filter((call) => call === 'GET /settings')).toHaveLength(2));
    expect((await invitations()).checked).toBe(true);
    expect(screen.queryByText(OFF)).toBeNull();
  });

  it.each([[403], [429], [503]])('says that a %i did not change them, in their section', async (status) => {
    open({ intercept: ({ method }) => (method === 'PUT' ? gateway(status, status === 429 ? { 'Retry-After': '30' } : {}) : undefined) });

    fireEvent.click(await invitations());

    const section = within(screen.getByRole('region', { name: 'Invitaciones a donar' }));
    expect(await section.findByRole('alert')).toBeDefined();
    expect((await invitations()).checked).toBe(true);
    expect(screen.queryByText(OFF)).toBeNull();
    // The failure of one section does not show in the form of the channel.
    expect(within(screen.getByRole('region', { name: 'Por dónde te escribimos' })).queryByRole('alert')).toBeNull();
  });

  it('shows no switch when the service does not send the value (a service older than the agreement)', async () => {
    open({ settings: settings({ campaignInvitations: undefined }) });
    await ready();

    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Invitaciones a donar' })).toBeNull();
  });
});
