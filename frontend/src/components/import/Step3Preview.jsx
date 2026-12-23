import DryRunPreview from './review/DryRunPreview.jsx';
import PlaylistNamingCard from './review/PlaylistNamingCard.jsx';
import './Step3Preview.css';

/** Review the matches, then name the playlist (or confirm the existing one). */
export default function Step3Preview({ pipeline }) {
  if (!pipeline.naming) return <DryRunPreview pipeline={pipeline} />;

  return (
    <PlaylistNamingCard
      suggestedName={pipeline.suggestedName}
      suggestedDesc={pipeline.suggestedDesc}
      existingName={pipeline.playlistId ? pipeline.playlistName : null}
      trackCount={pipeline.plan.filter((p) => p.action === 'add').length}
      onNameChange={(suggestedName) => pipeline.patch({ suggestedName })}
      onDescChange={(suggestedDesc) => pipeline.patch({ suggestedDesc })}
      onBack={() => pipeline.patch({ naming: false })}
      onFinalize={pipeline.commit}
    />
  );
}
