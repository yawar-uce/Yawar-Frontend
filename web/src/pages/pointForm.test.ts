import { POINT_FIXED, POINT_TEMPORARY } from '@yawar/shared/testing';
import { describe, expect, it } from 'vitest';
import {
  ADD_WINDOW_ID,
  classifySaveFailure,
  collectErrors,
  DAY_OPTIONS,
  emptyValues,
  emptyWindow,
  fieldId,
  hasErrors,
  loadPointErrorMessage,
  newWindowKey,
  parseDecimal,
  SAVE_FAILURE_TEXT,
  serverFieldErrors,
  toDraft,
  TOO_MANY_WINDOWS,
  valuesFromPoint,
  windowFieldId,
  type PointFormValues,
} from './pointForm';

const TODAY = '2026-12-11';

const valid = (changes: Partial<PointFormValues> = {}): PointFormValues => ({
  ...emptyValues(),
  name: 'Cruz Roja Cuenca',
  address: 'Av. Loja, Cuenca',
  lat: '-2.9001',
  lon: '-79,0059',
  ...changes,
});

describe('the initial values', () => {
  it('start a fixed point with one editable window and nothing else', () => {
    const values = emptyValues();

    expect(values).toMatchObject({ name: '', address: '', type: 'FIXED', lat: '', lon: '', validFrom: '', validTo: '' });
    expect(values.schedules).toHaveLength(1);
    expect(values.schedules[0]).toMatchObject({ dayOfWeek: 'MONDAY', opens: '08:00', closes: '12:00', slotMinutes: '30', capacity: '4' });
  });

  it('gives each row its own key', () => {
    expect(newWindowKey()).not.toBe(newWindowKey());
    expect(emptyWindow('FRIDAY')).toMatchObject({ dayOfWeek: 'FRIDAY' });
    expect(emptyWindow().key).not.toBe(emptyWindow().key);
  });

  it('copy a point into text, cutting the seconds of the times', () => {
    const values = valuesFromPoint(POINT_FIXED);

    expect(values).toMatchObject({ name: 'Cruz Roja Quito', type: 'FIXED', lat: '-0.2102', lon: '-78.5043', validFrom: '', validTo: '' });
    expect(values.schedules).toHaveLength(7);
    expect(values.schedules[5]).toMatchObject({ dayOfWeek: 'FRIDAY', opens: '14:00', closes: '20:00', slotMinutes: '30', capacity: '4' });
    expect(new Set(values.schedules.map((window) => window.key)).size).toBe(7);
  });

  it('keep the dates of a temporary point, and leave empty what the API did not state', () => {
    expect(valuesFromPoint(POINT_TEMPORARY)).toMatchObject({ type: 'TEMPORARY', validFrom: '2026-12-14', validTo: '2026-12-18' });
    const bare = valuesFromPoint({ ...POINT_FIXED, schedules: [{ dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '09:00:00' }] });
    expect(bare.schedules[0]).toMatchObject({ slotMinutes: '', capacity: '' });
  });

  it('list the days from Monday, in Spanish', () => {
    expect(DAY_OPTIONS.map(([, label]) => label)).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);
    expect(DAY_OPTIONS[0][0]).toBe('MONDAY');
  });
});

describe('parseDecimal', () => {
  it.each([
    ['-0.2102', -0.2102],
    ['-0,2102', -0.2102],
    [' 12 ', 12],
  ])('reads %j', (text, number) => expect(parseDecimal(text)).toBe(number));

  it.each(['', '  ', 'abc', '1.2.3'])('gives NaN for %j', (text) => expect(parseDecimal(text)).toBeNaN());
});

describe('toDraft', () => {
  it('reads the numbers of the text and leaves an empty whole number undefined', () => {
    const values = valid();
    values.schedules[0].slotMinutes = ' ';
    values.schedules[0].capacity = '6';

    const draft = toDraft(values);

    expect(draft).toMatchObject({ lat: -2.9001, lon: -79.0059, type: 'FIXED' });
    expect(draft.schedules[0]).toMatchObject({ slotMinutes: undefined, capacity: 6, opens: '08:00' });
  });
});

