import React, { useState, useMemo, useCallback, useEffect } from 'react';
import './dryRunPreview.css';
import SummaryStickyBar from './import/review/SummaryStickyBar.jsx';
import AutoMatchedSection from './import/review/AutoMatchedSection.jsx';
import ReviewTrackSection from './import/review/ReviewTrackSection.jsx';


/**
 * ConfirmedState
 * Renders fallback view after the user confirms.
 */
function ConfirmedState({ readyCount, onBack }) {
  return (
    <div className="drp-confirmed">
      <div className="drp-confirmed__icon" style={{ marginBottom: '16px' }}>
        <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" className="bi bi-music-note-beamed" viewBox="0 0 16 16" style={{ color: 'var(--brand)' }}>
          <path d="M6 13c0 1.105-1.12 2-2.5 2S1 14.105 1 13s1.12-2 2.5-2 2.5.896 2.5 2m9-2c0 1.105-1.12 2-2.5 2s-2.5-.895-2.5-2 1.12-2 2.5-2 2.5.895 2.5 2"/>
          <path fillRule="evenodd" d="M14 11V2h1v9zM6 3v10H5V3z"/>
          <path d="M5 2.905a1 1 0 0 1 .9-.995l8-.8a1 1 0 0 1 1.1.995V3L5 4z"/>
        </svg>
      </div>
      <h2 className="drp-confirmed__title">
        {readyCount} track{readyCount !== 1 ? 's' : ''} queued for import
      </h2>
      <p className="drp-confirmed__subtitle">
        Playlist write coming in Phase 10 — commit pipeline
      </p>
      {onBack && (
        <button className="drp-confirmed__back" onClick={onBack}>
          ← Back to resolver
        </button>
      )}
    </div>
  );
}

/**
 * DryRunPreview
 * Orchestrates SummaryStickyBar, ReviewTrackSection, AutoMatchedSection, and bottom banner.
 */
