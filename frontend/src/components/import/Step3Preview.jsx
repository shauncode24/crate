import DryRunPreview from '../dryRunPreview.jsx';
import PlaylistNamingCard from './review/PlaylistNamingCard.jsx';
import './Step3Preview.css';

/**
 * Step3Preview — dry-run preview + AI naming panel.
 */
export default function Step3Preview({
  pendingMatches,
  resolveResults,
  selectedPlaylistId,
  playlistName,
  suggestedName,
  suggestedDesc,
  exactTrackIds,
  nearDuplicateTrackIds,
  onManualSearch,
  onConfirmAll,
  onFinalizeImport,
  setSuggestedName,
  setSuggestedDesc,
  setPendingMatches,
}) {
  if (pendingMatches) {
    return (
      <PlaylistNamingCard
        suggestedName={suggestedName}
        suggestedDesc={suggestedDesc}
        selectedPlaylistId={selectedPlaylistId}
        onNameChange={setSuggestedName}
        onDescChange={setSuggestedDesc}
        onBack={() => setPendingMatches(null)}
        onFinalize={() => {
          onFinalizeImport(pendingMatches);
          setPendingMatches(null);
        }}
      />
    );
  }


  return (
    <DryRunPreview
      resolvedMatches={resolveResults}
      onConfirm={onConfirmAll}
      onManualSearch={onManualSearch}
      exactTrackIds={exactTrackIds}
      nearDuplicateTrackIds={nearDuplicateTrackIds}
      playlistName={playlistName}
    />
  );
}
