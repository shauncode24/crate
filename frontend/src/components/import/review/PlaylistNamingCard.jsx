import { plural } from '../../../lib/format.js';

/** Last stop before writing: name a new playlist, or confirm an existing one. */
export default function PlaylistNamingCard({
  suggestedName,
  suggestedDesc,
  existingName,
  trackCount,
  onNameChange,
  onDescChange,
  onBack,
  onFinalize,
}) {
  const songs = plural(trackCount, 'song');

  return (
    <section className="step3-naming">
      <form className="step3-naming__card" onSubmit={(e) => { e.preventDefault(); onFinalize(); }}>
        <h1 className="step3-naming__title">{existingName ? 'Ready to import' : 'Name your playlist'}</h1>
        <p className="step3-naming__subtitle">
          {existingName
            ? <>{songs} will be added to the end of <strong>{existingName}</strong>.</>
            : `A new playlist with ${songs}.${suggestedName ? ' The name is a suggestion: change it if you like.' : ''}`}
        </p>

        {!existingName && (
          <div className="step3-naming__fields">
            <div className="step3-naming__field">
              <label className="step3-naming__label" htmlFor="playlist-name-input">Playlist Name</label>
              <input
                id="playlist-name-input"
                type="text"
                className="step3-naming__input step3-naming__input--name"
                value={suggestedName}
                onChange={(e) => onNameChange(e.target.value)}
                placeholder="E.g. Late Night Focus"
                maxLength={100}
                autoFocus
              />
            </div>

            <div className="step3-naming__field">
              <label className="step3-naming__label" htmlFor="playlist-desc-input">Description</label>
              <textarea
                id="playlist-desc-input"
                className="step3-naming__input step3-naming__input--desc"
                value={suggestedDesc}
                // Spotify rejects line breaks in descriptions.
                onChange={(e) => onDescChange(e.target.value.replace(/\n/g, ' '))}
                placeholder="E.g. Ambient and electronic tracks for long evenings."
                maxLength={300}
                rows={3}
              />
            </div>
          </div>
        )}

        <div className="step3-naming__actions">
          <button type="button" className="step3-naming__back" onClick={onBack}>Back to review</button>
          <button type="submit" className="step3-naming__finalize">
            {existingName ? `Add ${songs}` : 'Create playlist'}
          </button>
        </div>
      </form>
    </section>
  );
}
