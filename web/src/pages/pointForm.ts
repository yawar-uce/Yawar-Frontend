import {
  DAYS_OF_WEEK,
  ecuadorDayKey,
  scheduleTime,
  type DayOfWeek,
  type ParsedProblem,
  type PointResponse,
  type PointType,
} from '@yawar/shared';
import { POINT_LIMITS, validatePoint, type FieldIssue, type PointDraft, type WindowIssue } from '@yawar/shared/pointDraft';

/** What the form holds while it is edited: everything as text, as the controls give it. */
export interface WindowValues {
  /** Identifies the row across adds and removes; never sent. */
  key: string;
  dayOfWeek: DayOfWeek;
  opens: string;
  closes: string;
  slotMinutes: string;
  capacity: string;
}

export interface PointFormValues {
  name: string;
  address: string;
  type: PointType;
  lat: string;
  lon: string;
  validFrom: string;
  validTo: string;
  schedules: WindowValues[];
}

export type TopField = 'name' | 'address' | 'lat' | 'lon' | 'validFrom' | 'validTo';
export type WindowField = 'opens' | 'closes' | 'slotMinutes' | 'capacity';

/** The message of each field and of each row; a row's own message ("row") is about the row as a whole. */
export interface FormErrors {
  fields: Partial<Record<TopField, string>>;
  windows: Array<Partial<Record<WindowField | 'row', string>>>;
  /** About the whole schedule (too many windows). */
  schedules?: string;
}

/** One line of the summary: what is wrong, and the control to take the user to. */
export interface SummaryItem {
  targetId: string;
  message: string;
}

let counter = 0;
/** A key for a new row. Not an id of the API: it only lives in the form. */
export const newWindowKey = () => `w${(counter += 1)}`;

export const fieldId = (field: TopField) => `point-${field}`;
export const windowFieldId = (key: string, field: WindowField | 'dayOfWeek') => `window-${key}-${field}`;
export const ADD_WINDOW_ID = 'point-add-window';

export function emptyWindow(dayOfWeek: DayOfWeek = 'MONDAY'): WindowValues {
  return { key: newWindowKey(), dayOfWeek, opens: '08:00', closes: '12:00', slotMinutes: '30', capacity: '4' };
}

export function emptyValues(): PointFormValues {
  return { name: '', address: '', type: 'FIXED', lat: '', lon: '', validFrom: '', validTo: '', schedules: [emptyWindow()] };
}

/** The form with the data of a point, to edit it. Times lose their seconds; the dates a fixed point lacks are ''. */
export function valuesFromPoint(point: PointResponse): PointFormValues {
  return {
    name: point.name,
    address: point.address,
    type: point.type,
    lat: String(point.lat),
    lon: String(point.lon),
    validFrom: point.validFrom ?? '',
    validTo: point.validTo ?? '',
    schedules: point.schedules.map((window) => ({
      key: newWindowKey(),
      dayOfWeek: window.dayOfWeek,
      opens: scheduleTime(window.opens),
      closes: scheduleTime(window.closes),
      slotMinutes: window.slotMinutes === undefined ? '' : String(window.slotMinutes),
      capacity: window.capacity === undefined ? '' : String(window.capacity),
    })),
  };
}

/** A number typed with a point or a comma ("-0,21"); NaN while empty or not a number. */
export function parseDecimal(text: string): number {
  const trimmed = text.trim().replace(',', '.');
  return trimmed === '' ? Number.NaN : Number(trimmed);
}

const wholeNumber = (text: string): number | undefined => {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : Number(trimmed);
};

/** The values as the shared rules read them. */
export function toDraft(values: PointFormValues): PointDraft {
  return {
    name: values.name,
    address: values.address,
    lat: parseDecimal(values.lat),
    lon: parseDecimal(values.lon),
    type: values.type,
    validFrom: values.validFrom,
    validTo: values.validTo,
    schedules: values.schedules.map((window) => ({
      dayOfWeek: window.dayOfWeek,
      opens: window.opens,
      closes: window.closes,
      slotMinutes: wholeNumber(window.slotMinutes),
      capacity: wholeNumber(window.capacity),
    })),
  };
}

const DAY_LABEL: Readonly<Record<DayOfWeek, string>> = {
  MONDAY: 'Lunes',
  TUESDAY: 'Martes',
  WEDNESDAY: 'Miércoles',
  THURSDAY: 'Jueves',
  FRIDAY: 'Viernes',
  SATURDAY: 'Sábado',
  SUNDAY: 'Domingo',
};

/** The days of the select, in week order. */
export const DAY_OPTIONS: ReadonlyArray<readonly [DayOfWeek, string]> = DAYS_OF_WEEK.map((day) => [day, DAY_LABEL[day]] as const);

