import { useMemo, useState } from 'react';
import './dryRunPreview.css';
import './import/review/review.css';
import SummaryStickyBar from './import/review/SummaryStickyBar.jsx';
import AutoMatchedSection from './import/review/AutoMatchedSection.jsx';
import MissingTracksSection from './import/review/MissingTracksSection.jsx';
import ReviewTrackSection from './import/review/ReviewTrackSection.jsx';

const topScore = (match) => (match.topCandidates?.[0] ?? match.allCandidates?.[0])?.score?.final ?? 0;

/**
 * The review screen: songs that need a choice, songs that were not found and
 * songs that matched automatically. Decisions live in the pipeline, so they
 * survive going back a step or reloading.
 */
export default function DryRunPreview({ pipeline }) {
  const { results, reviewState, plan, decide } = pipeline;
  const [activeReviewIndex, setActiveReviewIndex] = useState(0);

  const { readyItems, reviewItems, missingItems } = useMemo(() => {
    const items = results.map((match, originalIndex) => ({ match, originalIndex })).filter(({ match }) => match);
    return {
      readyItems: items.filter(({ match }) => match.status === 'auto'),
      // Least certain first.
      reviewItems: items.filter(({ match }) => match.status === 'review').sort((a, b) => topScore(a.match) - topScore(b.match)),
      missingItems: items.filter(({ match }) => match.status !== 'auto' && match.status !== 'review'),
    };
  }, [results]);

  const reviewPendingCount = reviewItems.filter(({ originalIndex }) => !reviewState[originalIndex]).length;
  const count = (action) => plan.filter((p) => p.action === action).length;
  const shared = {
    reviewState,
    onDecide: decide,
    exactTrackIds: pipeline.exactTrackIds,
    nearDuplicateTrackIds: pipeline.nearDuplicateTrackIds,
  };

  return (
    <div className="drp">
      <SummaryStickyBar
        readyCount={count('add')}
        reviewPendingCount={reviewPendingCount}
        missingCount={missingItems.filter(({ originalIndex }) => !reviewState[originalIndex]).length}
        skippedCount={count('skip')}
        totalReviews={reviewItems.length}
        onConfirm={() => pipeline.patch({ naming: true })}
        onSelectAllHighest={pipeline.acceptBestMatches}
        playlistName={pipeline.playlistName}
      />

      {reviewItems.length > 0 && (
        <ReviewTrackSection
          items={reviewItems}
          activeReviewIndex={Math.min(activeReviewIndex, reviewItems.length - 1)}
          setActiveReviewIndex={setActiveReviewIndex}
          onManualSearch={pipeline.manualSearch}
          {...shared}
        />
      )}

      <MissingTracksSection items={missingItems} onManualSearch={pipeline.manualSearch} {...shared} />

      <AutoMatchedSection items={readyItems} defaultOpen={reviewItems.length + missingItems.length === 0} {...shared} />
    </div>
  );
}
