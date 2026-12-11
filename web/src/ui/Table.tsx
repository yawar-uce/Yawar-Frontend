import type { ReactNode } from 'react';

export interface TableColumn<Row> {
  /** Unique key of the column; also the default property read from the row. */
  key: string;
  /** Visible column header. */
  header: ReactNode;
  /** Custom cell renderer. Defaults to `String(row[key])`. */
  render?: (row: Row) => ReactNode;
  align?: 'start' | 'center' | 'end';
  /** Numeric columns are right-aligned with tabular figures (unless `align` says otherwise). */
  numeric?: boolean;
}

export interface TableProps<Row> {
  /** Required accessible description of the table. Also the accessible name of the scroll region. */
  caption: string;
  /** Hides the caption visually; it stays available to assistive technology. */
  captionHidden?: boolean;
  columns: ReadonlyArray<TableColumn<Row>>;
  rows: ReadonlyArray<Row>;
  getRowKey: (row: Row) => string;
  /** Key of the column rendered as the row header (`<th scope="row">`). */
  rowHeaderKey?: string;
  /** Shown instead of the rows when there are none. Defaults to "No hay datos para mostrar." */
  emptyMessage?: ReactNode;
  className?: string;
}

function cellContent<Row>(column: TableColumn<Row>, row: Row): ReactNode {
  if (column.render) return column.render(row);
  const value = (row as Record<string, unknown>)[column.key];
  return value === undefined || value === null ? '' : String(value);
}

function cellClass<Row>(column: TableColumn<Row>): string | undefined {
  const align = column.align ?? (column.numeric ? 'end' : undefined);
  return (
    [align && `ui-table__cell--${align}`, column.numeric && 'ui-table__cell--numeric']
      .filter(Boolean)
      .join(' ') || undefined
  );
}

export function Table<Row>({
  caption,
  captionHidden = false,
  columns,
  rows,
  getRowKey,
  rowHeaderKey,
  emptyMessage = 'No hay datos para mostrar.',
  className,
}: TableProps<Row>) {
  return (
    // The scroll container is focusable so keyboard users can scroll it (WCAG 2.1.1).
    <div
      className={['ui-table-wrap', className].filter(Boolean).join(' ')}
      role="region"
      aria-label={caption}
      tabIndex={0}
    >
      <table className="ui-table">
        <caption className={captionHidden ? 'visually-hidden' : 'ui-table__caption'}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={cellClass(column)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="ui-table__empty" colSpan={Math.max(columns.length, 1)}>
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={getRowKey(row)}>
                {columns.map((column) =>
                  column.key === rowHeaderKey ? (
                    <th key={column.key} scope="row" className={cellClass(column)}>
                      {cellContent(column, row)}
                    </th>
                  ) : (
                    <td key={column.key} className={cellClass(column)}>
                      {cellContent(column, row)}
                    </td>
                  ),
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