const FIELD_TEXT: Record<TopField, Partial<Record<FieldIssue, string>>> = {
  name: {
    required: 'Escribe el nombre del punto.',
    'too-long': `El nombre no puede tener más de ${POINT_LIMITS.nameMaxLength} caracteres.`,
  },
  address: {
    required: 'Escribe la dirección del punto.',
    'too-long': `La dirección no puede tener más de ${POINT_LIMITS.addressMaxLength} caracteres.`,
  },
  lat: {
    'not-a-number': 'Escribe la latitud como un número, por ejemplo -0.2102.',
    'out-of-range': `La latitud debe estar entre ${POINT_LIMITS.lat.min} y ${POINT_LIMITS.lat.max}.`,
  },
  lon: {
    'not-a-number': 'Escribe la longitud como un número, por ejemplo -78.5043.',
    'out-of-range': `La longitud debe estar entre ${POINT_LIMITS.lon.min} y ${POINT_LIMITS.lon.max}.`,
  },
  validFrom: {
    required: 'Indica el primer día de la jornada.',
    'invalid-date': 'Escribe una fecha válida.',
  },
  validTo: {
    required: 'Indica el último día de la jornada.',
    'invalid-date': 'Escribe una fecha válida.',
    'valid-to-before-valid-from': 'El último día no puede ser anterior al primero.',
    'valid-to-in-the-past': 'El último día no puede ser anterior a hoy.',
  },
};

const WINDOW_TEXT: Record<WindowIssue, string> = {
  'opens-invalid': 'Indica la hora de apertura.',
  'closes-invalid': 'Indica la hora de cierre.',
  'closes-not-after-opens': 'La hora de cierre debe ser posterior a la de apertura.',
  'slot-minutes-out-of-range': `Los minutos por cupo deben ser un número entero de ${POINT_LIMITS.slotMinutes.min} a ${POINT_LIMITS.slotMinutes.max}.`,
  'window-not-multiple-of-slot': 'El tiempo entre apertura y cierre debe ser un múltiplo de los minutos por cupo.',
  'capacity-out-of-range': `Las personas por cupo deben ser un número entero de ${POINT_LIMITS.capacity.min} a ${POINT_LIMITS.capacity.max}.`,
  'overlaps-another-window': '',
};

/** The control of a row each issue is shown on. */
const WINDOW_ISSUE_FIELD: Record<Exclude<WindowIssue, 'overlaps-another-window'>, WindowField> = {
  'opens-invalid': 'opens',
  'closes-invalid': 'closes',
  'closes-not-after-opens': 'closes',
  'slot-minutes-out-of-range': 'slotMinutes',
  'window-not-multiple-of-slot': 'slotMinutes',
  'capacity-out-of-range': 'capacity',
};

export const TOO_MANY_WINDOWS = `Un punto puede tener como máximo ${POINT_LIMITS.maxWindows} horarios.`;
const SERVER_FIELD = 'El servidor no aceptó este dato. Revísalo.';

const TOP_ORDER: readonly TopField[] = ['name', 'address', 'lat', 'lon', 'validFrom', 'validTo'];
const TOP_LABEL: Record<TopField, string> = {
  name: 'Nombre',
  address: 'Dirección',
  lat: 'Latitud',
  lon: 'Longitud',
  validFrom: 'Primer día',
  validTo: 'Último día',
};
const WINDOW_LABEL: Record<WindowField | 'row', string> = {
  opens: 'abre',
  closes: 'cierra',
  slotMinutes: 'minutos por cupo',
  capacity: 'personas por cupo',
  row: 'horario',
};

/**
 * Every client-side rule of the form, as messages per control and as the list of the summary. The summary is in the order
 * of the page: the point's data, then each row, then the number of rows.
 */
export function collectErrors(
  values: PointFormValues,
  today: string = ecuadorDayKey(new Date()),
): { errors: FormErrors; summary: SummaryItem[] } {
  const validation = validatePoint(toDraft(values), today);
  const errors: FormErrors = { fields: {}, windows: values.schedules.map(() => ({})) };
  const summary: SummaryItem[] = [];

  for (const field of TOP_ORDER) {
    const issue = validation[field];
    const message = issue ? FIELD_TEXT[field][issue] : undefined;
    if (message) {
      errors.fields[field] = message;
      summary.push({ targetId: fieldId(field), message: `${TOP_LABEL[field]}: ${message}` });
    }
  }

  values.schedules.forEach((window, index) => {
    const slot = errors.windows[index];
    for (const issue of validation.schedules.windows[index]) {
      if (issue === 'overlaps-another-window') {
        const other = validation.schedules.overlapsWith[index];
        slot.row = `Se cruza con el horario ${(other ?? 0) + 1} del mismo día.`;
        summary.push({ targetId: windowFieldId(window.key, 'dayOfWeek'), message: `Horario ${index + 1}: ${slot.row}` });
        continue;
      }
      const field = WINDOW_ISSUE_FIELD[issue];
      if (slot[field]) continue;
      slot[field] = WINDOW_TEXT[issue];
      summary.push({ targetId: windowFieldId(window.key, field), message: `Horario ${index + 1}: ${WINDOW_TEXT[issue]}` });
    }
  });

  if (validation.schedules.tooMany) {
    errors.schedules = TOO_MANY_WINDOWS;
    summary.push({ targetId: ADD_WINDOW_ID, message: TOO_MANY_WINDOWS });
  }
  return { errors, summary };
}

