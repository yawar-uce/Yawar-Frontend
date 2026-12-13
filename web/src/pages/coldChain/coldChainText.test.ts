import { ApiError } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import { coldChainErrorMessage } from './coldChainText';

describe('coldChainErrorMessage', () => {
  it('says that the limit of requests was met, with the wait the gateway asks for', () => {
    expect(coldChainErrorMessage(new ApiError(429, undefined, 12))).toBe('Hiciste demasiadas solicitudes en poco tiempo. Espera 12 s y vuelve a intentarlo.');
  });

  it('says to wait a minute when the answer names no wait', () => {
    expect(coldChainErrorMessage(new ApiError(429))).toBe('Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.');
    expect(coldChainErrorMessage(new ApiError(429, undefined, 0))).toBe('Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.');
  });

  it('keeps the texts of the other failures apart from the limit', () => {
    expect(coldChainErrorMessage(new ApiError(404))).toBe('No encontramos esa unidad.');
    expect(coldChainErrorMessage(new ApiError(503))).toContain('no está disponible');
    expect(coldChainErrorMessage(new Error('offline'))).toContain('no está disponible');
  });
});
