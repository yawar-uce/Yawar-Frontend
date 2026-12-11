import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveFile, resolveShellFile, retryLocation, safeLocation, startServer } from './server.js';

let base;
let root;

beforeAll(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'yawar-desktop-'));
  root = path.join(base, 'web');
  await mkdir(path.join(root, 'assets'), { recursive: true });
  await writeFile(path.join(root, 'index.html'), '<title>Yawar</title>');
  await writeFile(path.join(root, 'assets', 'app.js'), 'export {};');
  await writeFile(path.join(base, 'secret.txt'), 'outside the web build');
});

afterAll(() => rm(base, { recursive: true, force: true }));

describe('resolveFile', () => {
  it('returns the requested file, ignoring the query', async () => {
    expect(await resolveFile(root, '/assets/app.js?v=1')).toBe(path.join(root, 'assets', 'app.js'));
  });

  it.each(['/', '/callback?code=abc', '/donor'])(
    'serves index.html for the route %s',
    async (url) => {
      expect(await resolveFile(root, url)).toBe(path.join(root, 'index.html'));
    },
  );

  it.each([
    '/assets/missing.js',
    '/../secret.txt',
    '/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/%00',
    '/%E0%A4%A',
  ])('refuses %s', async (url) => {
    expect(await resolveFile(root, url)).toBeNull();
  });
});

describe('startServer', () => {
  async function freePort() {
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    return port;
  }

  function get(port, url, { method = 'GET', host = `localhost:${port}` } = {}) {
    return new Promise((resolve, reject) => {
      const options = { host: '127.0.0.1', port, path: url, method, headers: { host } };
      request(options, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () =>
          resolve({ status: response.statusCode, headers: response.headers, body }),
        );
      })
        .on('error', reject)
        .end();
    });
  }

  it('serves the build to localhost only, with GET and HEAD', async () => {
    const port = await freePort();
    const server = await startServer(root, port);
    try {
      const page = await get(port, '/callback');
      expect(page).toMatchObject({ status: 200, body: '<title>Yawar</title>' });
      expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(page.headers['x-content-type-options']).toBe('nosniff');
      const script = await get(port, '/assets/app.js');
      expect(script.headers['content-type']).toContain('text/javascript');
      expect(await get(port, '/', { method: 'HEAD' })).toMatchObject({ status: 200, body: '' });
      expect((await get(port, '/', { method: 'POST' })).status).toBe(405);
      expect((await get(port, '/missing.png')).status).toBe(404);
      expect((await get(port, '/', { host: `evil.example:${port}` })).status).toBe(421);
    } finally {
      await server.close();
    }
  });

  it('fails when another program already uses the port', async () => {
    const port = await freePort();
    const other = createServer();
    await new Promise((resolve) => other.listen(port, '127.0.0.1', resolve));
    try {
      await expect(startServer(root, port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
    } finally {
      await new Promise((resolve) => other.close(resolve));
    }
  });

  it('fails when any address other than a missing ::1 cannot be bound', async () => {
    const port = await freePort();
    // 192.0.2.1 belongs to the documentation range, so no computer has it.
    await expect(startServer(root, port, ['127.0.0.1', '192.0.2.1'])).rejects.toMatchObject({
      code: 'EADDRNOTAVAIL',
    });
    // The first address was released again.
    const server = await startServer(root, port, ['127.0.0.1']);
    await server.close();
  });
});

