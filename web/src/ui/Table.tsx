import { useEffect, useRef, useState, type ReactNode } from 'react';

interface TableColumnBase {
  /** Visible column header. */
  header: ReactNode;
  align?: 'start' | 'center' | 'end';
  /** Numeric columns are right-aligned with tabular figures (unless `align` says otherwise). */
  numeric?: boolean;
}

/**
 * Without `render`, `key` must be a property of the row (the cell shows `String(row[key])`).
 * With `render`, `key` is only a unique identifier of the column and can be any string.
 */
export type TableColumn<Row, Key extends string = string> = TableColumnBase &
  (
    | { key: Key & Extract<keyof Row, string>; render?: (row: Row) => ReactNode }
    | { key: Key; render: (row: Row) => ReactNode }
  );

export interface TableProps<Row, Key extends string = string> {
  /** Required accessible description of the table. Also the accessible name of the scroll region when it overflows. */
  caption: string;
  /** Hides the caption visually; it stays available to assistive technology. */
  captionHidden?: boolean;
  columns: ReadonlyArray<TableColumn<Row, Key>>;
  rows: ReadonlyArray<Row>;
  getRowKey: (row: Row) => string;
  /** Key of one of the columns, rendered as the row header (`<th scope="row">`). */
  rowHeaderKey?: Key;
  /** Shown instead of the rows when there are none. Defaults to "No hay datos para mostrar." */
  emptyMessage?: ReactNode;
  className?: string;
}

function cellContent<Row, Key extends string>(column: TableColumn<Row, Key>, row: Row): ReactNode {
  if (column.render) return column.render(row);
  const value = (row as Record<string, unknown>)[column.key];
  return value === undefined || value === null ? '' : String(value);
}

function cellClass<Row, Key extends string>(column: TableColumn<Row, Key>): string | undefined {
  const align = column.align ?? (column.numeric ? 'end' : undefined);
  return (
    [align && `ui-table__cell--${align}`, column.numeric && 'ui-table__cell--numeric']
      .filter(Boolean)
      .join(' ') || undefined
  );
}

export function Table<Row, Key extends string = string>({
  caption,
  captionHidden = false,
  columns,
  rows,
  getRowKey,
  rowHeaderKey,
  emptyMessage = 'No hay datos para mostrar.',
  className,
}: TableProps<Row, Key>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  // Only a table that actually scrolls needs to be a tab stop and a named region (WCAG 2.1.1);
  // otherwise it would add an empty stop to every page. ResizeObserver is missing in jsdom.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => setOverflowing(wrap.scrollWidth > wrap.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    const table = wrap.querySelector('table');
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={wrapRef}
      className={['ui-table-wrap', className].filter(Boolean).join(' ')}
      {...(overflowing ? { role: 'region', 'aria-label': caption, tabIndex: 0 } : {})}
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
