import { useState } from 'react';
import { artistsOf, plural, songLabel } from '../../../lib/format.js';
import { duplicateNoteFor } from '../../../lib/review.js';
import TrackThumb from '../../ui/TrackThumb.jsx';
import CandidateOption from './CandidateOption.jsx';
import ManualSearch from './ManualSearch.jsx';

function MissingTrack({ match, index, decision, onDecide, onManualSearch, exactTrackIds, nearDuplicateTrackIds }) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(null);
  const { parsedSong } = match;
  // Weak matches that were not good enough to suggest are still worth showing here.
  const options = found ?? match.allCandidates ?? [];

  if (decision?.chosen) {
    return (
      <li className="missing-track">
        <div className="missing-track__row">
          <TrackThumb url={decision.chosen.imageUrl} className="review-thumb--small" />
          <span className="missing-track__text">
            <span className="missing-track__title">{decision.chosen.title}</span>
            <span className="missing-track__sub">{artistsOf(decision.chosen)}, for "{parsedSong.title}"</span>
          </span>
          <button type="button" className="auto-track-item__action-btn" onClick={() => onDecide(index, null)}>Undo</button>
        </div>
      </li>
    );
  }

  return (
    <li className="missing-track">
      <div className="missing-track__row">
        <span className="missing-track__text">
          <span className="missing-track__title">{parsedSong.title}</span>
          <span className="missing-track__sub">
            {parsedSong.artist || 'No artist given'}
            {match.status === 'error' && ' · Search failed'}
          </span>
        </span>
        <button type="button" className="auto-track-item__action-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Find it'}
        </button>
      </div>

      {open && (
        <div className="missing-track__finder">
          <ManualSearch
            label={`Search Spotify for ${parsedSong.title}`}
            initialText={songLabel(parsedSong).replace(' - ', ' ')}
            autoFocus
            onSearch={onManualSearch}
            onResults={setFound}
          />
          {options.length > 0 && (
            <div className="review-alternates-list">
              {options.slice(0, 5).map((track) => (
                <CandidateOption
                  key={track.id}
                  candidate={track}
                  isSelected={false}
                  duplicateNote={duplicateNoteFor(track, exactTrackIds, nearDuplicateTrackIds)}
                  onSelect={(chosen) => { setOpen(false); onDecide(index, { chosen }); }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Songs without a match. They are left out unless the user finds them here. */
export default function MissingTracksSection({ items, reviewState, ...shared }) {
  if (items.length === 0) return null;
  const open = items.filter(({ originalIndex }) => !reviewState[originalIndex]).length;

  return (
    <section className="missing-tracks" aria-labelledby="missing-title">
      <h2 id="missing-title" className="missing-tracks__title">
        {open > 0 ? `${plural(open, 'song')} not found` : 'All missing songs found'}
      </h2>
      <p className="missing-tracks__hint">
        {open > 0
          ? 'These are left out of the import. A typo or a missing artist is the usual cause: search for them here to add them.'
          : 'Your picks are included in the import.'}
      </p>
      <ul className="missing-tracks__list">
        {items.map(({ match, originalIndex }) => (
          <MissingTrack key={originalIndex} match={match} index={originalIndex} decision={reviewState[originalIndex]} {...shared} />
        ))}
      </ul>
    </section>
  );
}