export function hasErrors(errors: FormErrors): boolean {
  return (
    Object.keys(errors.fields).length > 0 ||
    errors.schedules !== undefined ||
    errors.windows.some((slot) => Object.keys(slot).length > 0)
  );
}

/** What the server said about the data: messages per control where it named one, and what is left for the summary. */
export interface ServerErrors {
  errors: FormErrors;
  summary: SummaryItem[];
}

/**
 * Puts the `fields` of a 400 invalid-request on the controls it names ("name", "schedules[1].opens"). A name it does not
 * know goes to the summary as a general message, because the names are the API's, not words for the user.
 */
export function serverFieldErrors(fields: readonly string[], windows: readonly WindowValues[]): ServerErrors {
  const errors: FormErrors = { fields: {}, windows: windows.map(() => ({})) };
  const summary: SummaryItem[] = [];
  let general = false;

  for (const name of fields) {
    const nested = /^schedules\[(\d+)\](?:\.(\w+))?$/.exec(name);
    if ((TOP_ORDER as readonly string[]).includes(name)) {
      const field = name as TopField;
      errors.fields[field] = SERVER_FIELD;
      summary.push({ targetId: fieldId(field), message: `${TOP_LABEL[field]}: ${SERVER_FIELD}` });
    } else if (nested && windows[Number(nested[1])]) {
      const index = Number(nested[1]);
      const field = (nested[2] && nested[2] in WINDOW_LABEL ? nested[2] : 'row') as WindowField | 'row';
      errors.windows[index][field] = SERVER_FIELD;
      const target = field === 'row' ? 'dayOfWeek' : field;
      summary.push({
        targetId: windowFieldId(windows[index].key, target),
        message: `Horario ${index + 1}, ${WINDOW_LABEL[field]}: ${SERVER_FIELD}`,
      });
    } else {
      general = true;
    }
  }
  if (general || fields.length === 0) {
    summary.push({ targetId: fieldId('name'), message: 'El servidor no aceptó algunos datos. Revisa el formulario.' });
  }
  return { errors, summary };
}

/** How a failed save is told to the user, by what the API answered. Branches on the status and the code, never on a text. */
export type SaveFailure =
  | { kind: 'invalid-fields' }
  | { kind: 'invalid-point'; detail?: string }
  | { kind: 'stale' }
  | { kind: 'concurrent' }
  | { kind: 'closed' }
  | { kind: 'not-found' }
  | { kind: 'forbidden' }
  | { kind: 'session' }
  | { kind: 'if-match-required' }
  | { kind: 'other' };

export function classifySaveFailure(problem: Pick<ParsedProblem, 'status' | 'code' | 'detail'>): SaveFailure {
  const { status, code, detail } = problem;
  if (status === 400 && code === 'invalid-request') return { kind: 'invalid-fields' };
  if (status === 401) return { kind: 'session' };
  if (status === 403) return { kind: 'forbidden' };
  if (status === 404) return { kind: 'not-found' };
  if (status === 409 && code === 'concurrent-change') return { kind: 'concurrent' };
  if (status === 412) return { kind: 'stale' };
  if (status === 422 && code === 'point-closed') return { kind: 'closed' };
  // `reason` is English text for logs; the user reads the Spanish `detail` the API gives.
  if (status === 422) return { kind: 'invalid-point', detail };
  if (status === 428) return { kind: 'if-match-required' };
  return { kind: 'other' };
}

export const SAVE_FAILURE_TEXT = {
  'invalid-fields': 'El servidor no aceptó algunos datos. Revisa los campos marcados.',
  'invalid-point': 'El punto no cumple una regla de Yawar, así que no se guardó.',
  stale: 'Otra persona modificó este punto mientras lo editabas. No se guardó nada.',
  concurrent: 'El punto se estaba modificando al mismo tiempo. No se guardó nada: vuelve a pulsar Guardar.',
  closed: 'Este punto ya está cerrado y no se puede modificar.',
  'not-found': 'Este punto ya no existe.',
  forbidden: 'Tu cuenta no tiene permiso para guardar puntos de donación.',
  session: 'Tu sesión expiró. Vuelve a ingresar.',
  'if-match-required': 'No pudimos confirmar la versión del punto. Carga la versión actual e inténtalo de nuevo.',
  other: 'No pudimos guardar el punto. El servicio no está disponible en este momento; inténtalo de nuevo.',
} as const satisfies Record<SaveFailure['kind'], string>;

/** Spanish text for a failed read of the point to edit. */
export function loadPointErrorMessage(status: number): string {
  if (status === 404) return 'No encontramos este punto. Puede que ya no exista.';
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 403) return 'Tu cuenta no tiene permiso para gestionar puntos de donación.';
  if (status === 429) return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  return 'No pudimos cargar el punto. El servicio no está disponible en este momento.';
}
