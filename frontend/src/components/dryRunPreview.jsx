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
      <div className="drp-confirmed__icon">🎵</div>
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

  const skippedCount = useMemo(() => {
    return reviewItems.filter(({ originalIndex }) => reviewState[originalIndex]?.skipped).length;
  }, [reviewItems, reviewState]);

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
              chosen: null,
              resolutionMethod: match.status === 'review' ? 'batch-review-skip' : undefined,
            };
          }
        }
      }
      return match;
    });
  }, [resolvedMatches, reviewState]);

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
        exactTrackIds={exactTrackIds}
        nearDuplicateTrackIds={nearDuplicateTrackIds}
      />

      {/* Bottom Not Found Banner */}
      {missingItems.length > 0 && !dismissMissingBanner && (
        <div className="drp-missing-banner">
          <div className="drp-missing-banner__content">
            <span className="drp-missing-banner__text">
              ⚠️ <strong>{missingItems.length}</strong> track{missingItems.length !== 1 ? 's' : ''} could not be matched on Spotify.
            </span>
            <button
              type="button"
              className="drp-missing-banner__copy-btn"
              onClick={() => {
                const text = missingItems.map(({ match }) => {
                  return `${match.parsedSong.title}${match.parsedSong.artist ? ` - ${match.parsedSong.artist}` : ''}`;
                }).join('\n');
                navigator.clipboard.writeText(text);
                alert('Copied missing tracks list to clipboard!');
              }}
            >
              Copy list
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
    </div>
  );
}