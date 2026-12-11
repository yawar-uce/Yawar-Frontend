import { pointLabel } from '@yawar/shared/preferredPoint';
import { POINT_FIXED, POINT_TEMPORARY } from '@yawar/shared/testing';
import { POINT_GONE_ID } from '@yawar/shared/testing/donors';
import { describe, expect, it } from 'vitest';
import {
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

describe('preferredPointText', () => {
  it('is «Sin preferencia» without a saved point, whatever the read says', () => {
    for (const status of ['pending', 'error', 'success'] as const) expect(preferredPointText({ status }, null)).toEqual({ text: NO_PREFERENCE });
  });

  it('names the point and gives its address', () => {
    expect(preferredPointText(ready, POINT_FIXED.id)).toEqual({ text: POINT_FIXED.name, address: POINT_FIXED.address });
  });

  it('says «ya no disponible» for a point that is not listed, without a name', () => {
    expect(preferredPointText(ready, POINT_GONE_ID)).toEqual({ text: SAVED_POINT_GONE });
  });

  it('says it is loading, and that the name could not be loaded when the read failed', () => {
    expect(preferredPointText({ status: 'pending' }, POINT_FIXED.id)).toEqual({ text: 'Cargando…' });
    expect(preferredPointText({ status: 'error' }, POINT_FIXED.id).text).toBe(`${SAVED_POINT} (no pudimos cargar su nombre)`);
  });

  it('does not say a point is gone when the reading stopped early', () => {
    expect(preferredPointText({ status: 'success', catalog: { ...complete, complete: false } }, POINT_GONE_ID).text).toBe(`${SAVED_POINT} (no pudimos confirmar su nombre)`);
  });
});
