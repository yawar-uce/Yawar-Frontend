// Serves mobile/dist/web like the WebView of the app does: files as they are, and index.html for the routes of the app.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', 'dist', 'web');
const types = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

createServer(async (request, response) => {
  const pathname = decodeURIComponent((request.url ?? '/').split(/[?#]/)[0]);
  let file = path.join(root, pathname);
  if (!file.startsWith(root)) file = path.join(root, 'index.html');
  const isFile = await stat(file).then((stats) => stats.isFile(), () => false);
  if (!isFile) file = path.extname(pathname) ? '' : path.join(root, 'index.html');
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
  response.end(await readFile(file));
}).listen(4174, 'localhost');
