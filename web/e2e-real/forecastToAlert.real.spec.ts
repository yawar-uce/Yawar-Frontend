import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { clickhouse, invitationsOf, pdfPages } from './analyticsStack';
import { API, MAILPIT, dialog, h1, shot, signIn, staff, tokenOf, value } from './support';

// «Forecast: from the data to the alert» against the real local stack: the administrator trains the FICTITIOUS demand, reads the
// forecast, recruitment gets a draft from a predicted shortage, and the dashboard, the inventory and the reports say the same.
// It trains the dataset DEMO only. It needs the fictitious demand written (make analytics-demo), ms-campaigns, and ms-analytics
// with ANALYTICS_DEMO_PUBLISH_SHORTAGES=true. A shortage is published once per week and ms-campaigns waits 7 days after a
// campaign ends, so a run leaves the draft it looked at: the next run looks at it again.
// Asked for with E2E_REAL_STORIES=1, --project=forecastToAlert.

const began = new Date();
const BLOOD: Record<string, string> = { O_NEG: 'O-', O_POS: 'O+', A_NEG: 'A-', A_POS: 'A+', B_NEG: 'B-', B_POS: 'B+', AB_NEG: 'AB-', AB_POS: 'AB+' };
const COMPONENT: Record<string, string> = { WHOLE_BLOOD: 'Sangre total', RBC: 'Glóbulos rojos', PLASMA: 'Plasma', PLATELETS: 'Plaquetas' };
const METHOD: Record<string, string> = {
  MOVING_AVERAGE: 'Promedio móvil',
  HOLT: 'Holt (nivel y tendencia)',
  HOLT_WINTERS: 'Holt-Winters (nivel, tendencia y época del año)',
};
const CLAIMS_BETTER = /mejor|menor error|más preciso|supera|gana/i;
const seriesName = ({ bloodType, component }: { bloodType: string; component: string }) => `${BLOOD[bloodType]} · ${COMPONENT[component]}`;

