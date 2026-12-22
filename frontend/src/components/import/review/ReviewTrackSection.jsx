import { useEffect, useRef, useState } from 'react';
import { artistsOf, formatDuration, formatScore, isWeakScore } from '../../../lib/format.js';
import { duplicateNoteFor } from '../../../lib/review.js';
import ListenButton from '../../ui/ListenButton.jsx';
import TrackThumb from '../../ui/TrackThumb.jsx';
import CandidateOption, { DuplicateNote } from './CandidateOption.jsx';
import ManualSearch from './ManualSearch.jsx';

const ADVANCE_DELAY_MS = 300;   // long enough to see the choice register

/** One review card. Remounted per track (by key), so its state starts fresh. */
function ReviewCard({ item, decision, position, total, onDecide, onAdvance, onManualSearch, exactTrackIds, nearDuplicateTrackIds }) {
  const { match, originalIndex } = item;
  const { parsedSong } = match;
  const [options, setOptions] = useState(match.topCandidates ?? []);
  const [focusedId, setFocusedId] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);

  const isSkipped = Boolean(decision?.skipped);
  const isConfirmed = Boolean(decision?.chosen);
  const track = decision?.chosen ?? options.find((o) => o.id === focusedId) ?? options[0];
  const duplicateNote = duplicateNoteFor(track, exactTrackIds, nearDuplicateTrackIds);
  // After a reload, a manually found pick is not among the suggestions.
  const shown = decision?.chosen && !options.some((o) => o.id === decision.chosen.id)
    ? [decision.chosen, ...options]
    : options;

  const confirm = (chosen) => { onDecide(originalIndex, { chosen }); onAdvance(); };
  const skip = () => { onDecide(originalIndex, { skipped: true }); onAdvance(); };

  // Keyboard: Enter confirm, 1-9 choose a version, S skip, F search.
  const handleKey = useRef(null);
  useEffect(() => {
    handleKey.current = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target.closest?.('input, textarea, select, button, a')) {
        // Let focused controls keep Enter and Space, but not the shortcuts.
        if (e.key === 'Enter' || e.target.matches('input, textarea, select')) return;
      }
      if (e.key === 'Enter' && track && !isSkipped && !isConfirmed) confirm(track);
      else if (/^[1-9]$/.test(e.key) && shown[e.key - 1] && !isSkipped) confirm(shown[e.key - 1]);
      else if (e.key.toLowerCase() === 's' && !isSkipped) skip();
      else if (e.key.toLowerCase() === 'f' && !isSkipped) setManualOpen(true);
      else return;
      e.preventDefault();
    };
  });
  useEffect(() => {
    const listener = (e) => handleKey.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  let badge = ['pending', 'Needs choice'];
  if (isSkipped) badge = ['skipped', 'Skipped'];
  else if (isConfirmed) badge = ['picked', 'Resolved'];

  return (
    <div className={`song-review-block review-wizard-card ${isConfirmed ? 'song-review-block--resolved' : ''} ${isSkipped ? 'song-review-block--skipped' : ''}`}>
      <div className="song-review-block__header">
        <h2 className="song-review-block__title">
          <span className="song-review-block__asked">You asked for</span>
          {parsedSong.title}
          {parsedSong.artist && <span className="song-review-block__artist-header"> by {parsedSong.artist}</span>}
        </h2>
        <span className={`song-review-block__status-badge song-review-block__status-badge--${badge[0]}`}>{badge[1]}</span>
      </div>

      <div className="song-review-block__body">
        {isSkipped ? (
          <div className="song-review-block__skipped-banner">
            <span>Skipped. This song will not be imported.</span>
            <button type="button" className="review-undo-btn" onClick={() => onDecide(originalIndex, null)}>Undo</button>
          </div>
        ) : (
          <>
            {track && (
              <div className={`review-primary-card ${isConfirmed ? 'review-primary-card--selected' : ''}`}>
                <TrackThumb url={track.imageUrl} className="review-primary-card__thumb" />
                <div className="review-primary-card__info">
                  <span className="review-primary-card__title">{track.title}</span>
                  <span className="review-primary-card__artist">{artistsOf(track)}</span>
                  <span className="review-primary-card__album">
                    {[track.album, track.releaseYear, formatDuration(track.durationMs)].filter(Boolean).join(' · ')}
                  </span>
                  {duplicateNote && <DuplicateNote>{duplicateNote}</DuplicateNote>}
                </div>
                <div className="review-primary-card__meta">
                  <span className={`review-primary-card__score ${isWeakScore(track.score) ? 'review-score--weak' : ''}`} title="Match confidence">{formatScore(track.score)} match</span>
                  {isConfirmed ? (
                    <button type="button" className="review-undo-btn" onClick={() => { setFocusedId(track.id); onDecide(originalIndex, null); }}>Undo</button>
                  ) : (
                    <button type="button" className="review-primary-card__confirm-btn" onClick={() => confirm(track)}>
                      Confirm Match
                    </button>
                  )}
                </div>
              </div>
            )}

            <ListenButton track={track} />

            {shown.length > 1 && (
              <div className="review-swatches-section">
                <span className="review-swatches-label">Other versions</span>
                <div className="review-alternates-list">
                  {shown.filter((c) => c.id !== track?.id).map((c) => (
                    <CandidateOption
                      key={c.id}
                      candidate={c}
                      isSelected={false}
                      duplicateNote={duplicateNoteFor(c, exactTrackIds, nearDuplicateTrackIds)}
                      // Bring it up first, so that it can be heard before confirming.
                      onSelect={() => { setFocusedId(c.id); if (isConfirmed) onDecide(originalIndex, null); }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="song-review-block__actions-row">
              <button
                type="button"
                className={`review-action-btn ${manualOpen ? 'review-action-btn--active' : ''}`}
                aria-expanded={manualOpen}
                onClick={() => setManualOpen(!manualOpen)}
              >
                Search manually
              </button>
              <button type="button" className="review-action-btn review-action-btn--danger" onClick={skip}>Skip song</button>
            </div>

            {manualOpen && (
              <ManualSearch
                label={`Search Spotify for ${parsedSong.title}`}
                initialText={[parsedSong.title, parsedSong.artist].filter(Boolean).join(' ')}
                autoFocus
                onSearch={onManualSearch}
                onResults={(tracks) => {
                  setOptions(tracks.slice(0, 5));
                  setFocusedId(tracks[0].id);
                  setManualOpen(false);
                  onDecide(originalIndex, null);
                }}
              />
            )}
          </>
        )}
      </div>
      <span className="visually-hidden" role="status">Song {position + 1} of {total}: {badge[1]}</span>
    </div>
  );
}

const ARROWS = { left: '15 18 9 12 15 6', right: '9 18 15 12 9 6' };

/** Steps through the songs that need a choice, one at a time. */
export default function ReviewTrackSection({ items, activeReviewIndex, setActiveReviewIndex, reviewState, ...shared }) {
  const item = items[activeReviewIndex];
  const resolvedCount = items.filter(({ originalIndex }) => reviewState[originalIndex]).length;
  const advanceTimer = useRef(null);
  useEffect(() => () => clearTimeout(advanceTimer.current), []);

  const go = (step) => {
    clearTimeout(advanceTimer.current);
    setActiveReviewIndex(Math.min(Math.max(activeReviewIndex + step, 0), items.length - 1));
  };
  /** Move to the next open song, wrapping around; stay if this was the last. */
  const advance = () => {
    clearTimeout(advanceTimer.current);
    const order = [...items.keys()].map((i) => (activeReviewIndex + 1 + i) % items.length);
    const next = order.find((i) => i !== activeReviewIndex && !reviewState[items[i].originalIndex]);
    if (next !== undefined) advanceTimer.current = setTimeout(() => setActiveReviewIndex(next), ADVANCE_DELAY_MS);
  };

  const goRef = useRef(go);
  useEffect(() => { goRef.current = go; });
  useEffect(() => {
    const listener = (e) => {
      if (e.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowLeft') goRef.current(-1);
      if (e.key === 'ArrowRight') goRef.current(1);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const isFirst = activeReviewIndex === 0;
  const isLast = activeReviewIndex === items.length - 1;

  return (
    <section className="review-wizard" aria-label="Songs that need a choice">
      <div className="review-wizard__meta-row">
        <span className="review-wizard__progress-text">
          Song <strong>{activeReviewIndex + 1}</strong> of <strong>{items.length}</strong> to check
        </span>
        <span className="review-wizard__tally">{resolvedCount} of {items.length} resolved</span>
      </div>

      <div className="review-wizard__container">
        {[['left', -1, isFirst, 'Previous song'], ['right', 1, isLast, 'Next song']].map(([side, step, disabled, label]) => (
          <button key={side} type="button" className={`review-wizard__nav-btn review-wizard__nav-btn--${side}`} onClick={() => go(step)} disabled={disabled} aria-label={label}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points={ARROWS[side]} /></svg>
          </button>
        ))}
        <ReviewCard
          key={item.originalIndex}
          item={item}
          decision={reviewState[item.originalIndex]}
          position={activeReviewIndex}
          total={items.length}
          onAdvance={advance}
          {...shared}
        />
      </div>

      <div className="review-wizard__mobile-nav">
        <button type="button" className="review-wizard__mobile-nav-btn" onClick={() => go(-1)} disabled={isFirst}>← Prev</button>
        <span className="review-wizard__mobile-nav-text">{activeReviewIndex + 1} / {items.length}</span>
        <button type="button" className="review-wizard__mobile-nav-btn" onClick={() => go(1)} disabled={isLast}>Next →</button>
      </div>

      <p className="review-shortcuts">
        <kbd>Enter</kbd> confirm <kbd>1</kbd> <kbd>2</kbd> … pick a version <kbd>S</kbd> skip <kbd>F</kbd> search <kbd>←</kbd> <kbd>→</kbd> move
      </p>
    </section>
  );
}
