import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Table, type TableColumn } from './Table';

afterEach(cleanup);

interface Donor {
  id: string;
  name: string;
  units: number;
  note?: string | null;
}

const rows: Donor[] = [
  { id: 'a', name: 'Ana', units: 3 },
  { id: 'b', name: 'Luis', units: 12 },
];

const columns: TableColumn<Donor>[] = [
  { key: 'name', header: 'Nombre' },
  { key: 'units', header: 'Unidades', numeric: true },
];

function renderTable(props: Partial<React.ComponentProps<typeof Table<Donor>>> = {}) {
  return render(<Table caption="Donantes" columns={columns} rows={rows} getRowKey={(r) => r.id} {...props} />);
}

describe('Table', () => {
  it('renders the caption as the table name', () => {
    renderTable();

    expect(screen.getByRole('table', { name: 'Donantes' })).toBeDefined();
    const caption = screen.getByText('Donantes', { selector: 'caption' });
    expect(caption.className).toBe('ui-table__caption');
  });

  it('hides the caption visually but keeps it as the accessible name', () => {
    renderTable({ captionHidden: true });

    const caption = screen.getByText('Donantes', { selector: 'caption' });
    expect(caption.className).toBe('visually-hidden');
    expect(screen.getByRole('table', { name: 'Donantes' })).toBeDefined();
  });

  it('wraps the table in a focusable region named by the caption', () => {
    renderTable();

    const region = screen.getByRole('region', { name: 'Donantes' });
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.className).toBe('ui-table-wrap');
    expect(within(region).getByRole('table')).toBeDefined();
  });

  it('appends a custom className to the wrapper', () => {
    renderTable({ className: 'extra' });

    expect(screen.getByRole('region').className).toBe('ui-table-wrap extra');
  });

  it('renders column headers with scope=col', () => {
    renderTable();

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Nombre', 'Unidades']);
    headers.forEach((h) => expect(h.getAttribute('scope')).toBe('col'));
  });

  it('renders the rowHeaderKey column as th scope=row', () => {
    renderTable({ rowHeaderKey: 'name' });

    const rowHeaders = screen.getAllByRole('rowheader');
    expect(rowHeaders.map((h) => h.textContent)).toEqual(['Ana', 'Luis']);
    rowHeaders.forEach((h) => {
      expect(h.tagName).toBe('TH');
      expect(h.getAttribute('scope')).toBe('row');
    });
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['3', '12']);
  });

  it('renders every cell as td when there is no rowHeaderKey', () => {
    renderTable();

    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
    expect(screen.getAllByRole('cell')).toHaveLength(4);
  });

  it('uses the render function when provided', () => {
    renderTable({
      columns: [
        { key: 'name', header: 'Nombre', render: (r) => <strong>{r.name.toUpperCase()}</strong> },
        { key: 'units', header: 'Unidades' },
      ],
    });

    expect(screen.getByText('ANA').tagName).toBe('STRONG');
  });

  it('falls back to String(row[key]) and an empty string for null or undefined', () => {
    renderTable({
      columns: [
        { key: 'units', header: 'Unidades' },
        { key: 'note', header: 'Nota' },
      ],
      rows: [
        { id: 'a', name: 'Ana', units: 7, note: null },
        { id: 'b', name: 'Luis', units: 8 },
        { id: 'c', name: 'Eva', units: 9, note: 'ok' },
      ],
    });

    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['7', '', '8', '', '9', 'ok']);
  });

  it('applies numeric and alignment classes', () => {
    renderTable({
      columns: [
        { key: 'name', header: 'Nombre', align: 'center' },
        { key: 'units', header: 'Unidades', numeric: true },
        { key: 'id', header: 'Id', numeric: true, align: 'start' },
        { key: 'note', header: 'Nota' },
      ],
    });

    const headers = screen.getAllByRole('columnheader');
    expect(headers[0].className).toBe('ui-table__cell--center');
    expect(headers[1].className).toBe('ui-table__cell--end ui-table__cell--numeric');
    expect(headers[2].className).toBe('ui-table__cell--start ui-table__cell--numeric');
    expect(headers[3].hasAttribute('class')).toBe(false);
    const firstRowCells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(firstRowCells[1].className).toBe('ui-table__cell--end ui-table__cell--numeric');
  });

  it('applies column classes to the row header cell too', () => {
    renderTable({
      columns: [{ key: 'units', header: 'Unidades', numeric: true }],
      rowHeaderKey: 'units',
    });

    expect(screen.getAllByRole('rowheader')[0].className).toBe('ui-table__cell--end ui-table__cell--numeric');
  });

  it('shows the default empty message spanning all columns', () => {
    renderTable({ rows: [] });

    const cell = screen.getByText('No hay datos para mostrar.');
    expect(cell.tagName).toBe('TD');
    expect(cell.getAttribute('colspan')).toBe(String(columns.length));
    expect(cell.className).toBe('ui-table__empty');
  });

  it('shows a custom empty message', () => {
    renderTable({ rows: [], emptyMessage: <em>Sin donantes</em> });

    expect(screen.getByText('Sin donantes').tagName).toBe('EM');
    expect(screen.queryByText('No hay datos para mostrar.')).toBeNull();
  });

  it('uses colSpan 1 when there are no columns', () => {
    renderTable({ rows: [], columns: [] });

    expect(screen.getByText('No hay datos para mostrar.').getAttribute('colspan')).toBe('1');
  });

  it('renders one body row per item, keyed by getRowKey', () => {
    renderTable();

    // header row + 2 body rows
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('Luis')).toBeDefined();
  });

  it('re-renders rows in the order given when keys are stable', () => {
    const { rerender } = renderTable();
    const first = screen.getByText('Ana').closest('tr');

    rerender(
      <Table caption="Donantes" columns={columns} rows={[...rows].reverse()} getRowKey={(r) => r.id} />,
    );

    expect(screen.getByText('Ana').closest('tr')).toBe(first);
  });
});