describe('collectErrors', () => {
  it('finds nothing wrong with a complete point', () => {
    const { errors, summary } = collectErrors(valid(), TODAY);

    expect(hasErrors(errors)).toBe(false);
    expect(summary).toEqual([]);
  });

  it('says what is wrong with each field, in Spanish, in the order of the page', () => {
    const { errors, summary } = collectErrors(valid({ name: '', address: 'x'.repeat(251), lat: 'abc', lon: '200' }), TODAY);

    expect(errors.fields).toEqual({
      name: 'Escribe el nombre del punto.',
      address: 'La dirección no puede tener más de 250 caracteres.',
      lat: 'Escribe la latitud como un número, por ejemplo -0.2102.',
      lon: 'La longitud debe estar entre -180 y 180.',
    });
    expect(summary.map((item) => item.targetId)).toEqual([fieldId('name'), fieldId('address'), fieldId('lat'), fieldId('lon')]);
    expect(summary[0].message).toBe('Nombre: Escribe el nombre del punto.');
  });

  it('checks the dates of a temporary point only', () => {
    const fixed = collectErrors(valid({ validFrom: 'x', validTo: 'y' }), TODAY);
    const temporary = collectErrors(valid({ type: 'TEMPORARY', validFrom: '2026-12-18', validTo: '2026-12-14' }), TODAY);
    const past = collectErrors(valid({ type: 'TEMPORARY', validFrom: '2026-12-01', validTo: '2026-12-10' }), TODAY);
    const empty = collectErrors(valid({ type: 'TEMPORARY' }), TODAY);

    expect(hasErrors(fixed.errors)).toBe(false);
    expect(temporary.errors.fields.validTo).toBe('El último día no puede ser anterior al primero.');
    expect(past.errors.fields.validTo).toBe('El último día no puede ser anterior a hoy.');
    expect(empty.errors.fields).toEqual({ validFrom: 'Indica el primer día de la jornada.', validTo: 'Indica el último día de la jornada.' });
  });

  it('puts each issue of a row on its control, with the row number in the summary', () => {
    const values = valid({ schedules: [emptyWindow(), emptyWindow('TUESDAY')] });
    values.schedules[1] = { ...values.schedules[1], opens: '', closes: '12:00', slotMinutes: '3', capacity: '0' };

    const { errors, summary } = collectErrors(values, TODAY);

    expect(errors.windows[0]).toEqual({});
    expect(errors.windows[1]).toEqual({
      opens: 'Indica la hora de apertura.',
      slotMinutes: 'Los minutos por cupo deben ser un número entero de 5 a 240.',
      capacity: 'Las personas por cupo deben ser un número entero de 1 a 500.',
    });
    expect(summary.map((item) => item.message)).toEqual([
      'Horario 2: Indica la hora de apertura.',
      'Horario 2: Los minutos por cupo deben ser un número entero de 5 a 240.',
      'Horario 2: Las personas por cupo deben ser un número entero de 1 a 500.',
    ]);
    expect(summary[0].targetId).toBe(windowFieldId(values.schedules[1].key, 'opens'));
  });

  it('shows one message per control when several issues land on it', () => {
    const values = valid({ schedules: [{ ...emptyWindow(), opens: '12:00', closes: '08:00', slotMinutes: '7' }] });

    const { errors } = collectErrors(values, TODAY);

    expect(errors.windows[0].closes).toBe('La hora de cierre debe ser posterior a la de apertura.');
    expect(errors.windows[0].slotMinutes).toBeUndefined();
  });

  it('explains that a window is not a whole number of slots', () => {
    const values = valid({ schedules: [{ ...emptyWindow(), opens: '08:00', closes: '12:10' }] });

    expect(collectErrors(values, TODAY).errors.windows[0].slotMinutes).toBe(
      'El tiempo entre apertura y cierre debe ser un múltiplo de los minutos por cupo.',
    );
  });

  it('names the other row of an overlap, on the row and not on a control', () => {
    const first = emptyWindow();
    const second = { ...emptyWindow(), opens: '10:00', closes: '14:00' };

    const { errors, summary } = collectErrors(valid({ schedules: [first, second] }), TODAY);

    expect(errors.windows[0].row).toBe('Se cruza con el horario 2 del mismo día.');
    expect(errors.windows[1].row).toBe('Se cruza con el horario 1 del mismo día.');
    expect(summary[0]).toEqual({ targetId: windowFieldId(first.key, 'dayOfWeek'), message: 'Horario 1: Se cruza con el horario 2 del mismo día.' });
    expect(hasErrors(errors)).toBe(true);
  });

  it('flags more than 28 windows on the add button', () => {
    const many = Array.from({ length: 29 }, () => ({ ...emptyWindow(), opens: '08:00', closes: '08:05', slotMinutes: '5', dayOfWeek: 'MONDAY' as const }));

    const { errors, summary } = collectErrors(valid({ schedules: many }), TODAY);

    expect(errors.schedules).toBe(TOO_MANY_WINDOWS);
    expect(summary.at(-1)).toEqual({ targetId: ADD_WINDOW_ID, message: 'Un punto puede tener como máximo 28 horarios.' });
  });

  it('takes today from the Ecuador clock when none is given', () => {
    expect(collectErrors(valid({ type: 'TEMPORARY', validFrom: '2020-01-01', validTo: '2020-01-02' })).errors.fields.validTo).toBe(
      'El último día no puede ser anterior a hoy.',
    );
  });
});

