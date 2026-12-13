import { describe, expect, it, vi } from 'vitest';
import { COLD_CHAIN_EVENT_TYPES, createMemoryTransport, parseColdChainEvent, subscribeColdChain } from './coldChainLive';
import { FRIDGE_RED } from './testing/coldChainFixtures';

const EVENT = { type: 'TemperatureExcursionDetected', fridgeId: FRIDGE_RED.id, occurredAt: '2026-12-14T14:02:00Z' };

describe('parseColdChainEvent', () => {
  it('reads each assumed event type', () => {
    for (const type of COLD_CHAIN_EVENT_TYPES) {
      const message = { ...EVENT, type };

      expect(parseColdChainEvent(message)).toEqual(message);
    }
  });

  it.each([
    ['null', null],
    ['text', 'TemperatureExcursionDetected'],
    ['another topic', { ...EVENT, type: 'NotificationSent' }],
    ['no type', { fridgeId: EVENT.fridgeId, occurredAt: EVENT.occurredAt }],
    ['a fridge that is not a uuid', { ...EVENT, fridgeId: 'x' }],
    ['a time that is not one', { ...EVENT, occurredAt: 'ayer' }],
    ['a time that is a number', { ...EVENT, occurredAt: 1 }],
  ])('drops %s', (_name, message) => {
    expect(parseColdChainEvent(message)).toBeUndefined();
  });

  it('keeps only the members of the event', () => {
    expect(parseColdChainEvent({ ...EVENT, extra: 'x' })).toEqual(EVENT);
  });
});

describe('subscribeColdChain with a memory transport', () => {
  it('delivers events, drops everything else and stops when asked', () => {
    const { transport, emit, subscribers } = createMemoryTransport();
    const onEvent = vi.fn();

    const stop = subscribeColdChain(transport, onEvent);
    emit(EVENT);
    emit({ type: 'Other' });
    expect(onEvent).toHaveBeenCalledOnce();
    expect(onEvent).toHaveBeenCalledWith(EVENT);
    expect(subscribers()).toBe(1);

    stop();
    emit(EVENT);
    expect(onEvent).toHaveBeenCalledOnce();
    expect(subscribers()).toBe(0);
  });

  it('serves several subscribers', () => {
    const { transport, emit } = createMemoryTransport();
    const first = vi.fn();
    const second = vi.fn();
    subscribeColdChain(transport, first);
    subscribeColdChain(transport, second);

    emit(EVENT);

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });
});
