import { memo, useState } from 'react';
import { plural } from '../../../lib/format.js';

const STATUS = {
  auto: 'Ready',
  review: 'Needs review',
  notfound: 'Not found',
  error: 'Search failed',
};

function SongForm({ song, submitLabel, onSubmit, onCancel }) {
  const [title, setTitle] = useState(song?.title ?? '');
  const [artist, setArtist] = useState(song?.artist ?? '');

  return (
    <form
      className="song-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        onSubmit({ title: title.trim(), artist: artist.trim() || null });
        setTitle('');
        setArtist('');
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel?.(); }}
    >
      <input className="resolve-input" aria-label="Title" placeholder="Title" value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} autoFocus={Boolean(song)} />
      <input className="resolve-input" aria-label="Artist" placeholder="Artist (optional)" value={artist} maxLength={500} onChange={(e) => setArtist(e.target.value)} />
      <button type="submit" className="song-row__btn song-row__btn--strong" disabled={!title.trim()}>{submitLabel}</button>
      {onCancel && <button type="button" className="song-row__btn" onClick={onCancel}>Cancel</button>}
    </form>
  );
}

// Memoised: a list can be a thousand rows, and results arrive one at a time.
const SongRow = memo(function SongRow({ song, index, status, busy, onEdit }) {
  const [editing, setEditing] = useState(false);

  if (editing && !busy) {
    return (
      <li className="song-row">
        <SongForm
          song={song}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={(next) => {
            setEditing(false);
            if (next.title !== song.title || next.artist !== song.artist) onEdit(index, next);
          }}
        />
      </li>
    );
  }

  return (
    <li className="song-row">
      <span className="song-row__num">{index + 1}</span>
      <span className="song-row__text">
        <span className="song-row__title">{song.title}</span>
        <span className="song-row__artist">{song.artist || 'No artist given'}</span>
      </span>
      {status && <span className={`song-row__status song-row__status--${status}`}>{STATUS[status]}</span>}
      <span className="song-row__actions">
        <button type="button" className="song-row__btn" disabled={busy} aria-label={`Edit ${song.title}`} onClick={() => setEditing(true)}>Edit</button>
        <button type="button" className="song-row__btn" disabled={busy} aria-label={`Remove ${song.title}`} onClick={() => onEdit(index, null)}>Remove</button>
      </span>
    </li>
  );
});

/** The list of songs: correct, remove or add before (or after) searching. */
export default function ExtractedSongsPanel({ songs, results, busy, onEdit, defaultOpen }) {
  // null = follow the default: open before the search, closed once it starts.
  const [choice, setChoice] = useState(null);
  const isOpen = choice ?? defaultOpen;

  return (
    <section className={`resolve-card resolve-songs-panel ${isOpen ? 'resolve-songs-panel--open' : ''}`}>
      <button type="button" className="resolve-songs-panel__header" aria-expanded={isOpen} onClick={() => setChoice(!isOpen)}>
        <svg className="resolve-songs-panel__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <polyline points="9 18 15 12 9 6" />
        </svg>
        <span className="resolve-songs-panel__label">Your songs</span>
        <span className="resolve-songs-panel__count">{plural(songs.length, 'song')}</span>
      </button>

      {isOpen && (
        <div className="resolve-songs-panel__content">
          <ul className="song-list">
            {songs.map((song, i) => (
              <SongRow
                key={`${i}:${song.title}:${song.artist}`}
                song={song}
                index={i}
                status={results[i]?.status}
                busy={busy}
                onEdit={onEdit}
              />
            ))}
          </ul>
          {!busy && (
            <div className="song-list__add">
              <SongForm submitLabel="Add song" onSubmit={(song) => onEdit(songs.length, song)} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