describe('serverFieldErrors', () => {
  const rows = [emptyWindow(), emptyWindow('TUESDAY')];

  it('puts the fields a 400 names on their controls', () => {
    const { errors, summary } = serverFieldErrors(['lat', 'name'], rows);

    expect(errors.fields).toEqual({
      lat: 'El servidor no aceptó este dato. Revísalo.',
      name: 'El servidor no aceptó este dato. Revísalo.',
    });
    expect(summary.map((item) => item.targetId)).toEqual([fieldId('lat'), fieldId('name')]);
  });

  it('puts "schedules[1].opens" on that row and control, and an unknown member on the row', () => {
    const { errors, summary } = serverFieldErrors(['schedules[1].opens', 'schedules[0]', 'schedules[0].dayOfWeek'], rows);

    expect(errors.windows[1].opens).toBe('El servidor no aceptó este dato. Revísalo.');
    expect(errors.windows[0].row).toBe('El servidor no aceptó este dato. Revísalo.');
    expect(summary[0]).toEqual({
      targetId: windowFieldId(rows[1].key, 'opens'),
      message: 'Horario 2, abre: El servidor no aceptó este dato. Revísalo.',
    });
    expect(summary[1].targetId).toBe(windowFieldId(rows[0].key, 'dayOfWeek'));
  });

  it('says something general for a name it does not know, a row that is not there, or no name at all', () => {
    for (const fields of [['type'], ['schedules[9].opens'], ['schedules'], []]) {
      const { errors, summary } = serverFieldErrors(fields, rows);

      expect(hasErrors(errors), fields.join()).toBe(false);
      expect(summary.map((item) => item.message), fields.join()).toEqual(['El servidor no aceptó algunos datos. Revisa el formulario.']);
    }
  });
});

describe('classifySaveFailure', () => {
  it.each([
    [{ status: 400, code: 'invalid-request' }, { kind: 'invalid-fields' }],
    [{ status: 401 }, { kind: 'session' }],
    [{ status: 403 }, { kind: 'forbidden' }],
    [{ status: 404, code: 'point-not-found' }, { kind: 'not-found' }],
    [{ status: 409, code: 'concurrent-change' }, { kind: 'concurrent' }],
    [{ status: 412, code: 'stale-point' }, { kind: 'stale' }],
    [{ status: 422, code: 'point-closed' }, { kind: 'closed' }],
    [{ status: 422, code: 'invalid-point', detail: 'La fecha final ya pasó.' }, { kind: 'invalid-point', detail: 'La fecha final ya pasó.' }],
    [{ status: 428, code: 'if-match-required' }, { kind: 'if-match-required' }],
    [{ status: 503 }, { kind: 'other' }],
    [{ status: 0 }, { kind: 'other' }],
    [{ status: 409, code: 'something-else' }, { kind: 'other' }],
  ])('reads %j', (problem, failure) => {
    expect(classifySaveFailure(problem)).toEqual(failure);
  });

  it('has a Spanish text for every kind, none of them the English reason', () => {
    for (const text of Object.values(SAVE_FAILURE_TEXT)) expect(text).toMatch(/[.]$/);
    expect(Object.keys(SAVE_FAILURE_TEXT)).toHaveLength(10);
  });
});

describe('loadPointErrorMessage', () => {
  it.each([
    [404, 'No encontramos este punto. Puede que ya no exista.'],
    [401, 'Tu sesión expiró. Vuelve a ingresar.'],
    [403, 'Tu cuenta no tiene permiso para gestionar puntos de donación.'],
    [429, 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.'],
    [503, 'No pudimos cargar el punto. El servicio no está disponible en este momento.'],
  ])('for %i', (status, text) => expect(loadPointErrorMessage(status)).toBe(text));
});
