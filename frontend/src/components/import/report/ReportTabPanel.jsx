import { useState } from 'react';
import { artistsOf, formatDuration } from '../../../lib/format.js';
import TrackThumb from '../../ui/TrackThumb.jsx';

// Presentational subcomponent: Single Track Row
function TrackItemRow({ item, isDanger = false }) {
  return (
    <li className={`panel-track-row ${isDanger ? 'panel-track-row--danger' : ''}`}>
      <TrackThumb url={item.imageUrl} className="panel-track-thumb" />
      <div className="panel-track-row__info">
        <div className="panel-track-row__header">
          <strong className="panel-track-row__title">{item.title}</strong>
          {item.confidence != null && (
            <span className={`panel-track-row__badge panel-track-row__badge--${item.confidence >= 90 ? 'hi' : item.confidence >= 70 ? 'mid' : 'lo'}`}>
              {item.confidence}% Match
            </span>
          )}
        </div>
        
        <span className="panel-track-row__artists">
          {artistsOf(item)}
        </span>
        
        {item.album && (
          <span className="panel-track-row__album">
            {item.album}{item.releaseYear ? ` (${item.releaseYear})` : ''}
            {item.durationMs ? ` · ${formatDuration(item.durationMs)}` : ''}
          </span>
        )}

        {item.matchedWith && (
          <div className="panel-track-row__skipped-note">
            {item.matchedWith}
          </div>
        )}

        {item.error && (
          <div className="panel-track-row__error-note">
            {item.error}
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * ReportTabPanel
 * What happened to every song, by outcome.
 */
export default function ReportTabPanel({ report, onRetry }) {
  const [activeTab, setActiveTab] = useState(() => (report.counts.added === 0 && report.counts.failed > 0 ? 'failed' : 'added'));
  const [copied, setCopied] = useState(false);

  const { added = [], skippedDuplicate = [], notFound = [], failed = [], counts } = report;

  async function handleCopyNotFound() {
    try {
      await navigator.clipboard.writeText(notFound.map((song) => song.rawText).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the list is on screen */ }
  }

  const TABS = [
    { key: 'added', label: 'Added', count: counts.added },
    { key: 'skipped', label: 'Skipped', count: counts.skippedDuplicate },
    { key: 'notFound', label: 'Not found', count: counts.notFound },
    { key: 'failed', label: 'Failed', count: counts.failed },
  ];

  return (
    <div className="rpt-panel">
      <div className="rpt-panel__tabs-header">
        <div className="rpt-panel__tabs" role="tablist" aria-label="Import results">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className={`rpt-panel__tab-btn ${activeTab === tab.key ? 'rpt-panel__tab-btn--active' : ''}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
      </div>

        <div className="rpt-panel__content" role="tabpanel">
          {/* ADDED TAB */}
          {activeTab === 'added' && (
            <div className="tab-pane">
              {added.length === 0 ? (
                <p className="tab-pane__empty-state">No songs were added.</p>
              ) : (
                <ul className="tab-pane__track-list">
                  {added.map((item, idx) => (
                    <TrackItemRow key={idx} item={item} />
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* SKIPPED TAB */}
          {activeTab === 'skipped' && (
            <div className="tab-pane">
              {skippedDuplicate.length === 0 ? (
                <p className="tab-pane__empty-state">No songs were skipped.</p>
              ) : (
                <ul className="tab-pane__track-list">
                  {skippedDuplicate.map((item, idx) => (
                    <TrackItemRow key={idx} item={item} />
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* NOT FOUND TAB */}
          {activeTab === 'notFound' && (
            <div className="tab-pane">
              <div className="tab-pane__action-header">
                {notFound.length > 0 && (
                  <button 
                    type="button" 
                    className="tab-pane__copy-btn" 
                    onClick={handleCopyNotFound}
                  >
                    <svg className="tab-pane__copy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    {copied ? 'Copied ✓' : 'Copy list'}
                  </button>
                )}
              </div>

              {notFound.length === 0 ? (
                <p className="tab-pane__empty-state">Every song was found.</p>
              ) : (
                <ul className="tab-pane__raw-list">
                  {notFound.map((item, idx) => (
                    <li key={idx} className="tab-pane__raw-item">
                      {item.rawText}{item.reason !== 'Not found' && <span className="tab-pane__raw-reason"> ({item.reason})</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* FAILED TAB */}
          {activeTab === 'failed' && (
            <div className="tab-pane">
              {failed.length === 0 ? (
                <p className="tab-pane__empty-state">Nothing failed.</p>
              ) : (
                <div className="tab-pane__failures">
                  <p className="tab-pane__warning-note">
                    Spotify did not accept these songs.
                  </p>
                  <ul className="tab-pane__track-list">
                    {failed.map((item, idx) => (
                      <TrackItemRow key={idx} item={item} isDanger={true} />
                    ))}
                  </ul>
                  <button 
                    type="button" 
                    className="tab-pane__retry-btn" 
                    onClick={onRetry}
                  >
                    Retry failed songs
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
    </div>
  );
}