export default function DryRunPreview({
  resolvedMatches = [],
  onConfirm,
  onBack,
  onManualSearch,
  exactTrackIds = [],
  nearDuplicateTrackIds = {},
  hasPlaylist = true,
  playlistName = 'Untitled Playlist',
}) {
  const [dismissMissingBanner, setDismissMissingBanner] = useState(false);
  const [showMissingModal, setShowMissingModal] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState('');
  const [activeReviewIndex, setActiveReviewIndex] = useState(0);

  // Review state: { [originalIndex]: { resolved, chosen, skipped } }
  const [reviewState, setReviewState] = useState(() => {
    const initial = {};
    (resolvedMatches ?? []).forEach((match, i) => {
      if (match?.isDuplicate) {
        initial[i] = {
          resolved: true,
          chosen: null,
          skipped: true,
          isDuplicate: true,
        };
      }
    });
    return initial;
  });

  // Partition matches into ready, review, and missing buckets
  const { readyItems, reviewItems, missingItems } = useMemo(() => {
    const ready = [];
    const review = [];
    const missing = [];
    
    (resolvedMatches ?? []).forEach((match, i) => {
      if (!match) return;
      const item = { match, originalIndex: i };
      if (match.status === 'auto') {
        ready.push(item);
      } else if (match.status === 'review') {
        review.push(item);
      } else {
        missing.push(item);
      }
    });

    // Sort ambiguous review items by confidence score ascending (lowest score first = floats to top)
    review.sort((a, b) => {
      const scoreA = a.match.topCandidates?.[0]?.score?.final ?? (a.match.allCandidates?.[0]?.score?.final ?? 0);
      const scoreB = b.match.topCandidates?.[0]?.score?.final ?? (b.match.allCandidates?.[0]?.score?.final ?? 0);
      return scoreA - scoreB;
    });

    return { readyItems: ready, reviewItems: review, missingItems: missing };
  }, [resolvedMatches]);

  // Global keydown listener for arrow navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Avoid navigating if user is actively searching manually
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (activeReviewIndex > 0) {
          setActiveReviewIndex((prev) => prev - 1);
        }
      } else if (e.key === 'ArrowRight') {
        if (activeReviewIndex < reviewItems.length - 1) {
          setActiveReviewIndex((prev) => prev + 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeReviewIndex, reviewItems.length]);

  const handleSelectCandidate = useCallback((originalIndex, candidate) => {
    setReviewState((prev) => {
      if (candidate === null) {
        const next = { ...prev };
        delete next[originalIndex];
        return next;
      }
      return {
        ...prev,
        [originalIndex]: {
          resolved: true,
          chosen: candidate,
          skipped: false,
        },
      };
    });
  }, []);

  const handleSelectSkip = useCallback((originalIndex) => {
    setReviewState((prev) => {
      if (prev[originalIndex]?.skipped) {
        const next = { ...prev };
        delete next[originalIndex];
        return next;
      }
      return {
        ...prev,
        [originalIndex]: {
          resolved: true,
          chosen: null,
          skipped: true,
        },
      };
    });
  }, []);

  const handleSelectAllHighest = useCallback(() => {
    setReviewState((prev) => {
      const next = { ...prev };
      reviewItems.forEach(({ match, originalIndex }) => {
        // Skip duplicate or already skipped items
        const isSkippedOrDuplicate = prev[originalIndex]?.skipped || match.isDuplicate;
        if (isSkippedOrDuplicate) return;

        const options = match.topCandidates?.length
          ? match.topCandidates
          : (match.allCandidates ?? []).slice(0, 3);
        if (options && options.length > 0) {
          next[originalIndex] = {
            resolved: true,
            chosen: options[0],
            skipped: false,
          };
        }
      });
      return next;
    });
  }, [reviewItems]);


  const reviewPendingCount = reviewItems.filter(
    ({ originalIndex }) => !reviewState[originalIndex]?.resolved
  ).length;

  // Compile final tracks with selections applied
  const resolvedForCommit = useMemo(() => {
    return (resolvedMatches ?? []).map((match, i) => {
      if (!match) return null;
      const rs = reviewState[i];
      if (rs !== undefined) {
        if (rs.resolved) {
          if (rs.chosen) {
            if (match.status === 'review') {
              return {
                ...match,
                status: 'resolved-by-review',
                chosen: rs.chosen,
                resolutionMethod: 'batch-review-pick',
              };
            }
            return { ...match, status: 'auto', chosen: rs.chosen, userPicked: true };
          }
          if (rs.skipped) {
            return {
              ...match,
              status: 'skipped',
              chosen: match.chosen,
              resolutionMethod: match.status === 'review' ? 'batch-review-skip' : undefined,
            };
          }
        }
      }
      return match;
    });
  }, [resolvedMatches, reviewState]);

  const skippedCount = useMemo(() => {
    return resolvedForCommit.filter((m) => m && m.status === 'skipped').length;
  }, [resolvedForCommit]);

  function handleConfirm() {
    onConfirm?.(resolvedForCommit);
  }

  // Count active ready/resolved tracks
  const finalReadyCount = useMemo(() => {
    return resolvedForCommit.filter(
      (m) => m && (m.status === 'auto' || m.status === 'resolved-by-review')
    ).length;
  }, [resolvedForCommit]);

  return (
    <div className="drp">
      {/* Sticky top progress/action bar */}
      <SummaryStickyBar
        readyCount={finalReadyCount}
        reviewPendingCount={reviewPendingCount}
        missingCount={missingItems.length}
        skippedCount={skippedCount}
        totalReviews={reviewItems.length}
        onConfirm={handleConfirm}
        onSelectAllHighest={handleSelectAllHighest}
        hasPlaylist={hasPlaylist}
        playlistName={playlistName}
      />

      {/* Ambiguous candidates picking wizard */}
      <ReviewTrackSection
        items={reviewItems}
        activeReviewIndex={activeReviewIndex}
        setActiveReviewIndex={setActiveReviewIndex}
        reviewState={reviewState}
        onSelectCandidate={handleSelectCandidate}
        onSelectSkip={handleSelectSkip}
        onManualSearch={onManualSearch}
        exactTrackIds={exactTrackIds}
        nearDuplicateTrackIds={nearDuplicateTrackIds}
      />

      {/* Auto-resolved tracks collapsed list */}
      <AutoMatchedSection
        items={readyItems}
        reviewState={reviewState}
        onReviewChange={handleSelectCandidate}
        onReviewSkip={handleSelectSkip}
        exactTrackIds={exactTrackIds}
        nearDuplicateTrackIds={nearDuplicateTrackIds}
      />

      {/* Bottom Not Found Banner */}
      {missingItems.length > 0 && !dismissMissingBanner && (
        <div className="drp-missing-banner">
          <div className="drp-missing-banner__content">
            <span className="drp-missing-banner__text" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" className="bi bi-exclamation-triangle-fill" viewBox="0 0 16 16" style={{ color: 'var(--warning)', flexShrink: 0 }}>
                <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/>
              </svg>
              <span><strong>{missingItems.length}</strong> track{missingItems.length !== 1 ? 's' : ''} could not be matched on Spotify.</span>
            </span>
            <button
              type="button"
              className="drp-missing-banner__copy-btn"
              onClick={() => setShowMissingModal(true)}
            >
              View list
            </button>
          </div>
          <button
            type="button"
            className="drp-missing-banner__dismiss-btn"
            onClick={() => setDismissMissingBanner(true)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Custom Modal for Missing Tracks */}
      {showMissingModal && (
        <div className="drp-modal-overlay" onClick={() => setShowMissingModal(false)}>
          <div className="drp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="drp-modal-header">
              <h3 className="drp-modal-title">Missing Tracks</h3>
              <button
                type="button"
                className="drp-modal-close-btn"
                onClick={() => setShowMissingModal(false)}
              >
                &times;
              </button>
            </div>
            <div className="drp-modal-body">
              <p className="drp-modal-text">
                The following {missingItems.length} track{missingItems.length !== 1 ? 's' : ''} could not be matched on Spotify:
              </p>
              <div className="drp-modal-list">
                {missingItems.map(({ match }, idx) => (
                  <div key={idx} className="drp-modal-list-item">
                    <span className="drp-modal-item-num">{idx + 1}.</span>
                    <div className="drp-modal-item-info">
                      <span className="drp-modal-item-title">{match.parsedSong.title}</span>
                      {match.parsedSong.artist && (
                        <span className="drp-modal-item-artist">by {match.parsedSong.artist}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="drp-modal-footer">
              {copiedMessage && <span className="drp-modal-copied-toast">{copiedMessage}</span>}
              <button
                type="button"
                className="drp-modal-btn drp-modal-btn--secondary"
                onClick={() => {
                  const text = missingItems.map(({ match }) => {
                    return `${match.parsedSong.title}${match.parsedSong.artist ? ` - ${match.parsedSong.artist}` : ''}`;
                  }).join('\n');
                  navigator.clipboard.writeText(text);
                  setCopiedMessage('Copied to clipboard!');
                  setTimeout(() => setCopiedMessage(''), 2000);
                }}
              >
                Copy list
              </button>
              <button
                type="button"
                className="drp-modal-btn drp-modal-btn--primary"
                onClick={() => setShowMissingModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}