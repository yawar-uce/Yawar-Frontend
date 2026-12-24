/** The page of the address, which counts from 1 as people do; the API counts from 0. */
export function pageOf(params: URLSearchParams): number {
  const page = params.get('pagina') ?? '';
  return /^[1-9]\d{0,3}$/.test(page) ? Number(page) - 1 : 0;
}

/** The same address on another page (from 0); the first one is not written. */
export function withPage(params: URLSearchParams, page: number): URLSearchParams {
  const next = new URLSearchParams(params);
  if (page > 0) next.set('pagina', String(page + 1));
  else next.delete('pagina');
  return next;
}
