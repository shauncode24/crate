import { useState } from 'react';
import './ListenButton.css';

/** Toggles Spotify's embedded player, so a match can be checked by ear. */
export default function ListenButton({ track }) {
  // Remember which track is open: the player closes when the track changes.
  const [openId, setOpenId] = useState(null);
  if (!track?.id) return null;
  const isOpen = openId === track.id;

  return (
    <div className="listen">
      <button
        type="button"
        className="listen__btn"
        aria-expanded={isOpen}
        onClick={() => setOpenId(isOpen ? null : track.id)}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {isOpen ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M7 4v16l13-8z" />}
        </svg>
        {isOpen ? 'Close player' : 'Listen'}
      </button>
      {isOpen && (
        <iframe
          className="listen__player"
          title={`Spotify player: ${track.title}`}
          src={`https://open.spotify.com/embed/track/${track.id}`}
          height="80"
          allow="autoplay; clipboard-write; encrypted-media"
          loading="lazy"
        />
      )}
    </div>
  );
}
