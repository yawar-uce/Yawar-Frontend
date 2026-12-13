import type { ColdChainTransport } from '@yawar/shared/coldChainLive';
import { createContext, useContext } from 'react';

/**
 * The transport of the real-time cold-chain alerts, when the app has one. The repository has no WebSocket client yet (no
 * Socket.IO dependency), so the app provides none and the screen SAYS that automatic alerts are not active: it refetches on
 * focus and on «Actualizar». The day a client of `WS /ws` exists, providing it here is all the screen needs; tests provide a
 * memory transport.
 */
export const ColdChainLiveContext = createContext<ColdChainTransport | null>(null);

export const useColdChainTransport = () => useContext(ColdChainLiveContext);
