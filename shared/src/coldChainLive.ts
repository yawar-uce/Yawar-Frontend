/**
 * The seam for the real-time cold-chain alerts (YAW-249, HU-14, HU-16): ms-notifications pushes them on `WS /ws`, and the
 * screens must not poll. This repository has no WebSocket client yet (Socket.IO is not a dependency and was not added for this
 * task), so the screens depend on `ColdChainTransport` and nothing else: a Socket.IO adapter can be written against it later
 * without touching a screen. Until then the app passes no transport, the screen SAYS that automatic alerts are not active, and
 * it has a manual «Actualizar». Tests and the simulated API use `createMemoryTransport`.
 *
 * The message is ASSUMED to be `{ type, fridgeId, occurredAt }`: neither the OpenAPI of ms-cold-chain nor the documents give the
 * payload of the alert (contracts/README.md, question 4 of ms-cold-chain). It is a guess, not part of the contract.
 */

export const COLD_CHAIN_EVENT_TYPES = ['TemperatureExcursionDetected', 'ExcursionClosed', 'SensorSilent'] as const;
export type ColdChainEventType = (typeof COLD_CHAIN_EVENT_TYPES)[number];

export interface ColdChainEvent {
  type: ColdChainEventType;
  fridgeId: string;
  /** UTC instant. */
  occurredAt: string;
}

/** What a real connection (Socket.IO on `WS /ws`) has to offer: deliver every raw message until it is stopped. */
export interface ColdChainTransport {
  /** Starts delivering raw messages to `onMessage`; the returned function stops it. */
  subscribe(onMessage: (message: unknown) => void): () => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A raw message as an event, or undefined when it is not one (another topic of the socket, a message from the future). */
export function parseColdChainEvent(message: unknown): ColdChainEvent | undefined {
  if (typeof message !== 'object' || message === null) return undefined;
  const { type, fridgeId, occurredAt } = message as Record<string, unknown>;
  if (typeof type !== 'string' || !(COLD_CHAIN_EVENT_TYPES as readonly string[]).includes(type)) return undefined;
  if (typeof fridgeId !== 'string' || !UUID.test(fridgeId)) return undefined;
  if (typeof occurredAt !== 'string' || Number.isNaN(Date.parse(occurredAt))) return undefined;
  return { type: type as ColdChainEventType, fridgeId, occurredAt };
}

/** Listens to the cold-chain events of a transport; messages that are not events are dropped. Returns the stop function. */
export function subscribeColdChain(transport: ColdChainTransport, onEvent: (event: ColdChainEvent) => void): () => void {
  return transport.subscribe((message) => {
    const event = parseColdChainEvent(message);
    if (event) onEvent(event);
  });
}

/** A transport in memory, for tests and the simulated API: `emit` delivers a message to every subscriber. */
export function createMemoryTransport() {
  const listeners = new Set<(message: unknown) => void>();
  const transport: ColdChainTransport = {
    subscribe(onMessage) {
      listeners.add(onMessage);
      return () => {
        listeners.delete(onMessage);
      };
    },
  };
  return {
    transport,
    emit(message: unknown) {
      for (const listener of [...listeners]) listener(message);
    },
    /** How many subscriptions are open: a screen that unmounts must leave none. */
    subscribers: () => listeners.size,
  };
}
