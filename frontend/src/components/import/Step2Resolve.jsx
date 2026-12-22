import './Step2Resolve.css';
import SearchProgressCard from './resolve/SearchProgressCard.jsx';
import MatchStatusGrid from './resolve/MatchStatusGrid.jsx';
import ImportSettingsCard from './resolve/ImportSettingsCard.jsx';
import ExtractedSongsPanel from './resolve/ExtractedSongsPanel.jsx';

/** Check the extracted songs, search Spotify, choose the target playlist. */
export default function Step2Resolve({ pipeline }) {
  const { songs, results, searchState, pendingCount } = pipeline;

  return (
    <div className="step2">
      <SearchProgressCard
        state={searchState}
        total={songs.length}
        pendingCount={pendingCount}
        failedCount={pipeline.failedCount}
        retryNotice={pipeline.retryNotice}
        error={pipeline.searchError}
        onSearch={pipeline.search}
        onCancel={pipeline.cancelSearch}
      />

      {results.some(Boolean) && <MatchStatusGrid results={results} />}

      {searchState === 'done' && <ImportSettingsCard pipeline={pipeline} />}

      <ExtractedSongsPanel
        songs={songs}
        results={results}
        busy={searchState === 'running' || pipeline.checkingDuplicates}
        onEdit={pipeline.editSong}
        defaultOpen={!results.some(Boolean)}
      />
    </div>
  );
}
