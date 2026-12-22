import { plural } from '../../../lib/format.js';

function describe(state, { total, pendingCount, failedCount }) {
  const partial = pendingCount < total;
  if (state === 'running') return ['Searching Spotify', 'Finding the right version of each song.'];
  if (state === 'error') return ['Search interrupted', partial ? 'What was found so far is kept.' : 'Nothing was lost. Try again when you are ready.'];
  if (state === 'done') {
    return failedCount > 0
      ? ['Search finished with problems', `${failedCount} ${failedCount === 1 ? 'search' : 'searches'} failed. You can retry just ${failedCount === 1 ? 'that one' : 'those'}.`]
      : ['Search complete', 'Choose where the songs should go, then review the matches.'];
  }
  if (total === 0) return ['No songs in the list', 'Add at least one song below.'];
  return partial
    ? ['Search the rest', `${plural(pendingCount, 'song')} still to search.`]
    : ['Ready to search', 'Check the list below, then look the songs up on Spotify.'];
}

/** Search status, progress and the one action that makes sense right now. */
export default function SearchProgressCard({ state, total, pendingCount, failedCount, retryNotice, error, onSearch, onCancel }) {
  const [title, subtitle] = describe(state, { total, pendingCount, failedCount });
  const completed = total - pendingCount;

  const action = {
    idle: pendingCount > 0 && (pendingCount < total ? `Search ${plural(pendingCount, 'song')}` : 'Search Spotify'),
    error: completed > 0 ? 'Resume search' : 'Try again',
    done: failedCount > 0 && 'Retry failed searches',
  }[state];

  return (
    <section className="resolve-card resolve-search-card">
      <div className="resolve-search-card__header">
        <h1 className="resolve-search-card__title">{title}</h1>
        <p className="resolve-search-card__subtitle">{subtitle}</p>
      </div>

      {state === 'running' && (
        <div className="resolve-progress">
          <div className="resolve-progress__labels">
            <span className="resolve-progress__status" role="status">
              {retryNotice ? `Spotify asked us to slow down. Continuing in ${Math.ceil(retryNotice.waitSeconds)}s…` : 'Searching…'}
            </span>
            <span className="resolve-progress__count">{completed} / {total}</span>
          </div>
          <div className="resolve-progress__track" role="progressbar" aria-label="Songs searched" aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}>
            <div className="resolve-progress__fill" style={{ width: `${total ? (completed / total) * 100 : 0}%` }} />
          </div>
        </div>
      )}

      {error && state === 'error' && <p className="resolve-alert resolve-alert--danger" role="alert">{error}</p>}

      {state === 'running' ? (
        <button type="button" className="resolve-btn resolve-btn--quiet" onClick={onCancel}>Stop</button>
      ) : action && (
        <button type="button" className="resolve-btn resolve-btn--primary" onClick={onSearch}>{action}</button>
      )}
    </section>
  );
}
