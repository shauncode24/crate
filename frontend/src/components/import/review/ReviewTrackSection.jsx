import React, { useState, useEffect } from 'react';
import { formatErrorMessage } from '../../../lib/errors.js';

// Compact option thumbnail helper
function OptionThumb({ url, className = '' }) {
  if (!url) {
    return <div className={`review-thumb review-thumb--placeholder ${className}`}>No Art</div>;
  }
  return <img src={url} alt="Cover" className={`review-thumb ${className}`} />;
}

// Convert ms to m:ss
function ms(durationMs) {
  if (!durationMs) return '';
  const totalSecs = Math.floor(durationMs / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * ReviewTrackSection
 * One-at-a-time wizard interface allowing the user to select matches
 * or search manually. Flanked by absolute arrows.
 */
export default function ReviewTrackSection({
  items = [],
  activeReviewIndex = 0,
  setActiveReviewIndex,
  reviewState = {},
  onSelectCandidate,
  onSelectSkip,
  onManualSearch,
  exactTrackIds = [],
  nearDuplicateTrackIds = {},
}) {
  const activeItem = items[activeReviewIndex];

  // If there are no tracks needing review, render a success screen
  if (!activeItem) {
    return (
      <div className="review-wizard-empty">
        <span className="review-wizard-empty__icon" style={{ color: 'var(--brand)', display: 'inline-flex', marginBottom: '8px' }}>
          <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" className="bi bi-check-circle" viewBox="0 0 16 16">
            <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16"/>
            <path d="m10.97 4.97-.02.022-3.473 4.425-2.093-2.094a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-1.071-1.05"/>
          </svg>
        </span>
        <h3 className="review-wizard-empty__title">All Caught Up!</h3>
        <p className="review-wizard-empty__subtitle">
          All ambiguous Spotify matches have been resolved. You can now confirm the import.
        </p>
      </div>
    );
  }

  const { match, originalIndex } = activeItem;
  const selection = reviewState[originalIndex];

  // Candidates list setup
  const initialOptions = match.topCandidates?.length
    ? match.topCandidates
    : (match.allCandidates ?? []).slice(0, 3);

  const [options, setOptions] = useState(initialOptions);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualLoading, setManualLoading] = useState(false);
  const [manualError, setManualError] = useState(null);
  const [manualNotice, setManualNotice] = useState(null);

  // Sync options when active track changes in wizard
  useEffect(() => {
    setOptions(initialOptions);
    setManualOpen(false);
    setManualText('');
    setManualError(null);
    setManualNotice(null);
  }, [originalIndex, match]);

  const isSkipSelected = Boolean(selection?.skipped);
  const isResolved = Boolean(selection?.resolved);

  // Active track chosen or top guess
  const activeCandidate = selection?.chosen ?? options[0];
  const isActiveSelected = isResolved && !isSkipSelected;
  const manualSearchEnabled = Boolean(onManualSearch);

  // Navigation handlers
  const handlePrev = () => {
    if (activeReviewIndex > 0) {
      setActiveReviewIndex(activeReviewIndex - 1);
    }
  };

  const handleNext = () => {
    if (activeReviewIndex < items.length - 1) {
      setActiveReviewIndex(activeReviewIndex + 1);
    }
  };

  // Auto-advance helper
  const triggerAutoAdvance = () => {
    if (activeReviewIndex < items.length - 1) {
      setTimeout(() => {
        setActiveReviewIndex(activeReviewIndex + 1);
      }, 300); // 300ms delay for smooth feedback transition
    }
  };

  const handleConfirmMatch = (cand) => {
    onSelectCandidate(originalIndex, cand);
    triggerAutoAdvance();
  };

  const handleSkipTrack = () => {
    onSelectSkip(originalIndex);
    triggerAutoAdvance();
  };

  function openManual() {
    setManualOpen((prev) => !prev);
    if (selection?.chosen) onSelectCandidate(originalIndex, null);
  }

  async function handleManualSubmit() {
    const text = manualText.trim();
    if (!text || !onManualSearch) return;

    setManualLoading(true);
    setManualError(null);
    setManualNotice(null);
    try {
      const result = await onManualSearch(originalIndex, text);
      const fresh =
        result?.status === 'auto' && result.chosen
          ? [result.chosen]
          : result?.topCandidates?.length
          ? result.topCandidates
          : (result?.allCandidates ?? []).slice(0, 3);

      if (!fresh.length) {
        setManualNotice(`No Spotify matches for "${text}".`);
      } else {
        setOptions(fresh);
        setManualNotice(`${fresh.length} match${fresh.length !== 1 ? 'es' : ''} found — select one below.`);
      }
      onSelectCandidate(originalIndex, null); // reset choice
    } catch (err) {
      setManualError(formatErrorMessage(err));
    } finally {
      setManualLoading(false);
    }
  }

  // Duplicate checks
  const isExactDup = activeCandidate && exactTrackIds.includes(activeCandidate.id);
  const nearDupWarning = activeCandidate && nearDuplicateTrackIds[activeCandidate.id];
  const isDuplicate = isExactDup || nearDupWarning;
  const dupTooltip = nearDupWarning ? `Matches existing track: ${nearDupWarning}` : 'Exact duplicate already in playlist';

  // Resolved tally count
  const resolvedCount = items.filter(({ originalIndex: idx }) => reviewState[idx]?.resolved).length;

  return (
    <div className="review-wizard">
      <div className="review-wizard__meta-row">
        <span className="review-wizard__progress-text">
          Track <strong>{activeReviewIndex + 1}</strong> of <strong>{items.length}</strong> needing review
        </span>
        <span className="review-wizard__tally">
          ({resolvedCount} of {items.length} resolved)
        </span>
      </div>

      <div className="review-wizard__container">
        {/* Left Arrow Button */}
        <button
          type="button"
          className="review-wizard__nav-btn review-wizard__nav-btn--left"
          onClick={handlePrev}
          disabled={activeReviewIndex === 0}
          title="Previous Track (←)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        {/* Wizard Main Card */}
        <div className={`song-review-block review-wizard-card ${isResolved ? 'song-review-block--resolved' : ''} ${isSkipSelected ? 'song-review-block--skipped' : ''}`}>
          <div className="song-review-block__header">
            <span className="song-review-block__title">
              {activeReviewIndex + 1}. {match.parsedSong.title}
              {match.parsedSong.artist && <span className="song-review-block__artist-header"> by {match.parsedSong.artist}</span>}
            </span>
            <div className="song-review-block__badges">
              <span className={`song-review-block__status-badge ${isResolved ? (isSkipSelected ? 'song-review-block__status-badge--skipped' : 'song-review-block__status-badge--picked') : 'song-review-block__status-badge--pending'}`}>
                {isResolved ? (isSkipSelected ? 'SKIPPED' : 'RESOLVED') : 'NEEDS CHOICE'}
              </span>
            </div>
          </div>

          <div className="song-review-block__body">
            {isSkipSelected && (
              <div className="song-review-block__skipped-banner">
                <span className="song-review-block__skipped-message">
                  <span className="song-review-block__skipped-icon" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}>
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" className="bi bi-ban" viewBox="0 0 16 16">
                      <path d="M15 8a6.97 6.97 0 0 0-1.71-4.584l-9.874 9.875A7 7 0 0 0 15 8M2.71 12.584l9.874-9.875a7 7 0 0 0-9.874 9.874ZM16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0"/>
                    </svg>
                  </span>
                  <span>Skipped — this track won't be imported.</span>
                </span>
                <button
                  type="button"
                  className="review-undo-btn"
                  onClick={() => onSelectSkip(originalIndex)}
                >
                  Undo Skip
                </button>
              </div>
            )}

            <div className={`song-review-block__contents ${isSkipSelected ? 'song-review-block__contents--skipped' : ''}`}>
              {/* Prominent Primary Candidate Card */}
              {activeCandidate && (
                <div
                  className={`review-primary-card ${isActiveSelected ? 'review-primary-card--selected' : ''}`}
                  onClick={() => !isActiveSelected && !isSkipSelected && handleConfirmMatch(activeCandidate)}
                  title={!isActiveSelected && !isSkipSelected ? "Click to confirm match" : ""}
                  style={{ cursor: !isActiveSelected && !isSkipSelected ? 'pointer' : 'default' }}
                >
                  <OptionThumb url={activeCandidate.imageUrl} className="review-primary-card__thumb" />
                  <div className="review-primary-card__info">
                    <span className="review-primary-card__title">
                      {activeCandidate.title}
                      {isDuplicate && (
                        <span className="review-duplicate-badge" title={dupTooltip}>
                          Duplicate
                        </span>
                      )}
                    </span>
                    <span className="review-primary-card__artist">
                      {activeCandidate.artists || activeCandidate.artist || 'Unknown Artist'}
                    </span>
                    {activeCandidate.album && (
                      <span className="review-primary-card__album">
                        {activeCandidate.album} · {ms(activeCandidate.durationMs)}
                      </span>
                    )}
                    {nearDupWarning && (
                      <span className="review-primary-card__dup-note" style={{ color: 'var(--warning)', fontSize: '11.5px', fontWeight: '600', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" className="bi bi-exclamation-triangle-fill" viewBox="0 0 16 16" style={{ flexShrink: 0, marginTop: '0px' }}>
                          <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/>
                        </svg>
                        Note: Already in playlist as "{nearDupWarning}"
                      </span>
                    )}
                    {isExactDup && (
                      <span className="review-primary-card__dup-note" style={{ color: 'var(--danger)', fontSize: '11.5px', fontWeight: '600', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" className="bi bi-exclamation-triangle-fill" viewBox="0 0 16 16" style={{ flexShrink: 0, marginTop: '0px' }}>
                          <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/>
                        </svg>
                        Note: Exact duplicate already in playlist
                      </span>
                    )}
                  </div>

                  <div className="review-primary-card__meta" onClick={(e) => e.stopPropagation()}>
                    <span className="review-primary-card__score" title="Match confidence score">
                      {Math.round((activeCandidate.score?.final ?? 0) * 100)}% Match
                    </span>
                    {!isActiveSelected ? (
                      <button
                        type="button"
                        className="review-primary-card__confirm-btn"
                        onClick={() => handleConfirmMatch(activeCandidate)}
                        disabled={isSkipSelected}
                      >
                        Confirm Match
                      </button>
                    ) : (
                      <span className="review-primary-card__confirmed-badge">✓ Active Match</span>
                    )}
                  </div>
                </div>
              )}

              {/* Alternatives Chips Section */}
              {options.length > 1 && !isSkipSelected && (
                <div className="review-swatches-section">
                  <span className="review-swatches-label">Alternatives:</span>
                  <div className="review-swatches-list">
                    {options.map((c) => {
                      const isSelected = activeCandidate?.id === c.id;
                      const isSwatchExactDup = exactTrackIds.includes(c.id);
                      const swatchNearDupWarning = nearDuplicateTrackIds[c.id];
                      const isSwatchDuplicate = isSwatchExactDup || swatchNearDupWarning;

                      return (
                        <button
                          key={c.id}
                          type="button"
                          className={`review-swatch ${isSelected ? 'review-swatch--active' : ''}`}
                          title={`${c.title} - ${c.artists || c.artist || ''} (${c.album || ''})`}
                          onClick={() => onSelectCandidate(originalIndex, c)}
                          disabled={isSkipSelected}
                        >
                          <OptionThumb url={c.imageUrl} className="review-swatch__thumb" />
                          <div className="review-swatch__info">
                            <span className="review-swatch__title">
                              {c.title}
                              {isSwatchDuplicate && <span className="review-swatch__dup-dot" title="Duplicate warning" />}
                            </span>
                            <span className="review-swatch__artist">{c.artists || c.artist}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Actions row */}
              <div className="song-review-block__actions-row">
                <button
                  type="button"
                  className={`review-action-btn ${manualOpen ? 'review-action-btn--active' : ''}`}
                  onClick={openManual}
                  disabled={isSkipSelected}
                >
                  Search manually
                </button>
                <button
                  type="button"
                  className="review-action-btn review-action-btn--danger"
                  onClick={handleSkipTrack}
                  disabled={isSkipSelected}
                >
                  Skip track
                </button>
              </div>

              {/* Manual Search Input */}
              {manualOpen && (
                <div className="review-manual-search-box">
                  <div className="review-manual-search-box__row">
                    <input
                      type="text"
                      className="review-manual-input"
                      placeholder='Corrected title or artist, e.g. "Bohemian Rhapsody"'
                      value={manualText}
                      onChange={(e) => setManualText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleManualSubmit()}
                      disabled={!manualSearchEnabled || manualLoading || isSkipSelected}
                    />
                    <button
                      type="button"
                      className="review-manual-btn"
                      onClick={handleManualSubmit}
                      disabled={!manualSearchEnabled || manualLoading || !manualText.trim() || isSkipSelected}
                    >
                      {manualLoading ? 'Searching...' : 'Search'}
                    </button>
                  </div>
                  {!manualSearchEnabled && <p className="review-manual-error">Manual search is not supported in this environment.</p>}
                  {manualError && <p className="review-manual-error">{manualError}</p>}
                  {manualNotice && <p className="review-manual-notice">{manualNotice}</p>}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Arrow Button */}
        <button
          type="button"
          className="review-wizard__nav-btn review-wizard__nav-btn--right"
          onClick={handleNext}
          disabled={activeReviewIndex === items.length - 1}
          title="Next Track (→)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      {/* Mobile Navigation Controls */}
      <div className="review-wizard__mobile-nav">
        <button
          type="button"
          className="review-wizard__mobile-nav-btn"
          onClick={handlePrev}
          disabled={activeReviewIndex === 0}
        >
          ← Prev
        </button>
        <span className="review-wizard__mobile-nav-text">
          Track <strong>{activeReviewIndex + 1}</strong> of <strong>{items.length}</strong>
        </span>
        <button
          type="button"
          className="review-wizard__mobile-nav-btn"
          onClick={handleNext}
          disabled={activeReviewIndex === items.length - 1}
        >
          Next →
        </button>
      </div>
    </div>
  );
}
