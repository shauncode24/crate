import React from 'react';

/**
 * SummaryStickyBar
 * Sticky summary widget containing Ready, Review, Skipped, and Missing counts,
 * and the primary trigger to commit the import to Spotify.
 */
export default function SummaryStickyBar({
  readyCount = 0,
  reviewPendingCount = 0,
  missingCount = 0,
  skippedCount = 0,
  totalReviews = 0,
  onConfirm,
  onSelectAllHighest,
  hasPlaylist = true,
}) {
  const canConfirm = reviewPendingCount === 0;
  
  // Display target playlist context text
  const playlistContext = hasPlaylist ? 'Selected playlist' : 'New playlist';

  // Compute insights
  const resolvedReviews = totalReviews - reviewPendingCount;
  const insightText = totalReviews > 0 
    ? `${resolvedReviews} of ${totalReviews} reviewed` 
    : 'All matched automatically';

  // Compute completion percentage
  const completionPct = totalReviews > 0 
    ? Math.round((resolvedReviews / totalReviews) * 100) 
    : 100;

  return (
    <div className="drp-sticky-summary">
      {/* Row 1: Status Counters */}
      <div className="drp-sticky-summary__counts-row">
        {/* Ready Counter */}
        <div className="drp-sticky-count drp-sticky-count--ready">
          <svg className="drp-sticky-count__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span className="drp-sticky-count__text">
            <strong>{readyCount}</strong> ready
          </span>
        </div>

        {/* Need Review Counter */}
        <div className="drp-sticky-count drp-sticky-count--review">
          <svg className="drp-sticky-count__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span className="drp-sticky-count__text">
            <strong>{reviewPendingCount}</strong> need review
          </span>
        </div>

        {/* Skipped Counter */}
        <div className="drp-sticky-count drp-sticky-count--skipped">
          <svg className="drp-sticky-count__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <circle cx="12" cy="12" r="10" />
            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
          </svg>
          <span className="drp-sticky-count__text">
            <strong>{skippedCount}</strong> skipped
          </span>
        </div>

        {/* Not Found Counter */}
        <div className="drp-sticky-count drp-sticky-count--missing">
          <svg className="drp-sticky-count__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
          <span className="drp-sticky-count__text">
            <strong>{missingCount}</strong> not found
          </span>
        </div>
      </div>

      {/* Row 2: Action Button & Context */}
      <div className="drp-sticky-summary__actions-row">
        {reviewPendingCount > 0 && onSelectAllHighest ? (
          <button
            type="button"
            className="drp-sticky-btn drp-sticky-btn--secondary"
            onClick={onSelectAllHighest}
            title="Auto-select the highest rated Spotify match for all ambiguous tracks"
          >
            Use Best Matches
          </button>
        ) : (
          <div style={{ width: 140 }} />
        )}
        
        <span className="drp-sticky-summary__context">{playlistContext} · {insightText}</span>
        
        <button
          type="button"
          className={`drp-sticky-btn ${canConfirm ? 'drp-sticky-btn--enabled' : 'drp-sticky-btn--disabled'}`}
          disabled={!canConfirm}
          onClick={onConfirm}
          title={
            reviewPendingCount > 0
              ? `Resolve the remaining ${reviewPendingCount} review items to unlock import`
              : 'Import these tracks to Spotify'
          }
        >
          Import {readyCount} track{readyCount !== 1 ? 's' : ''}
        </button>
      </div>
      
      {/* Row 3: Warning Banner */}
      {reviewPendingCount > 0 && (
        <div className="drp-sticky-summary__warning-banner">
          <svg className="drp-sticky-summary__warning-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
          <span>Resolve all review items below to unlock the import action.</span>
        </div>
      )}

      {/* Sleek bottom progress bar inside card */}
      {totalReviews > 0 && (
        <div className="drp-sticky-summary__progressbar-track">
          <div 
            className="drp-sticky-summary__progressbar-fill" 
            style={{ width: `${completionPct}%` }}
          />
        </div>
      )}
    </div>
  );
}
