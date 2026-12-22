import { useState } from 'react';
import { plural } from '../../lib/format.js';
import { clearHistory, loadHistory } from '../../lib/history.js';

export default function RecentImports() {
  const [entries, setEntries] = useState(() => loadHistory());
  if (entries.length === 0) return null;

  return (
    <section className="recent" aria-labelledby="recent-title">
      <div className="recent__header">
        <h2 id="recent-title" className="recent__title">Recent imports</h2>
        <button type="button" className="step1__link" onClick={() => setEntries(clearHistory())}>Clear</button>
      </div>
      <ul className="recent__list">
        {entries.slice(0, 5).map((entry) => (
          <li key={entry.id}>
            <a className="recent__item" href={`https://open.spotify.com/playlist/${entry.playlistId}`} target="_blank" rel="noopener noreferrer">
              <span className="recent__name">{entry.name}</span>
              <span className="recent__meta">
                {plural(entry.counts.added, 'track')} added
                {entry.counts.notFound > 0 && `, ${entry.counts.notFound} not found`}
                {' · '}
                {new Date(entry.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
