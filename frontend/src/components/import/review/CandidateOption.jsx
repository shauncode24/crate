import { artistsOf, formatDuration, formatScore, isWeakScore } from '../../../lib/format.js';
import TrackThumb from '../../ui/TrackThumb.jsx';

export function DuplicateNote({ children }) {
  return (
    <span className="review-dup-note">
      <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2" />
      </svg>
      {children}
    </span>
  );
}

/** One selectable Spotify track. */
export default function CandidateOption({ candidate, isSelected, duplicateNote, onSelect }) {
  const details = [
    candidate.album && `${candidate.album}${candidate.releaseYear ? ` (${candidate.releaseYear})` : ''}`,
    formatDuration(candidate.durationMs),
  ].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      className={`review-option-card ${isSelected ? 'review-option-card--selected' : ''}`}
      aria-pressed={isSelected}
      onClick={() => onSelect(candidate)}
    >
      <span className="review-option-card__radio-wrapper" aria-hidden="true">
        <span className="review-option-card__radio-custom">
          {isSelected && <span className="review-option-card__radio-dot" />}
        </span>
      </span>

      <TrackThumb url={candidate.imageUrl} className="review-thumb--small" />

      <span className="review-option-card__info">
        <span className="review-option-card__title">{candidate.title}</span>
        <span className="review-option-card__artist">{artistsOf(candidate)}</span>
        {details && <span className="review-option-card__album">{details}</span>}
        {duplicateNote && <DuplicateNote>{duplicateNote}</DuplicateNote>}
      </span>

      <span className={`review-option-card__score ${isWeakScore(candidate.score) ? 'review-score--weak' : ''}`} title="Match confidence">{formatScore(candidate.score)}</span>
    </button>
  );
}
