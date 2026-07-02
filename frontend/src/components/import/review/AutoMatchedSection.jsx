import React, { useState } from 'react';

// Duration formatter helper
function ms(durationMs) {
  if (!durationMs) return '';
  const m = Math.floor(durationMs / 60000);
  const s = String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0');
  return `${m}:${s}`;
}

// Artwork Thumbnail
function Thumb({ url }) {
  if (url) return <img className="review-thumb review-thumb--small" src={url} alt="Album artwork" />;
  return <div className="review-thumb review-thumb--small review-thumb--placeholder">♪</div>;
}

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
          {(isExactDup || nearDupWarning) && (
            <span className="review-duplicate-badge" title={nearDupWarning ? `Matches existing track: ${nearDupWarning}` : 'Exact duplicate already in playlist'}>
              Duplicate
            </span>
          )}
        </span>
        <span className="review-option-card__artist">
          {candidate.artists || candidate.artist || 'Unknown Artist'}
        </span>
        {candidate.album && (
          <span className="review-option-card__album">
            {candidate.album}{candidate.releaseYear ? ` (${candidate.releaseYear})` : ''}{candidate.durationMs ? ` · ${ms(candidate.durationMs)}` : ''}
          </span>
        )}
      </div>

      <span className="review-option-card__score" title="Match confidence score">
        {candidate.score?.final ?? '—'}
      </span>
    </button>
  );
}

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
          Skip — none of these are correct
        </button>
      </div>
    </div>
  );
}

function AutoTrackItem({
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

  const isDuplicateSkip = Boolean(state?.isDuplicate || match?.isDuplicate);
  const isExactDup = currentTrack && exactTrackIds.includes(currentTrack.id);
  const nearDupWarning = currentTrack && nearDuplicateTrackIds[currentTrack.id];
  const isDuplicate = isExactDup || nearDupWarning;
  const dupTooltip = nearDupWarning ? `Matches existing track: ${nearDupWarning}` : 'Exact duplicate already in playlist';

  return (
    <div className={`auto-track-item ${isSkipped ? 'auto-track-item--skipped' : ''} ${isOverridden ? 'auto-track-item--overridden' : ''}`}>
      <div className="auto-track-item__main">
        <span className="auto-track-item__num">{originalIndex + 1}</span>
        {isSkipped ? (
          <div className="auto-track-item__skipped">
            <span className="auto-track-item__skipped-label">SKIPPED</span>
            <span className="auto-track-item__skipped-title">
              {match.parsedSong.title}{match.parsedSong.artist && ` — ${match.parsedSong.artist}`}
            </span>
            <span className="auto-track-item__skipped-reason">
              {isDuplicateSkip ? '(Duplicate track)' : '(Excluded)'}
            </span>
          </div>
        ) : (
          <>
            <Thumb url={currentTrack?.imageUrl} />
            <div className="auto-track-item__info">
              <span className="auto-track-item__title">
                {currentTrack?.title}
                {isOverridden && <span className="auto-track-item__badge auto-track-item__badge--override">Customized</span>}
                {isDuplicate && (
                  <span className="review-duplicate-badge" title={dupTooltip}>
                    Duplicate
                  </span>
                )}
              </span>
              <span className="auto-track-item__artist">
                {currentTrack?.artists || currentTrack?.artist || 'Unknown Artist'}
              </span>
            </div>
          </>
        )}

        <div className="auto-track-item__actions">
          {hasAlternatives && (
            <button
              type="button"
              className="auto-track-item__action-btn"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Hide alternates' : 'Change match'}
            </button>
          )}
          {isOverridden && (
            <button
              type="button"
              className="auto-track-item__action-btn auto-track-item__action-btn--reset"
              onClick={() => {
                onReviewChange(originalIndex, undefined);
                setExpanded(false);
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="auto-track-item__expansion">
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
        </div>
      )}
    </div>
  );
}

export default function AutoMatchedSection({
  items = [],
  reviewState,
  onReviewChange,
  exactTrackIds,
  nearDuplicateTrackIds,
}) {
  const [isOpen, setIsOpen] = useState(false);

  if (items.length === 0) return null;

  const activeCount = items.filter(({ originalIndex }) => !reviewState[originalIndex]?.skipped).length;

  return (
    <div className={`collapsible-section collapsible-section--auto ${isOpen ? 'collapsible-section--open' : ''}`}>
      <div className="collapsible-section__header" onClick={() => setIsOpen(!isOpen)}>
        <div className="collapsible-section__title-group">
          <div className="collapsible-section__icon-wrapper">
            <svg className="collapsible-section__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <span className="collapsible-section__title">
            {items.length} track{items.length !== 1 ? 's' : ''} matched automatically
          </span>
          <span className="collapsible-section__badge">{activeCount} / {items.length} active</span>
        </div>
        <button type="button" className="collapsible-section__edit-btn" onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); }}>
          {isOpen ? 'Collapse' : 'View / Edit'}
        </button>
      </div>

      {isOpen && (
        <div className="collapsible-section__body">
          <div className="auto-tracks-list">
            {items.map(({ match, originalIndex }) => (
              <AutoTrackItem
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
