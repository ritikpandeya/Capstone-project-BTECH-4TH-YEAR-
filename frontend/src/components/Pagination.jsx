export default function Pagination({ page, totalPages, total, onPage, noun = 'transaction' }) {
  return (
    <div className="pagination">
      <span>{total} {noun}{total === 1 ? '' : 's'}</span>
      <div>
        <button className="btn ghost sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Previous</button>
        <span className="page-num">Page {page} of {totalPages}</span>
        <button className="btn ghost sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next →</button>
      </div>
    </div>
  );
}
