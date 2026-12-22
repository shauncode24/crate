/** Where the songs go, and whether to check for duplicates first. */
export default function ImportSettingsCard({ pipeline }) {
  const {
    playlists, playlistsState, selectedPlaylistId, customPlaylistId, deduplicate, isPublic,
    checkingDuplicates, duplicateError, patch, loadPlaylists, enterPreview,
  } = pipeline;
  const isCustom = selectedPlaylistId === 'custom';
  const isSubmitDisabled = checkingDuplicates || (isCustom && !customPlaylistId.trim());

  return (
    <div className="resolve-card resolve-settings-card">
      <h2 className="resolve-settings-card__title">Import Settings</h2>

      <div className="resolve-settings-card__body">
        {/* Target Playlist Selector */}
        <div className="resolve-field">
          <label className="resolve-field__label" htmlFor="target-playlist-select">
            Target Playlist
          </label>
          
          {playlistsState === 'loading' ? (
            <div className="resolve-field__loading">
              <span className="resolve-spinner spin" />
              <span>Loading playlists from Spotify...</span>
            </div>
          ) : (
            <div className="resolve-field__inputs">
              <div className="resolve-select-wrapper">
                <select
                  id="target-playlist-select"
                  className="resolve-select"
                  value={selectedPlaylistId}
                  onChange={(e) => patch({ selectedPlaylistId: e.target.value })}
                >
                  <option value="">Create a new playlist</option>
                  <option value="custom">Paste a playlist link</option>
                  {playlists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} ({pl.items?.total ?? pl.tracks?.total ?? 0} tracks)
                    </option>
                  ))}
                </select>
                <span className="resolve-select-arrow">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </div>

              {isCustom && (
                <div className="resolve-input-wrapper">
                  <input
                    type="text"
                    aria-label="Playlist link or ID"
                    className="resolve-input"
                    placeholder="Paste Spotify playlist link or ID"
                    value={customPlaylistId}
                    onChange={(e) => patch({ customPlaylistId: e.target.value.trim() })}
                  />
                </div>
              )}

              <p className="resolve-field__help-text">
                {selectedPlaylistId === 'custom'
                  ? 'In Spotify, open the playlist and choose Share, then Copy link. You need to own it or be a collaborator.'
                  : selectedPlaylistId
                  ? 'Matched tracks are added to the end of this playlist.'
                  : 'You can choose its name before anything is saved.'}
              </p>

              {playlistsState === 'error' && (
                <p className="resolve-field__help-text resolve-field__help-text--danger" role="alert">
                  Your playlists could not be loaded.{' '}
                  <button type="button" className="step1__link" onClick={loadPlaylists}>Try again</button>
                </p>
              )}
            </div>
          )}
        </div>

        {/* Deduplicate Checkbox */}
        <div className="resolve-checkbox-field">
          <label className="resolve-checkbox-label">
            <input
              type="checkbox"
              className="resolve-checkbox"
              checked={deduplicate}
              onChange={(e) => patch({ deduplicate: e.target.checked })}
            />
            <span className="resolve-checkbox-custom" />
            <span className="resolve-checkbox-text">Skip duplicates</span>
          </label>
        </div>

        {!selectedPlaylistId && (
          <div className="resolve-checkbox-field">
            <label className="resolve-checkbox-label">
              <input
                type="checkbox"
                className="resolve-checkbox"
                checked={isPublic}
                onChange={(e) => patch({ isPublic: e.target.checked })}
              />
              <span className="resolve-checkbox-custom" />
              <span className="resolve-checkbox-text">Show the new playlist on my profile</span>
            </label>
          </div>
        )}

        {duplicateError && (
          <p className="resolve-field__help-text resolve-field__help-text--danger" role="alert">
            {duplicateError}
          </p>
        )}

        {/* Action Button */}
        <div className="resolve-settings-card__actions">
          <button
            type="button"
            className="resolve-btn resolve-btn--submit"
            onClick={enterPreview}
            disabled={isSubmitDisabled}
          >
            {checkingDuplicates ? (
              <>
                <span className="resolve-spinner spin resolve-spinner--light" />
                Checking duplicates...
              </>
            ) : (
              'Review matches'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