describe('the shell pages', () => {
  let shellRoot;
  let retryTarget;
  let cleared = 0;
  let port;
  let server;

  function get(url, { method = 'GET', host = `localhost:${port}` } = {}) {
    return new Promise((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: url, method, headers: { host } }, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      })
        .on('error', reject)
        .end();
    });
  }

  beforeAll(async () => {
    shellRoot = path.join(base, 'shell');
    await mkdir(shellRoot, { recursive: true });
    await writeFile(path.join(shellRoot, 'offline.html'), '<h1>Sin conexión</h1>');
    await writeFile(path.join(shellRoot, 'shell.css'), 'body{}');
    await writeFile(path.join(shellRoot, 'offline.js'), 'export {};');
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
    ({ port } = probe.address());
    await new Promise((resolve) => probe.close(resolve));
    server = await startServer(root, port, ['127.0.0.1'], {
      root: shellRoot,
      retryTarget: () => retryTarget,
      clearRetryTarget: () => {
        cleared += 1;
      },
    });
  });

  afterAll(() => server.close());

  it('serves the offline screen and its files under /_shell/, not the web build', async () => {
    const page = await get('/_shell/offline.html?kind=service');
    expect(page).toMatchObject({ status: 200, body: '<h1>Sin conexión</h1>' });
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
    expect((await get('/_shell/shell.css')).headers['content-type']).toBe('text/css; charset=utf-8');
    expect((await get('/_shell/offline.js')).headers['content-type']).toContain('text/javascript');
    expect(await get('/_shell/offline.html', { method: 'HEAD' })).toMatchObject({ status: 200, body: '' });
  });

  it('sends a strict Content-Security-Policy with the shell pages: own scripts and styles only, no connections, no framing', async () => {
    const { headers } = await get('/_shell/offline.html');

    expect(headers['content-security-policy']).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    expect(headers['content-security-policy']).not.toContain('unsafe');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-content-type-options']).toBe('nosniff');
  });

  it('keeps the shell apart from the web build: no client route, no file outside, no traversal', async () => {
    expect((await get('/_shell/anything')).status).toBe(404); // no extension: not index.html of the app
    expect((await get('/_shell/missing.js')).status).toBe(404);
    expect((await get('/_shell/../secret.txt')).status).toBe(404);
    expect((await get('/_shell/%2e%2e/secret.txt')).status).toBe(404);
    expect((await get('/_shell/%2e%2e/web/index.html')).status).toBe(404);
    expect((await get('/_shell/')).status).toBe(404);
    expect((await get('/donor')).body).toBe('<title>Yawar</title>'); // the web build is unchanged
    expect((await get('/assets/app.js')).headers['content-security-policy']).toBeUndefined();
  });

  it('refuses other hosts and other methods on the shell too', async () => {
    expect((await get('/_shell/offline.html', { host: `evil.example:${port}` })).status).toBe(421);
    expect((await get('/_shell/offline.html', { method: 'POST' })).status).toBe(405);
    expect((await get('/_shell/retry', { method: 'POST' })).status).toBe(405);
  });

  it('answers /_shell/retry with a redirect to the page of the app that failed, never cached, and forgets it', async () => {
    retryTarget = `http://localhost:${port}/donor/appointments?tab=next`;
    cleared = 0;

    const answer = await get('/_shell/retry');

    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe(retryTarget);
    expect(answer.headers['cache-control']).toBe('no-store');
    expect(cleared).toBe(1);
  });

  it('restarts at the home page instead of replaying a page of another origin (the sign-in may carry a one-time code)', async () => {
    for (const target of [
      'http://localhost:8080/realms/yawar-dev/protocol/openid-connect/auth?client_id=yawar-desktop&session_code=abc',
      'https://accounts.google.com/o/oauth2/auth?x=1',
      `http://127.0.0.1:${port}/donor`, // the same server, but not the origin of the app
      `https://localhost:${port}/donor`,
    ]) {
      retryTarget = target;
      cleared = 0;
      const answer = await get('/_shell/retry');
      expect(answer.status, target).toBe(302);
      expect(answer.headers.location, target).toBe('/');
      expect(cleared, target).toBe(1);
    }
  });

  it('answers /_shell/retry with the home page when nothing failed or the address is not a web address', async () => {
    for (const target of [undefined, 'not a url', 'javascript:alert(1)', 'file:///etc/passwd']) {
      retryTarget = target;
      const answer = await get('/_shell/retry?x=1');
      expect(answer.status, String(target)).toBe(302);
      expect(answer.headers.location).toBe('/');
    }
  });

  it('is not there without shell options: /_shell/ is then just a path of the web build', async () => {
    const other = await freePortOnce();
    const bare = await startServer(root, other, ['127.0.0.1']);
    try {
      const answer = await new Promise((resolve, reject) =>
        request({ host: '127.0.0.1', port: other, path: '/_shell/retry', headers: { host: `localhost:${other}` } }, (response) => {
          response.resume();
          resolve(response.statusCode);
        }).on('error', reject).end(),
      );
      expect(answer).toBe(200); // index.html, as for any route
    } finally {
      await bare.close();
    }
  });
});

async function freePortOnce() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

describe('safeLocation and resolveShellFile', () => {
  it('only lets a web address into a Location header', () => {
    expect(safeLocation('https://example.org/a b')).toBe('https://example.org/a%20b');
    expect(safeLocation('http://localhost:8080/x\r\nSet-Cookie: a=b')).not.toMatch(/[\r\n]/);
    expect(safeLocation('ftp://example.org/')).toBe('/');
    expect(safeLocation('')).toBe('/');
  });

  it('replays only an address of the app origin, and the home page for anything else', () => {
    const origin = 'http://localhost:5180';

    expect(retryLocation('http://localhost:5180/callback?x=1', origin)).toBe('http://localhost:5180/callback?x=1');
    expect(retryLocation('http://localhost:8080/auth', origin)).toBe('/');
    expect(retryLocation('http://localhost.evil.example:5180/', origin)).toBe('/');
    expect(retryLocation('http://localhost:5180@evil.example/', origin)).toBe('/');
    expect(retryLocation(undefined, origin)).toBe('/');
  });

  it('resolves only files of the shell folder with an extension', async () => {
    const shellRoot = path.join(base, 'shell');

    expect(await resolveShellFile(shellRoot, '/_shell/shell.css?v=1')).toBe(path.join(shellRoot, 'shell.css'));
    expect(await resolveShellFile(shellRoot, '/_shell/nothing')).toBeNull();
    expect(await resolveShellFile(shellRoot, '/donor.css')).toBeNull();
  });
});
