/**
 * Test harness of the campaign screens: the public catalog of donation points of ms-appointments, which stands behind the
 * simulated ms-campaigns (its `next`) and gives the points their names. Imported by *.test.tsx files only, which bring the
 * points of the fixtures: this file is not a test, so it imports none.
 */
export function pointCatalog(points: readonly unknown[], down = false) {
  /** The reads of the catalog, as «/path?query». */
  const reads: string[] = [];
  const next = async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(String(input));
    if (url.pathname !== '/api/v1/donation-points') return new Response(null, { status: 404 });
    reads.push(url.pathname + url.search);
    if (down) return new Response(JSON.stringify({ type: 'about:blank', status: 503 }), { status: 503, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '0' } });
    return Response.json({ page: 0, size: 50, hasNext: false, items: points });
  };
  return { reads, next };
}
