import { pageText } from '@yawar/shared/inventoryView';
import { Button } from '../../ui';

export interface PagerProps {
  label?: string;
  /** From 0, as the API counts them. */
  page: number;
  totalPages: number;
  /** A page is being read: no other can be asked for. */
  busy: boolean;
  onPage: (page: number) => void;
}

/** «Anterior», «Página 1 de 2» and «Siguiente». */
export function Pager({ label = 'Páginas', page, totalPages, busy, onPage }: PagerProps) {
  return (
    <nav className="inv-pager" aria-label={label}>
      <Button variant="secondary" disabled={page <= 0 || busy} onClick={() => onPage(page - 1)}>
        Anterior
      </Button>
      <p>{pageText(page, totalPages)}</p>
      <Button variant="secondary" disabled={page + 1 >= totalPages || busy} onClick={() => onPage(page + 1)}>
        Siguiente
      </Button>
    </nav>
  );
}
