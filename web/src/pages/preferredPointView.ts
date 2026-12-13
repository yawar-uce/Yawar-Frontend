import { preferredPointChoices, type PointCatalog } from '@yawar/shared/preferredPoint';

// The words and the rules of the preferred donation point (RF-09, HU-04, YAW-248). The profile holds only the id of the
// point, and the API lists open points only, so every state below says what is known and never invents a name.

export const PREFERRED_POINT_LABEL = 'Punto de donación preferido';
export const NO_PREFERENCE = 'Sin preferencia';
/** The saved point while the list is read, when the read failed, or when the list stopped early: its name is not known. */
export const SAVED_POINT = 'Punto guardado';
export const SAVED_POINT_GONE = 'Punto guardado (ya no disponible)';
/** A point the donor chose in this form: the name it had when it was chosen, or this when that is not known. */
export const CHOSEN_POINT = 'Punto elegido';

export const POINTS_LOADING_HINT = 'Cargando los puntos de donación…';
export const POINTS_EMPTY_HINT = 'Ahora no hay puntos de donación abiertos. Puedes elegir uno más adelante.';
export const POINTS_ERROR = 'No pudimos cargar los puntos de donación. Puedes guardar el resto de tu perfil: tu punto preferido no cambia.';
export const POINT_GONE_HINT = 'El punto que guardaste ya no está disponible. Elige otro o deja «Sin preferencia».';
export const CHOSEN_GONE_HINT = 'El punto que elegiste ya no está disponible. Elige otro o deja «Sin preferencia».';
export const POINT_INVALID = 'Ese punto no es válido o ya no está disponible. Elige otro o deja «Sin preferencia».';

/** What the query of the points says: `pending` while it is read, `error` when it failed, `success` with the catalog. */
export interface CatalogState {
  status: 'pending' | 'error' | 'success';
  catalog?: PointCatalog;
}

export interface SelectorOption {
  id: string;
  label: string;
}

export interface SelectorView {
  /** After «Sin preferencia»: the saved point first when it is not listed, then every open point. */
  options: SelectorOption[];
  /** A note under the control (loading, nothing to choose, the saved point is gone); never a live region. */
  hint?: string;
}

/** The value the select holds right now, and the label it had in the list when the donor chose it. */
export interface CurrentChoice {
  id: string;
  label?: string;
}

/**
 * The options and the note of the selector. `savedId` is the point of the profile as loaded ('' for none): when it is not among
 * the open points it stays as an option, so choosing another point can be undone and saving the rest of the profile keeps it.
 * `current` is what the form holds now: a later read of the points may no longer list a point the donor chose, and a select
 * whose value has no option shows its first one («Sin preferencia») while the form still saves the other, so the chosen point
 * stays as an option too, under the name it had when it was chosen.
 */
export function selectorView({ status, catalog }: CatalogState, savedId: string, current?: CurrentChoice): SelectorView {
  const read = status === 'success' && catalog !== undefined ? catalog : undefined;
  const choices = read ? preferredPointChoices(read, savedId === '' ? null : savedId) : undefined;
  const options = choices ? [...choices.options] : [];
  let hint: string | undefined;

  if (status === 'pending') hint = POINTS_LOADING_HINT;
  else if (read && read.points.length === 0 && choices?.saved !== 'unavailable') hint = POINTS_EMPTY_HINT;

  if (current !== undefined && current.id !== '' && current.id !== savedId && !options.some((option) => option.id === current.id)) {
    const gone = read?.complete === true;
    const name = current.label ?? CHOSEN_POINT;
    options.unshift({ id: current.id, label: gone ? `${name} (ya no disponible)` : name });
    if (gone) hint = CHOSEN_GONE_HINT;
  }

  if (savedId !== '' && choices?.saved !== 'listed') {
    const gone = choices?.saved === 'unavailable';
    options.unshift({ id: savedId, label: gone ? SAVED_POINT_GONE : SAVED_POINT });
    if (gone) hint = POINT_GONE_HINT;
  }
  return { options, hint };
}

/** What the read of the one saved point says (`GET /donation-points/{id}`). */
export interface SavedPointRead {
  status: 'pending' | 'error' | 'success';
  point?: { name: string; address: string };
  /** The HTTP status of a failed read: 404 says the point is not open any more. */
  failure?: number;
}

/** The line of the read view: the name of the preferred point, or what is known when it cannot be named. */
export interface PreferredPointText {
  text: string;
  /** The address that tells two points of the same name apart. */
  address?: string;
}

export function preferredPointText({ status, point, failure }: SavedPointRead, savedId: string | null): PreferredPointText {
  if (savedId === null) return { text: NO_PREFERENCE };
  if (status === 'pending') return { text: 'Cargando…' };
  if (status === 'success' && point !== undefined) return { text: point.name.trim(), address: point.address.trim() || undefined };
  // A closed point or a drive that ended is not found by the one read of the point: it has no name any more.
  if (failure === 404) return { text: SAVED_POINT_GONE };
  return { text: `${SAVED_POINT} (no pudimos cargar su nombre)` };
}
