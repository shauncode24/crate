const CARDS = [
  { status: 'auto', modifier: 'ready', label: 'Ready', icon: <polyline points="20 6 9 17 4 12" /> },
  {
    status: 'review', modifier: 'review', label: 'Need review',
    icon: <><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><path d="M12 9v4M12 17h.01" /></>,
  },
  { status: 'notfound', modifier: 'notfound', label: 'Not found', icon: <path d="M18 6L6 18M6 6l12 12" /> },
  { status: 'error', modifier: 'notfound', label: 'Failed', icon: <path d="M23 4v6h-6M20.5 15a9 9 0 1 1-2.1-9.4L23 10" />, optional: true },
];

/** How many songs ended up in each bucket. */
export default function MatchStatusGrid({ results }) {
  const count = (status) => results.filter((r) => r?.status === status).length;

  return (
    <dl className="resolve-status-grid">
      {CARDS.map(({ status, modifier, label, icon, optional }) => {
        const n = count(status);
        if (optional && n === 0) return null;
        return (
          <div key={status} className={`resolve-status-card resolve-status-card--active resolve-status-card--${modifier}`}>
            <div className="resolve-status-card__icon-wrapper" aria-hidden="true">
              <svg className="resolve-status-card__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                {icon}
              </svg>
            </div>
            <dd className="resolve-status-card__number">{n}</dd>
            <dt className="resolve-status-card__label">{label}</dt>
          </div>
        );
      })}
    </dl>
  );
}
