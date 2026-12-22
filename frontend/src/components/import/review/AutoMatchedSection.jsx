import { memo, useState } from 'react';
import { artistsOf, plural } from '../../../lib/format.js';
import { duplicateNoteFor } from '../../../lib/review.js';
import TrackThumb from '../../ui/TrackThumb.jsx';
import CandidateOption, { DuplicateNote } from './CandidateOption.jsx';
import MatchDetailsModal from './MatchDetailsModal.jsx';

// Memoised: one decision must not re-render a thousand rows.
const AutoTrackItem = memo(function AutoTrackItem({
  match, originalIndex, decision, onDecide, exactTrackIds, nearDuplicateTrackIds, onShowInfo,
}) {
  const [expanded, setExpanded] = useState(false);
  const isSkipped = Boolean(decision?.skipped);
  const isChanged = Boolean(decision?.chosen) && decision.chosen.id !== match.chosen.id;
  const track = decision?.chosen ?? match.chosen;
  const candidates = match.allCandidates ?? [];
  const note = isChanged ? duplicateNoteFor(track, exactTrackIds, nearDuplicateTrackIds) : match.duplicateNote;

  const actions = [];
  if (candidates.length > 1) actions.push([expanded ? 'Close' : 'Change', () => setExpanded(!expanded)]);
  if (decision?.isDuplicate) actions.push(['Include anyway', () => onDecide(originalIndex, { chosen: match.chosen, forced: true })]);
  else if (decision) actions.push(['Undo', () => onDecide(originalIndex, decision.forced ? { skipped: true, isDuplicate: true } : null)]);
  else actions.push(['Skip', () => onDecide(originalIndex, { skipped: true })]);

  return (
    <li className={`auto-track-item ${isSkipped ? 'auto-track-item--skipped' : ''}`}>
      <div className="auto-track-item__main">
        <span className="auto-track-item__num">{originalIndex + 1}</span>
        <TrackThumb url={track.imageUrl} className="review-thumb--small" />
        <div className="auto-track-item__info">
          <span className="auto-track-item__title">
            {track.title}
            {isChanged && <span className="auto-track-item__badge auto-track-item__badge--override">Changed</span>}
            {isSkipped && <span className="auto-track-item__badge auto-track-item__badge--skipped">Skipped</span>}
          </span>
          <span className="auto-track-item__artist">{artistsOf(track)}</span>
          {note && <DuplicateNote>{note}</DuplicateNote>}
        </div>

        <div className="auto-track-item__actions">
          <button type="button" className="auto-track-item__info-btn" onClick={() => onShowInfo({ match, track })} aria-label={`Match details for ${track.title}`}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16" />
              <path d="m8.93 6.588-2.29.287-.082.38.45.083c.294.07.352.176.288.469l-.738 3.468c-.194.897.105 1.319.808 1.319.545 0 1.178-.252 1.465-.598l.088-.416c-.2.176-.492.246-.686.246-.275 0-.375-.193-.304-.533zM9 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0" />
            </svg>
          </button>
          {actions.map(([label, onClick]) => (
            <button key={label} type="button" className="auto-track-item__action-btn" aria-label={`${label}: ${track.title}`} onClick={onClick}>{label}</button>
          ))}
        </div>
      </div>

      {expanded && (
        <div className="auto-track-item__expansion">
          <div className="review-alternates-list">
            {candidates.slice(0, 5).map((c) => (
              <CandidateOption
                key={c.id}
                candidate={c}
                isSelected={!isSkipped && c.id === track.id}
                duplicateNote={duplicateNoteFor(c, exactTrackIds, nearDuplicateTrackIds)}
                onSelect={(chosen) => {
                  const wasDuplicate = decision?.isDuplicate || decision?.forced;
                  if (chosen.id !== match.chosen.id) onDecide(originalIndex, { chosen });
                  else onDecide(originalIndex, wasDuplicate ? { chosen, forced: true } : null);
                  setExpanded(false);
                }}
              />
            ))}
          </div>
        </div>
      )}
    </li>
  );
});

/** Confident matches: collapsed, because most need no attention. */
export default function AutoMatchedSection({ items, reviewState, defaultOpen, ...shared }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [info, setInfo] = useState(null);

  if (items.length === 0) return null;
  const activeCount = items.filter(({ originalIndex }) => !reviewState[originalIndex]?.skipped).length;

  return (
    <section className={`collapsible-section collapsible-section--auto ${isOpen ? 'collapsible-section--open' : ''}`}>
      <button type="button" className="collapsible-section__header" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <span className="collapsible-section__title-group">
          <span className="collapsible-section__icon-wrapper" aria-hidden="true">
            <svg className="collapsible-section__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <span className="collapsible-section__title">{plural(items.length, 'song')} matched automatically</span>
          {activeCount < items.length && (
            <span className="collapsible-section__badge">{items.length - activeCount} skipped</span>
          )}
        </span>
        <span className="collapsible-section__edit-btn">{isOpen ? 'Hide' : 'Show'}</span>
      </button>

      {isOpen && (
        <div className="collapsible-section__body">
          <ul className="auto-tracks-list">
            {items.map(({ match, originalIndex }) => (
              <AutoTrackItem
                key={originalIndex}
                match={match}
                originalIndex={originalIndex}
                decision={reviewState[originalIndex]}
                onShowInfo={setInfo}
                {...shared}
              />
            ))}
          </ul>
        </div>
      )}

      {info && <MatchDetailsModal {...info} onClose={() => setInfo(null)} />}
    </section>
  );
}
