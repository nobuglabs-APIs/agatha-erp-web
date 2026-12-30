import { useEffect, useMemo, useState } from 'react';

export function usePagination<T>(items: T[], perPage = 5) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pageItems = useMemo(
    () => items.slice((safePage - 1) * perPage, safePage * perPage),
    [items, safePage, perPage],
  );

  function goTo(next: number) {
    setPage(Math.min(totalPages, Math.max(1, next)));
  }

  return { page: safePage, totalPages, pageItems, setPage: goTo };
}

export function Pagination({
  page,
  totalPages,
  onChange,
  label,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  label?: string;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="ops-pagination">
      <span>{label ? `${label} ` : ''}{page} / {totalPages}</span>
      <div className="ops-pagination__buttons">
        <button type="button" className="button button--secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>Anterior</button>
        <button type="button" className="button button--secondary" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Seguinte</button>
      </div>
    </div>
  );
}
