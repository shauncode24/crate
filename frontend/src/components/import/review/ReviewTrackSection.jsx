import React, { useState, useEffect } from 'react';

// Duration formatter helper
function ms(durationMs) {
  if (!durationMs) return '';
  const m = Math.floor(durationMs / 60000);
  const s = String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0');
  return `${m}:${s}`;
}

// Artwork Thumbnail
function OptionThumb({ url, className = '' }) {
  if (url) return <img className={`review-thumb ${className}`} src={url} alt="Album artwork" />;
  return <div className={`review-thumb review-thumb--placeholder ${className}`}>♪</div>;
}

export default function ReviewTrackSection({
  items = [],
  activeReviewIndex = 0,
  setActiveReviewIndex,
  reviewState,
  onSelectCandidate,
  onSelectSkip,
  onManualSearch,
  exactTrackIds,
  nearDuplicateTrackIds,
}) {
  if (items.length === 0) {
    return (
      <div className="review-wizard-empty">
        <div className="review-wizard-empty__icon">✨</div>
        <h3 className="review-wizard-empty__title">All matches resolved!</h3>
        <p className="review-wizard-empty__subtitle">
          No ambiguous tracks remaining. You are ready to finalize the import.
        </p>
      </div>
    );
  }

  const entry = items[activeReviewIndex];
  if (!entry) return null;

  const { match, originalIndex } = entry;
  const selection = reviewState[originalIndex] ?? null;

  // Options candidates list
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
      setManualError(err.message ?? 'Manual search failed.');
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
              {originalIndex + 1}. {match.parsedSong.title}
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
                  🚫 Skipped — this track won't be imported.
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
              {options.length > 1 && (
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
    </div>
  );
}
