import React from 'react';

// Duration formatter helper
function ms(durationMs) {
  if (!durationMs) return '';
  const m = Math.floor(durationMs / 60000);
  const s = String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0');
  return `${m}:${s}`;
}

/**
 * MatchDetailsModal
 * Renders a comparison table, score breakdown, and Spotify metadata for a track match.
 */
export default function MatchDetailsModal({ match, track, onClose }) {
  if (!match || !track) return null;

  return (
    <div className="drp-modal-overlay" onClick={onClose}>
      <div className="drp-modal-card drp-info-modal" onClick={(e) => e.stopPropagation()}>
        <div className="drp-modal-header">
          <h3 className="drp-modal-title">Track Match Details</h3>
          <button
            type="button"
            className="drp-modal-close-btn"
            onClick={onClose}
          >
            &times;
          </button>
        </div>
        
        <div className="drp-modal-body drp-info-modal__body">
          {/* Song image and core info */}
          <div className="drp-info-modal__hero">
            <img
              src={track.imageUrl || 'https://via.placeholder.com/150'}
              className="drp-info-modal__img"
              alt="Album cover"
            />
            <div className="drp-info-modal__hero-details">
              <h4 className="drp-info-modal__song-title">
                {track.title}
                {track.explicit && <span className="drp-info-modal__explicit-badge">EXPLICIT</span>}
              </h4>
              <p className="drp-info-modal__song-artist">by {track.artists || track.artist || 'Unknown Artist'}</p>
              <p className="drp-info-modal__song-album">Album: {track.album || 'Unknown'}</p>
            </div>
          </div>

          {/* Metadata Comparison table */}
          <div className="drp-info-modal__section">
            <h5 className="drp-info-modal__section-title">Query Comparison</h5>
            <div className="drp-compare-table">
              <div className="drp-compare-header">
                <span>Field</span>
                <span>Searched Query</span>
                <span>Spotify Match</span>
              </div>
              <div className="drp-compare-row">
                <span className="drp-compare-label">Title</span>
                <span className="drp-compare-val drp-compare-val--query">{match.parsedSong.title}</span>
                <span className="drp-compare-val drp-compare-val--match">{track.title}</span>
              </div>
              <div className="drp-compare-row">
                <span className="drp-compare-label">Artist</span>
                <span className="drp-compare-val drp-compare-val--query">{match.parsedSong.artist || '—'}</span>
                <span className="drp-compare-val drp-compare-val--match">{track.artists || track.artist || 'Unknown'}</span>
              </div>
            </div>
          </div>

          {/* Match Score Breakdown */}
          <div className="drp-info-modal__section">
            <h5 className="drp-info-modal__section-title">Score Breakdown</h5>
            <div className="drp-score-breakdown">
              {/* Final Score Badge */}
              <div className="drp-score-final-badge">
                <span className="drp-score-final-lbl">Match Score</span>
                <span className="drp-score-final-val">{Math.round((track.score?.final ?? 0) * 100)}%</span>
              </div>
              
              {/* Progress bars */}
              <div className="drp-score-bars">
                <div className="drp-score-bar-item">
                  <div className="drp-score-bar-labels">
                    <span>Title Similarity (60% weight)</span>
                    <span>{Math.round((track.score?.title ?? 0) * 100)}%</span>
                  </div>
                  <div className="drp-score-bar-track">
                    <div
                      className="drp-score-bar-fill drp-score-bar-fill--title"
                      style={{ width: `${(track.score?.title ?? 0) * 100}%` }}
                    />
                  </div>
                </div>

                <div className="drp-score-bar-item">
                  <div className="drp-score-bar-labels">
                    <span>Artist Similarity (20% weight)</span>
                    <span>{Math.round((track.score?.artist ?? 0) * 100)}%</span>
                  </div>
                  <div className="drp-score-bar-track">
                    <div
                      className="drp-score-bar-fill drp-score-bar-fill--artist"
                      style={{ width: `${(track.score?.artist ?? 0) * 100}%` }}
                    />
                  </div>
                </div>

                <div className="drp-score-bar-item">
                  <div className="drp-score-bar-labels">
                    <span>Popularity Weight (20% weight)</span>
                    <span>{Math.round((track.score?.popularity ?? 0) * 100)}%</span>
                  </div>
                  <div className="drp-score-bar-track">
                    <div
                      className="drp-score-bar-fill drp-score-bar-fill--pop"
                      style={{ width: `${(track.score?.popularity ?? 0) * 100}%` }}
                    />
                  </div>
                </div>

                {track.score?.modifierFactor !== undefined && track.score.modifierFactor < 1 && (
                  <div className="drp-score-bar-item">
                    <div className="drp-score-bar-labels">
                      <span style={{ color: 'var(--danger)' }}>Modifier penalty factor</span>
                      <span style={{ color: 'var(--danger)' }}>×{track.score.modifierFactor}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Additional Metadata */}
          <div className="drp-info-modal__section">
            <h5 className="drp-info-modal__section-title">Additional Metadata</h5>
            <div className="drp-metadata-grid">
              <div className="drp-metadata-item">
                <span className="drp-metadata-lbl">Spotify ID</span>
                <span className="drp-metadata-val code-style">{track.id}</span>
              </div>
              <div className="drp-metadata-item">
                <span className="drp-metadata-lbl">Duration</span>
                <span className="drp-metadata-val">{ms(track.durationMs)}</span>
              </div>
              {track.releaseYear && (
                <div className="drp-metadata-item">
                  <span className="drp-metadata-lbl">Release Year</span>
                  <span className="drp-metadata-val">{track.releaseYear}</span>
                </div>
              )}
              {track.popularity !== undefined && (
                <div className="drp-metadata-item">
                  <span className="drp-metadata-lbl">Popularity index</span>
                  <span className="drp-metadata-val">{track.popularity} / 100</span>
                </div>
              )}
              {track.isrc && (
                <div className="drp-metadata-item">
                  <span className="drp-metadata-lbl">ISRC Code</span>
                  <span className="drp-metadata-val code-style">{track.isrc}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="drp-modal-footer">
          <a
            href={`https://open.spotify.com/track/${track.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="drp-modal-btn drp-modal-btn--secondary"
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <span>Open on Spotify</span>
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
              <path fillRule="evenodd" d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5"/>
              <path fillRule="evenodd" d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0z"/>
            </svg>
          </a>
          <button
            type="button"
            className="drp-modal-btn drp-modal-btn--primary"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