const notes: string[] = [];
function note(line: string) {
  notes.push(line);
  const folder = process.env.E2E_REAL_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/b00-notes.txt`, `${notes.join('\n')}\n`);
}

/** The screen of one staff account, with its own session, and the token the app sends for it. */
async function as(browser: Browser, username: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, staff(username), path);
  const authorization = await tokenOf(page, () => page.reload());
  const get = async <Body>(url: string): Promise<Body> => {
    const answer = await page.request.get(`${API}${url}`, { headers: { authorization } });
    expect(answer.status(), `GET ${url}`).toBe(200);
    return (await answer.json()) as Body;
  };
  return { page, get };
}

/** Every item of a paged list: a stack that has run for long holds more than one page of anything. */
async function everyPage<Item>(get: <Body>(url: string) => Promise<Body>, path: string): Promise<Item[]> {
  const items: Item[] = [];
  for (let index = 0, pages = 1; index < pages; index += 1) {
    const answer = await get<{ items: Item[]; totalPages: number }>(`${path}&size=50&page=${index}`);
    pages = answer.totalPages;
    items.push(...answer.items);
  }
  return items;
}

/** A number as the screens write it (es-EC, one decimal at most), formatted by the same browser. */
const written = (page: Page, numbers: number[]) =>
  page.evaluate((values) => {
    const format = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 1, useGrouping: 'always' });
    return values.map((each) => format.format(each));
  }, numbers);

interface Version {
  version: number;
  status: string;
  wape: number | null;
  runId: string;
}
interface Forecast {
  bloodType: string;
  component: string;
  status: string;
  method: string | null;
  weeks: Array<{ weekStart: string; demand: number; low: number; high: number }>;
  wape: number | null;
  mape: number | null;
  baseline: { wape: number | null; mape: number | null } | null;
}
interface ForecastList {
  modelVersion: number | null;
  items: Forecast[];
}
interface Run {
  status: string;
  outcome: string | null;
  modelVersion: number | null;
}
interface Campaign {
  id: string;
  bloodType: string;
  status: string;
  origin: string;
  demo: boolean;
  createdAt: string;
  launchedAt?: string | null;
  forecastWeek?: string | null;
  audience: { status: string; total?: number | null };
}
interface Unit {
  id: string;
  bloodType: string | null;
  component: string;
  status: string;
  expired: boolean;
}
interface Dashboard {
  period: { from: string; to: string };
  dataSince: string | null;
  stock: { items: Array<{ bloodType: string; component: string; available: number; reserved: number }>; unknownUnits: number };
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 30_000 });

test('Forecast: from the data to the alert', async ({ browser }) => {
  test.setTimeout(12 * 60_000);
  note(`run started ${began.toISOString()}`);
  const admin = await as(browser, 'yw.admin01', '/staff/analytics/forecast?datos=ficticios');

  await test.step('1) the administrator trains the fictitious data from the screen, which follows the run to its end', async () => {
    const { page, get } = admin;
    const versions = () => everyPage<Version>(get, '/api/v1/analytics/models?dataset=DEMO');
    await expect(h1(page, 'Pronóstico de demanda')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Datos ficticios' })).toBeChecked();
    const panel = page.getByRole('region', { name: 'Entrenamiento' });
    await expect(panel.getByRole('button', { name: 'Entrenar el modelo' })).toBeEnabled();
    const before = await versions();

    // Everything the panel says, as it says it: a state that lasts less than a poll is not missed by looking too late.
    await panel.evaluate((element) => {
      const seen: string[] = [];
      (window as unknown as { seen: string[] }).seen = seen;
      new MutationObserver(() => {
        const text = element.textContent ?? '';
        if (seen.at(-1) !== text) seen.push(text);
      }).observe(element, { subtree: true, childList: true, characterData: true });
    });

    await panel.getByRole('button', { name: 'Entrenar el modelo' }).click();
    const accepted = page.waitForResponse((response) => response.url().endsWith('/api/v1/analytics/models/train') && response.request().method() === 'POST');
    await dialog(page, 'Entrenar el modelo').getByRole('button', { name: 'Entrenar', exact: true }).click();
    const answer = await accepted;
    expect(answer.status()).toBe(202);
    const { id } = (await answer.json()) as { id: string };
    await expect(panel).toContainText(/La versión \d+ |No se creó ninguna versión\.|El entrenamiento falló\.|El entrenamiento terminó\./, { timeout: 180_000 });

    const run = await get<Run>(`/api/v1/analytics/models/runs/${id}`);
    const after = await versions();
    expect(run.status).toBe('SUCCEEDED');
    expect(after.length, 'the run added one version').toBe(before.length + 1);
    const made = after.find((each) => each.version === run.modelVersion)!;
    expect(made.runId).toBe(id);
    const inForce = before.find((each) => each.status === 'CURRENT');

    let title: string;
    let detail: string;
    if (made.status === 'CURRENT' && before.length === 0) {
      expect(run.outcome).toBe('PROMOTED');
      title = 'La versión 1 quedó como la vigente.';
      detail = 'Es la primera de estos datos: no había otra con la que compararla.';
    } else if (made.status === 'CURRENT') {
      expect(run.outcome).toBe('PROMOTED');
      expect(after.find((each) => each.version === inForce!.version)!.status).toBe('REPLACED');
      title = `La versión ${made.version} reemplazó a la anterior.`;
      detail = 'Su error (WAPE) fue menor sobre las mismas semanas, o pronostica una serie que la anterior no podía.';
    } else {
      expect(run.outcome).toBe('KEPT_CURRENT');
      expect(made.status).toBe('REJECTED');
      expect(after.find((each) => each.status === 'CURRENT')!.version, 'the version in force did not change').toBe(inForce!.version);
      title = `La versión ${made.version} no reemplazó a la vigente.`;
      detail = 'Su error (WAPE) no fue menor sobre las mismas semanas. Quedó guardada como rechazada.';
    }
    await expect(panel.getByText(title, { exact: true })).toBeVisible();
    await expect(panel.getByText(detail, { exact: true })).toBeVisible();
    if (before.length === 0) await expect(panel).not.toContainText(/reemplazó a la anterior|fue menor/);

    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(seen.some((text) => text.includes('En cola')), 'the screen said the run was queued').toBe(true);
    const current = after.find((each) => each.status === 'CURRENT')!;
    await expect(page.getByRole('status').getByText(new RegExp(`^Versión vigente: ${current.version}, entrenada el `))).toBeVisible();
    note(`step 1: versions before ${before.length}, after ${after.length}; run outcome ${run.outcome}; screen: «${title} ${detail}»`);
    note(`step 1: «En cola» seen: yes; «Entrenando…» seen: ${seen.some((text) => text.includes('Entrenando…')) ? 'yes' : 'no (ran between two reads)'}`);
    await shot(page, 'b01-training-outcome');
  });

  await test.step('2) the forecast shows interval, version and errors under the notice, and never claims a method is better when it is not', async () => {
    const { page, get } = admin;
    const list = await get<ForecastList>('/api/v1/analytics/forecasts?dataset=DEMO');
    await page.reload();
    await expect(page.getByText('Estas cifras son de demostración: no describen la red real.')).toBeVisible();
    await expect(page.getByRole('status').getByText(new RegExp(`^Versión vigente: ${list.modelVersion}, entrenada el `))).toBeVisible();
    expect(list.items).toHaveLength(32);
    const select = page.getByLabel('Tipo y componente');
    await expect(select.locator('option')).toHaveCount(list.items.length);

    const worse: string[] = [];
    let withBaseline = 0;
    let shotWorse = false;
    for (const item of list.items) {
      const name = seriesName(item);
      await select.selectOption(`${item.bloodType}.${item.component}`);
      const card = page.getByRole('region', { name, exact: true });
      await expect(card).toBeVisible();
      expect(item.status, name).toBe('OK');
      await expect(card.getByText(`Método: ${METHOD[item.method!]}`, { exact: true })).toBeVisible();

      const table = card.getByRole('table', { name: 'Error del pronóstico' });
      await expect(table.getByRole('columnheader', { name: METHOD[item.method!], exact: true })).toBeVisible();
      expect(item.baseline === null, `${name}: a comparison unless the method is the moving average`).toBe(item.method === 'MOVING_AVERAGE');
      for (const [measure, mine, base] of [
        ['MAPE', item.mape, item.baseline?.mape],
        ['WAPE', item.wape, item.baseline?.wape],
      ] as const) {
        const figures = [mine, ...(item.baseline ? [base] : [])];
        const texts: string[] = [];
        for (const figure of figures) texts.push(figure === null || figure === undefined ? 'Sin datos' : `${(await written(page, [figure * 100]))[0]} %`);
        await expect(table.getByRole('row', { name: new RegExp(`^${measure}`) }).getByRole('cell'), `${name} ${measure}`).toHaveText(texts);
      }

      // The interval of every forecast week, in the table of values of the chart.
      const rows = card.locator('.chart__values tbody tr').filter({ hasText: 'Pronóstico' });
      await expect(rows).toHaveCount(item.weeks.length);
      for (const [index, week] of item.weeks.entries()) {
        const [low, high] = await written(page, [week.low, week.high]);
        await expect(rows.nth(index).locator('td').last()).toHaveText(`Entre ${low} y ${high}`);
      }

      if (item.baseline) withBaseline += 1;
      const loses = (mine: number | null, base: number | null | undefined) => mine !== null && base !== null && base !== undefined && mine > base;
      const worseWape = loses(item.wape, item.baseline?.wape);
      const worseMape = loses(item.mape, item.baseline?.mape);
      if (worseWape || worseMape) {
        worse.push(`${name} [${item.method}] WAPE ${item.wape} vs ${item.baseline!.wape}; MAPE ${item.mape} vs ${item.baseline!.mape}`);
        expect(await card.textContent(), `${name} is worse than the moving average`).not.toMatch(CLAIMS_BETTER);
        if (!shotWorse) {
          await shot(page, 'b02b-forecast-worse-than-moving-average');
          shotWorse = true;
        }
      }
    }
    const methods = list.items.reduce<Record<string, number>>((all, { method }) => ({ ...all, [method!]: (all[method!] ?? 0) + 1 }), {});
    note(`step 2: ${list.items.length} series; methods ${JSON.stringify(methods)}; ${withBaseline} with a moving-average column; ${worse.length} worse than the moving average`);
    for (const line of worse) note(`step 2: worse: ${line}`);
    await select.selectOption(`${list.items[0].bloodType}.${list.items[0].component}`);
    await shot(page, 'b02a-forecast-demo');
  });

  await test.step('3) a predicted shortage leaves a draft for recruitment, marked as fictitious, and it is not launched alone', async () => {
    const published = () =>
      clickhouse<{ aggregate_id: string; payload: string }>(
        "SELECT aggregate_id, payload FROM publications FINAL WHERE event_type = 'analytics.shortage.predicted' AND startsWith(aggregate_id, 'DEMO:') AND published_at IS NOT NULL",
      );
    await expect.poll(() => published().length, { message: 'shortages of the fictitious demand were published', timeout: 60_000, intervals: [2_000] }).toBeGreaterThan(0);
    for (const { payload } of published()) expect(JSON.parse(payload)).toMatchObject({ demo: true, dataset: 'DEMO' });

    const recruit = await as(browser, 'yw.recruit01', '/staff/campaigns');
    const { page, get } = recruit;
    // By status: the stack holds more campaigns than one page, and the drafts of the forecast are not the newest.
    const withStatus = (status: string) => everyPage<Campaign>(get, `/api/v1/campaigns?status=${status}`);
    const open = async () => [...(await withStatus('DRAFT')), ...(await withStatus('READY'))].filter((each) => each.demo && each.origin === 'SHORTAGE_FORECAST');
    await expect
      .poll(async () => (await open()).filter((each) => each.audience.status === 'COUNTED').length, {
        message: 'a counted draft born from a fictitious shortage',
        timeout: 90_000,
        intervals: [3_000],
      })
      .toBeGreaterThan(0);
    const drafts = (await open()).filter((each) => each.audience.status === 'COUNTED');
    // One an automatic launch could take (1 to 200 donors), when there is one.
    const draft = drafts.find((each) => (each.audience.total ?? 0) > 0) ?? drafts[0];
    note(`step 3: ${published().length} DEMO shortages published; ${drafts.length} open demo drafts; ${drafts.filter((each) => new Date(each.createdAt) >= began).length} born in this run`);
    note(`step 3: draft looked at: ${draft.bloodType}, status ${draft.status}, audience ${draft.audience.total}, forecast week ${draft.forecastWeek}, created ${draft.createdAt}`);

    await page.goto(`/staff/campaigns?tipo=${draft.bloodType}&estado=${draft.status}`);
    // Stock alerts may have left campaigns of the same type: the draft of the forecast is the one that says where it came from.
    const row = page.getByRole('row').filter({ hasText: /Borrador|Lista para lanzar/ }).filter({ hasText: 'Escasez prevista para la semana del' });
    // The list has pages, the newest first, and this draft is as old as the first shortage of its week.
    const showing = page.getByText(/^Mostrando/).first();
    await expect(showing).toBeVisible();
    for (const next = page.getByRole('button', { name: 'Siguiente' }); (await row.count()) === 0 && (await next.isEnabled().catch(() => false)); ) {
      const before = await showing.innerText();
      await next.click();
      await expect(showing).not.toHaveText(before);
    }
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Datos ficticios');
    await shot(page, 'b03a-draft-in-list');

    // The launch of its own, when it is on, happens as soon as the number of donors arrives; it has arrived. Wait well past it.
    await page.waitForTimeout(45_000);
    const later = await get<Campaign>(`/api/v1/campaigns/${draft.id}`);
    expect(['DRAFT', 'READY']).toContain(later.status);
    expect(later.launchedAt ?? null).toBeNull();
    expect((await withStatus('ACTIVE')).filter((each) => each.demo)).toEqual([]);
    expect(invitationsOf(draft.id), 'no invitation exists for this campaign').toBe(0);
    const subjects = new Set((await get<{ items: Array<{ subject: string }> }>('/api/v1/campaigns/templates')).items.map((each) => each.subject));
    expect(subjects.size).toBeGreaterThan(0);
    const mails = (await (await page.request.get(`${MAILPIT}/api/v1/messages?limit=200`)).json()) as { messages: Array<{ Subject: string; Created: string }> };
    expect(
      mails.messages.filter((mail) => new Date(mail.Created) >= began && subjects.has(mail.Subject)).map((mail) => mail.Subject),
      'Mailpit got no invitation',
    ).toEqual([]);

    await page.goto(`/staff/campaigns/${draft.id}`);
    await expect(page.getByText('Esta campaña nació de datos ficticios del pronóstico. Si la lanzas, las invitaciones son reales.')).toBeVisible();
    await expect(value(page, 'Origen')).toHaveText(/^Escasez prevista para la semana del /);
    await expect(page.locator('.inv-unit-head .inv-badge').first()).toHaveText(/^(Borrador|Lista para lanzar)$/);
    await expect(value(page, 'Lanzada')).toHaveCount(0);
    await shot(page, 'b03b-draft-detail-not-launched');

    // The draft stays: a shortage is published once per week and a cancelled type waits 7 days, so the next run reads it again.
    note(`step 3: the draft is left as it is; ${(await open()).length} open demo drafts`);
    await page.context().close();
  });

  await test.step('4) the stock of the dashboard is the stock of the inventory, and what is not known is never zero', async () => {
    const logistics = await as(browser, 'yw.logistics01', '/staff/inventory');
    const { page, get } = logistics;
    const units: Unit[] = [];
    for (let index = 0, pages = 1; index < pages; index += 1) {
      const answer = await get<{ items: Unit[]; totalPages: number }>(`/api/v1/units?size=50&page=${index}`);
      pages = answer.totalPages;
      units.push(...answer.items);
    }
    const summary = await get<{ available: number; reserved: number }>('/api/v1/stock/summary');
    const tile = (name: string) => page.locator('.inv-tile').filter({ has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd');
    await expect(tile('Disponibles')).toHaveText(`${summary.available}`);
    await expect(tile('Reservadas')).toHaveText(`${summary.reserved}`);
    await shot(page, 'b04a-inventory');

    const dashboard = await get<Dashboard>('/api/v1/analytics/dashboard');
    const heard = new Set(clickhouse<{ id: string }>("SELECT DISTINCT aggregate_id AS id FROM events WHERE startsWith(event_type, 'inventory.unit.')").map(({ id }) => id));
    const stocked = units.filter((unit) => (unit.status === 'AVAILABLE' && !unit.expired) || unit.status === 'RESERVED');
    const older = stocked.filter((unit) => !heard.has(unit.id));
    const count = (list: Array<{ status: string }>, status: string) => list.filter((each) => each.status === status).length;
    const shown = dashboard.stock.items.reduce((sum, each) => ({ available: sum.available + each.available, reserved: sum.reserved + each.reserved }), { available: 0, reserved: 0 });
    note(
      `step 4: inventory has ${units.length} units, ${units.filter((unit) => !heard.has(unit.id)).length} of them older than analytics; available ${summary.available}, reserved ${summary.reserved}; ` +
        `of the units in stock ${older.length} are unknown to analytics; analytics says available ${shown.available}, reserved ${shown.reserved}, unknownUnits ${dashboard.stock.unknownUnits}; dataSince ${dashboard.dataSince}`,
    );

    for (const unit of older) note(`step 4: unknown to analytics: unit ${unit.id}, ${unit.bloodType} ${unit.component}, ${unit.status}`);

    await page.goto('/staff/analytics');
    await expect(h1(page, 'Tablero de indicadores')).toBeVisible();
    const stock = page.getByRole('region', { name: 'Existencias por tipo y componente' });
    await expect(stock).toBeVisible();
    note(`step 4: the screen says: ${(await stock.innerText()).replace(/\s+/g, ' ')}`);
    await stock.scrollIntoViewIfNeeded();
    await shot(page, 'b04b-dashboard-stock');

    // What the screen writes is what the service of analytics answered.
    for (const each of dashboard.stock.items) {
      await expect(stock.getByRole('row', { name: new RegExp(`^${seriesName(each).replace('+', '\\+')}`) }).getByRole('cell')).toHaveText([`${each.available}`, `${each.reserved}`]);
    }
    // ms-analytics only hears events (no REST between services): a unit that has not moved since it began to listen is in no
    // row. Every unit it heard of is counted as the inventory counts it, and the screen says that the older ones are not known.
    const known = stocked.filter((unit) => heard.has(unit.id));
    expect(shown.available + shown.reserved + dashboard.stock.unknownUnits, 'every unit in stock that analytics heard of is counted or told as incomplete').toBe(known.length);
    if (dashboard.stock.unknownUnits === 0) {
      expect(shown, 'the units analytics heard of are counted as the inventory counts them').toEqual({ available: count(known, 'AVAILABLE'), reserved: count(known, 'RESERVED') });
    } else {
      await expect(stock).toContainText('con datos incompletos');
    }
    expect(shown.available + shown.reserved + dashboard.stock.unknownUnits + older.length, 'the difference with the inventory is the units older than analytics').toBe(summary.available + summary.reserved);
    await expect(stock.getByText(/^Solo se cuentan las unidades con movimientos desde el \d.* De las anteriores no hay datos, lo que no quiere decir que no existan\.$/)).toBeVisible();
    note(older.length === 0 ? 'step 4: case of this stack: no unit in stock is older than analytics' : `step 4: case of this stack: ${older.length} unit(s) in stock older than analytics, in no row; the screen says they are not known`);
    await page.context().close();
  });

  await test.step('5) CSV, PDF and screen give the same figures for the same period and dataset', async () => {
    const auditor = await as(browser, 'yw.auditor01', '/staff/analytics/reports');
    const { page } = auditor;
    const ecuador = (daysAgo: number) => new Date(Date.now() - 5 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
    const [from, to] = [ecuador(29), ecuador(0)];

    const download = async (format: string, dataset: string) => {
      await page.getByLabel('Desde').fill(from);
      await page.getByLabel('Hasta').fill(to);
      await page.getByRole('radio', { name: dataset }).check();
      await page.getByRole('radio', { name: format }).check();
      const waiting = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Descargar el reporte' }).click();
      const file = await waiting;
      await expect(page.getByText(`Reporte descargado: ${file.suggestedFilename()}`)).toBeVisible();
      return readFileSync(await file.path());
    };

    /** The figures of the CSV; its values hold no comma and no quote. */
    const rowsOf = (csv: Buffer) => {
      const [header, ...lines] = csv.toString('utf8').split('\r\n').filter(Boolean);
      expect(header).toBe('section,indicator,bloodType,component,weekStart,value');
      return lines.map((line) => {
        const [section, indicator, bloodType, component, weekStart, figure] = line.split(',');
        return { key: `${section}.${indicator}`, bloodType, component, weekStart, figure };
      });
    };

    let real: ReturnType<typeof rowsOf> = [];
    for (const [dataset, mark] of [
      ['Datos reales', false],
      ['Datos ficticios', true],
    ] as const) {
      const rows = rowsOf(await download('CSV (hoja de cálculo)', dataset));
      const pages = pdfPages(await download('PDF (para imprimir)', dataset));
      await shot(page, `b05a-report-${mark ? 'demo' : 'real'}`);
      expect(pages.length, 'the PDF has pages with text').toBeGreaterThan(0);
      for (const lines of pages) {
        expect(lines).toContain(`Período: del ${from} al ${to}`);
        expect(lines.includes('DATOS FICTICIOS'), 'the mark of the fictitious data, on every page').toBe(mark);
      }
      const figures = pages.flat().filter((line) => /^(Existencias|Donaciones|Caducidad|Demanda|Alertas|Campañas) · /.test(line));
      const inPdf = figures.map((line) => line.slice(line.lastIndexOf(': ') + 2));
      const inCsv = rows.map(({ figure }) => (figure === '' ? 'sin datos' : figure === 'true' ? 'sí' : figure === 'false' ? 'no' : figure));
      expect(inPdf, `${dataset}: every figure of the PDF, in order, is the one of the CSV`).toEqual(inCsv);
      for (const [index, row] of rows.entries()) {
        if (row.weekStart) expect(figures[index]).toContain(`del ${row.weekStart}: `);
        if (row.bloodType) expect(figures[index]).toContain(`${row.bloodType} ${row.component}: `);
      }
      note(`step 5: ${dataset} ${from}..${to}: ${rows.length} CSV rows equal ${inPdf.length} PDF figures on ${pages.length} page(s)`);

      if (!mark) real = rows;
    }

    // The dashboard screen has no choice of dataset: it shows the real data only.
    {
      const rows = real;
      const screen = page;
      await screen.getByRole('link', { name: 'Volver al tablero' }).click();
      // The dashboard is a chunk of its own: the dates of the reports screen stay until it arrives.
      await expect(h1(screen, 'Tablero de indicadores')).toBeVisible();
      await screen.getByLabel('Desde').fill(from);
      await screen.getByLabel('Hasta').fill(to);
      await screen.getByRole('button', { name: 'Aplicar' }).click();
      await expect(screen).toHaveURL(new RegExp(`desde=${from}&hasta=${to}`));
      await expect(screen.getByRole('region', { name: 'Donaciones', exact: true })).toBeVisible();

      const of = (key: string) => rows.find((row) => row.key === key)!.figure;
      const text = async (key: string, unit: '' | ' h' | ' %' = '') =>
        of(key) === '' ? 'Sin datos' : `${(await written(screen, [Number(of(key)) * (unit === ' %' ? 100 : 1)]))[0]}${unit}`;
      const sum = async (key: string) => `${of('campaigns.masked') === 'true' ? 'Al menos ' : ''}${await text(key)}`;
      const tiles: Array<[string, string]> = [
        ['Donaciones registradas', await text('donations.total')],
        ['Solicitudes de hospitales', await text('demand.requests')],
        ['Unidades solicitadas', await text('demand.units')],
        ['Entregas', await text('demand.delivered')],
        ['Tiempo hasta la entrega \\(mediana\\)', await text('demand.medianHoursToDelivery', ' h')],
        ['Tiempo hasta la entrega \\(9 de cada 10\\)', await text('demand.p90HoursToDelivery', ' h')],
        ['Tasa de caducidad', await text('expiry.rate', ' %')],
        ['Alertas de stock crítico', await text('alerts.stockCritical')],
        ['Excursiones de temperatura', await text('alerts.excursions')],
        ['Campañas lanzadas', await text('campaigns.launched')],
        ['Campañas cerradas', await text('campaigns.closed')],
        ['Personas invitadas', await sum('campaigns.invited')],
        ['Citas por campañas', await sum('campaigns.appointments')],
        ['Donaciones por campañas', await sum('campaigns.donations')],
      ];
      for (const [name, expected] of tiles) {
        await expect(screen.locator('.inv-tile').filter({ has: screen.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd'), name).toHaveText(expected);
      }
      if (of('expiry.ended') === '0') await expect(screen.getByText('Ninguna unidad salió del stock en este período.')).toBeVisible();
      else await expect(screen.getByText(`${await text('expiry.expired')} de las ${await text('expiry.ended')} unidades que salieron del stock habían caducado.`)).toBeVisible();

      const stock = screen.getByRole('region', { name: 'Existencias por tipo y componente' });
      const available = rows.filter((row) => row.key === 'stock.available');
      await expect(stock.locator('tbody tr')).toHaveCount(available.length);
      for (const row of available) {
        const reserved = rows.find((each) => each.key === 'stock.reserved' && each.bloodType === row.bloodType && each.component === row.component)!;
        await expect(stock.getByRole('row', { name: new RegExp(`^${seriesName(row).replace('+', '\\+')}`) }).getByRole('cell')).toHaveText([row.figure, reserved.figure]);
      }
      if (of('stock.unknownUnits') !== '0') await expect(stock).toContainText('con datos incompletos');

      // The weekly figures, in the table of values of each chart: a week without a row is zero or not known, never another number.
      for (const [region, key] of [
        ['Donaciones', 'donations.byWeek'],
        ['Demanda de los hospitales', 'demand.byWeek'],
      ] as const) {
        const values = (await screen.getByRole('region', { name: region, exact: true }).locator('.chart__values tbody td').allTextContents()).filter((each) => each !== 'Sin datos' && each !== '0');
        const expected: string[] = [];
        for (const row of rows.filter((each) => each.key === key && each.figure !== '0')) expected.push((await written(screen, [Number(row.figure)]))[0]);
        expect(values, `${region} by week`).toEqual(expected);
      }
      note(`step 5: dashboard screen equals the CSV for ${tiles.length} figures, ${available.length} stock series and the weekly values`);
      await shot(screen, 'b05b-dashboard-same-period');
    }
  });
});
