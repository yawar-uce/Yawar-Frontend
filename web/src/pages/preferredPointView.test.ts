import { pointLabel } from '@yawar/shared/preferredPoint';
import { POINT_FIXED, POINT_TEMPORARY } from '@yawar/shared/testing';
import { POINT_GONE_ID } from '@yawar/shared/testing/donors';
import { describe, expect, it } from 'vitest';
import {
  type CatalogState,
  CHOSEN_GONE_HINT,
  CHOSEN_POINT,
  NO_PREFERENCE,
  POINT_GONE_HINT,
  POINTS_EMPTY_HINT,
  POINTS_LOADING_HINT,
  preferredPointText,
  SAVED_POINT,
  SAVED_POINT_GONE,
  selectorView,
} from './preferredPointView';

const complete = { points: [POINT_FIXED, POINT_TEMPORARY], complete: true };
const ready = { status: 'success', catalog: complete } as const;

describe('selectorView', () => {
  it('lists the open points with their name and address, and nothing else without a saved point', () => {
    expect(selectorView(ready, '')).toEqual({
      options: [
        { id: POINT_FIXED.id, label: pointLabel(POINT_FIXED) },
        { id: POINT_TEMPORARY.id, label: pointLabel(POINT_TEMPORARY) },
      ],
      hint: undefined,
    });
  });

  it('keeps an open saved point where the API puts it, with its own name', () => {
    const view = selectorView(ready, POINT_TEMPORARY.id);

    expect(view.options.map((option) => option.id)).toEqual([POINT_FIXED.id, POINT_TEMPORARY.id]);
    expect(view.hint).toBeUndefined();
  });

  it('keeps a saved point that is gone as the first option, says so, and never gives it a name', () => {
    const view = selectorView(ready, POINT_GONE_ID);

    expect(view.options[0]).toEqual({ id: POINT_GONE_ID, label: SAVED_POINT_GONE });
    expect(view.options).toHaveLength(3);
    expect(view.hint).toBe(POINT_GONE_HINT);
  });

  it('keeps the saved point while the points are read, with a note that they are loading', () => {
    expect(selectorView({ status: 'pending' }, POINT_GONE_ID)).toEqual({
      options: [{ id: POINT_GONE_ID, label: SAVED_POINT }],
      hint: POINTS_LOADING_HINT,
    });
    expect(selectorView({ status: 'pending' }, '')).toEqual({ options: [], hint: POINTS_LOADING_HINT });
  });

  it('keeps the saved point when the read failed, without a hint (the screen shows the error and a retry)', () => {
    expect(selectorView({ status: 'error' }, POINT_GONE_ID)).toEqual({
      options: [{ id: POINT_GONE_ID, label: SAVED_POINT }],
      hint: undefined,
    });
  });

  it('says there is nothing to choose when no point is open', () => {
    expect(selectorView({ status: 'success', catalog: { points: [], complete: true } }, '')).toEqual({ options: [], hint: POINTS_EMPTY_HINT });
  });

  it('says the saved point is gone, not that nothing is open, when both hold', () => {
    const view = selectorView({ status: 'success', catalog: { points: [], complete: true } }, POINT_GONE_ID);

    expect(view.hint).toBe(POINT_GONE_HINT);
    expect(view.options).toEqual([{ id: POINT_GONE_ID, label: SAVED_POINT_GONE }]);
  });

  it('does not claim the saved point is gone when the reading stopped early', () => {
    const view = selectorView({ status: 'success', catalog: { ...complete, complete: false } }, POINT_GONE_ID);

    expect(view.options[0]).toEqual({ id: POINT_GONE_ID, label: SAVED_POINT });
    expect(view.hint).toBeUndefined();
  });
});

describe('selectorView with the value the form holds now', () => {
  const CHOSEN = POINT_TEMPORARY.id;
  const label = pointLabel(POINT_TEMPORARY);

  it('adds nothing when the chosen point is the saved one, or is still listed, or nothing is chosen', () => {
    expect(selectorView(ready, '', { id: '' }).options).toHaveLength(2);
    expect(selectorView(ready, POINT_FIXED.id, { id: POINT_FIXED.id }).options).toHaveLength(2);
    expect(selectorView(ready, '', { id: CHOSEN, label }).options.map((option) => option.id)).toEqual([POINT_FIXED.id, CHOSEN]);
  });

  it('keeps a chosen point that a later read no longer lists, under the name it had, and says it is gone', () => {
    const later: CatalogState = { status: 'success', catalog: { points: [POINT_FIXED], complete: true } };

    const view = selectorView(later, '', { id: CHOSEN, label });

    expect(view.options[0]).toEqual({ id: CHOSEN, label: `${label} (ya no disponible)` });
    expect(view.options.map((option) => option.id)).toEqual([CHOSEN, POINT_FIXED.id]);
    expect(view.hint).toBe(CHOSEN_GONE_HINT);
  });

  it('keeps it too while the points are read again or the read failed, without claiming it is gone', () => {
    for (const status of ['pending', 'error'] as const) {
      expect(selectorView({ status }, '', { id: CHOSEN, label }).options).toEqual([{ id: CHOSEN, label }]);
    }
    expect(selectorView({ status: 'error' }, '', { id: CHOSEN }).options).toEqual([{ id: CHOSEN, label: CHOSEN_POINT }]);
  });

  it('does not claim it is gone when the reading stopped early', () => {
    const view = selectorView({ status: 'success', catalog: { points: [POINT_FIXED], complete: false } }, '', { id: CHOSEN, label });

    expect(view.options[0]).toEqual({ id: CHOSEN, label });
    expect(view.hint).toBeUndefined();
  });

  it('keeps both the saved point that is gone and a chosen one that is gone, the saved one first', () => {
    const view = selectorView(ready, POINT_GONE_ID, { id: 'a9e5d3a0-0000-4000-8000-000000000001', label: 'Cruz Roja Sur' });

    expect(view.options.slice(0, 2).map((option) => option.label)).toEqual([SAVED_POINT_GONE, 'Cruz Roja Sur (ya no disponible)']);
    expect(view.hint).toBe(POINT_GONE_HINT);
  });
});

describe('preferredPointText', () => {
  const READ = { status: 'success', point: { name: ` ${POINT_FIXED.name} `, address: POINT_FIXED.address } } as const;

  it('is «Sin preferencia» without a saved point, whatever the read says', () => {
    for (const status of ['pending', 'error', 'success'] as const) expect(preferredPointText({ status }, null)).toEqual({ text: NO_PREFERENCE });
  });

  it('names the point and gives its address', () => {
    expect(preferredPointText(READ, POINT_FIXED.id)).toEqual({ text: POINT_FIXED.name, address: POINT_FIXED.address });
  });

  it('says «ya no disponible» when the point is not found (404), without a name', () => {
    expect(preferredPointText({ status: 'error', failure: 404 }, POINT_GONE_ID)).toEqual({ text: SAVED_POINT_GONE });
  });

  it('says it is loading, and that the name could not be loaded for any other failure', () => {
    expect(preferredPointText({ status: 'pending' }, POINT_FIXED.id)).toEqual({ text: 'Cargando…' });
    for (const failure of [0, 403, 500, 503, undefined]) {
      expect(preferredPointText({ status: 'error', failure }, POINT_FIXED.id).text).toBe(`${SAVED_POINT} (no pudimos cargar su nombre)`);
    }
  });
});
