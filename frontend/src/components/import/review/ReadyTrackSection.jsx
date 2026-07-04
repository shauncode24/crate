import React, { useState } from 'react';

// Duration formatter helper
function ms(durationMs) {
  if (!durationMs) return '';
  const m = Math.floor(durationMs / 60000);
  const s = String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0');
  return `${m}:${s}`;
}

// Subcomponent: Thumbnail
function Thumb({ url }) {
  if (url) return <img className="review-thumb" src={url} alt="Album artwork" />;
  return <div className="review-thumb review-thumb--placeholder">♪</div>;
}

// Subcomponent: Candidate item picker option
function CandidateOption({ candidate, isSelected, exactTrackIds, nearDuplicateTrackIds, onSelect }) {
  const isExactDup = exactTrackIds.includes(candidate.id);
  const nearDupWarning = nearDuplicateTrackIds[candidate.id];

  return (
    <button
      type="button"
      className={`review-option-card ${isSelected ? 'review-option-card--selected' : ''}`}
      onClick={() => onSelect(candidate)}
    >
      <span className="review-option-card__radio-wrapper">
        <span className="review-option-card__radio-custom">
          {isSelected && <span className="review-option-card__radio-dot" />}
        </span>
      </span>

      <Thumb url={candidate.imageUrl} />

      <div className="review-option-card__info">
        <span className="review-option-card__title">
          {candidate.title}
          {isExactDup && <span className="review-duplicate-badge review-duplicate-badge--danger">Already in playlist</span>}
          {nearDupWarning && <span className="review-duplicate-badge review-duplicate-badge--warning">Already in playlist as "{nearDupWarning}"</span>}
        </span>
        <span className="review-option-card__artist">
          {candidate.artists || candidate.artist || 'Unknown Artist'}
        </span>
        {candidate.album && (
          <span className="review-option-card__album">
            {candidate.album}{candidate.releaseYear ? ` (${candidate.releaseYear})` : ''}{candidate.durationMs ? ` · ${ms(candidate.durationMs)}` : ''}
          </span>
        )}
        {nearDupWarning && (
          <span className="review-option-card__dup-note" style={{ color: 'var(--warning)', fontSize: '11px', fontWeight: '600', marginTop: '4px', display: 'flex', alignItems: 'flex-start', gap: '4px' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" className="bi bi-exclamation-triangle-fill" viewBox="0 0 16 16" style={{ flexShrink: 0, marginTop: '0px' }}>
              <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/>
            </svg>
            Note: Already in playlist as "{nearDupWarning}"
          </span>
        )}
        {isExactDup && (
          <span className="review-option-card__dup-note" style={{ color: 'var(--danger)', fontSize: '11px', fontWeight: '600', marginTop: '4px', display: 'flex', alignItems: 'flex-start', gap: '4px' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" className="bi bi-exclamation-triangle-fill" viewBox="0 0 16 16" style={{ flexShrink: 0, marginTop: '0px' }}>
              <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/>
            </svg>
            Note: Exact duplicate already in playlist
          </span>
        )}
      </div>

      <span className="review-option-card__score" title="Match confidence score">
        {candidate.score?.final ?? '—'}
      </span>
    </button>
  );
}


// Subcomponent: Inline picker for alternate matches
function InlineAlternatesPicker({
  candidates = [],
  selectedId,
  onSelect,
  onSkip,
  exactTrackIds = [],
  nearDuplicateTrackIds = {},
}) {
  const [showAll, setShowAll] = useState(false);

  const shown = showAll ? candidates : candidates.slice(0, 3);
  const hasMore = candidates.length > shown.length;

  return (
    <div className="review-alternates-picker">
      <span className="review-alternates-picker__label">Select alternative version</span>
      <div className="review-alternates-list">
        {shown.map((c) => (
          <CandidateOption
            key={c.id}
            candidate={c}
            isSelected={c.id === selectedId}
            exactTrackIds={exactTrackIds}
            nearDuplicateTrackIds={nearDuplicateTrackIds}
            onSelect={onSelect}
          />
        ))}
      </div>

      <div className="review-alternates-actions">
        {hasMore && (
          <button
            type="button"
            className="review-text-btn"
            onClick={() => setShowAll(true)}
          >
            Show all {candidates.length} search results
          </button>
        )}
        <button type="button" className="review-text-btn review-text-btn--danger" onClick={onSkip}>
          Skip
        </button>
      </div>
    </div>
  );
}

// Subcomponent: Single Ready Track item
function ReadyTrackItem({
  match,
  originalIndex,
  reviewState,
  onReviewChange,
  exactTrackIds,
  nearDuplicateTrackIds,
}) {
  const [expanded, setExpanded] = useState(false);
  const state = reviewState[originalIndex];
  const isOverridden = state !== undefined;
  const isSkipped = state?.skipped;
  const currentTrack = isSkipped ? null : (state?.chosen ?? match.chosen);

  const candidates = match.allCandidates ?? [];
  const hasAlternatives = candidates.length > 1;

  return (
    <div className={`ready-track-item ${isSkipped ? 'ready-track-item--skipped' : ''} ${isOverridden ? 'ready-track-item--overridden' : ''}`}>
      <div className="ready-track-item__main">
        {isSkipped ? (
          <div className="ready-track-item__skipped">
            <span className="ready-track-item__skipped-label">
              {match.isDuplicate ? 'Skipped (Duplicate)' : 'Skipped'}
            </span>
            <span className="ready-track-item__skipped-title">
              {match.parsedSong.title}{match.parsedSong.artist && ` — ${match.parsedSong.artist}`}
            </span>
          </div>
        ) : (
          <>
            <Thumb url={currentTrack?.imageUrl} />
            <div className="ready-track-item__info">
              <span className="ready-track-item__title">
                {currentTrack?.title}
                {isOverridden && <span className="ready-track-item__badge ready-track-item__badge--override">Overridden</span>}
                {match.duplicateWarning && (
                  <span className="ready-track-item__badge ready-track-item__badge--warning">
                    Already in playlist
                  </span>
                )}
              </span>
              <span className="ready-track-item__subtext">
                {currentTrack?.artists || currentTrack?.artist || 'Unknown Artist'}
                {currentTrack?.album && ` · ${currentTrack.album}`}
              </span>
            </div>
            
            <div className="ready-track-item__meta">
              <span className="ready-track-item__score" title="Match quality score">
                {currentTrack?.score?.final ?? '—'}
              </span>
            </div>
          </>
        )}

        {hasAlternatives && (
          <button
            type="button"
            className="ready-track-item__toggle"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Hide alternates' : 'Show alternates'}
          </button>
        )}
      </div>

      {expanded && (
        <div className="ready-track-item__expansion">
          <InlineAlternatesPicker
            candidates={candidates}
            selectedId={isSkipped ? null : (state?.chosen?.id ?? match.chosen.id)}
            onSelect={(candidate) => {
              if (candidate?.id === match.chosen.id) {
                onReviewChange(originalIndex, undefined); // reset to default
              } else {
                onReviewChange(originalIndex, {
                  resolved: true,
                  chosen: candidate,
                  skipped: false,
                });
              }
            }}
            onSkip={() => {
              onReviewChange(originalIndex, {
                resolved: true,
                chosen: null,
                skipped: true,
              });
            }}
            exactTrackIds={exactTrackIds}
            nearDuplicateTrackIds={nearDuplicateTrackIds}
          />
          {isOverridden && (
            <button
              type="button"
              className="review-reset-btn"
              onClick={() => onReviewChange(originalIndex, undefined)}
            >
              Reset to original auto-match
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Main Component: ReadyTrackSection
export default function ReadyTrackSection({
  items = [],
  reviewState,
  onReviewChange,
  exactTrackIds,
  nearDuplicateTrackIds,
}) {
  const [isOpen, setIsOpen] = useState(true);

  if (items.length === 0) return null;

  const activeCount = items.filter(({ originalIndex }) => !reviewState[originalIndex]?.skipped).length;

  return (
    <div className={`collapsible-section collapsible-section--ready ${isOpen ? 'collapsible-section--open' : ''}`}>
      {/* Header */}
      <div className="collapsible-section__header" onClick={() => setIsOpen(!isOpen)}>
        <div className="collapsible-section__title-group">
          <div className="collapsible-section__icon-wrapper">
            <svg className="collapsible-section__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <span className="collapsible-section__title">Ready to add</span>
          <span className="collapsible-section__badge">{activeCount}</span>
        </div>
        <svg className="collapsible-section__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {/* Body List */}
      {isOpen && (
        <div className="collapsible-section__body">
          <div className="ready-tracks-list">
            {items.map(({ match, originalIndex }) => (
              <ReadyTrackItem
                key={originalIndex}
                match={match}
                originalIndex={originalIndex}
                reviewState={reviewState}
                onReviewChange={onReviewChange}
                exactTrackIds={exactTrackIds}
                nearDuplicateTrackIds={nearDuplicateTrackIds}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
