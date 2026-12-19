import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { edgeScenarios } from '../../web/e2e-mock/edgeScenarios';

// The Electron window, served by the app itself at the fixed port the backend allows.
let userData: string;
let app: ElectronApplication;
let window: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-mock-'));
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  app = await _electron.launch({ args: [...args, '.'] });
  window = await app.firstWindow();
});

test.afterEach(async () => {
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

edgeScenarios({ origin: 'http://localhost:5180', bakedPolicy: true, open: () => ({ page: window, target: app.context() }) });
