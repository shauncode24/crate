/**
 * importPipeline.jsx — Phase 9: Full import pipeline
 *
 * Sequential flow:
 *   Step 1 — Paste songs, AI extracts them (LLM → [{title, artist}])
 *   Step 2 — Batch resolve against Spotify with rate-limit handling
 *   Step 3 — Dry-run preview: review ambiguous matches, confirm to commit
 *
 * This is the "real" end-to-end experience. The Resolver playground
 * (resolver tab) still exists as a developer scratchpad. This tab is what
 * a real user would see.
 *
 * Props:
 *   isLoggedIn  — from App auth state
 */

import TopNav from './layout/TopNav.jsx';
import StepBreadcrumb from './import/StepBreadcrumb.jsx';
import Step1Input from './import/Step1Input.jsx';
import { useState, useCallback, useEffect } from 'react';
import { extractSongs }          from '../extraction/extract.js';
import { getValidAccessToken }   from '../auth/spotifyAuth.js';
import DryRunPreview             from './dryRunPreview.jsx';
import { resolveSongs, resolveSongsStream, commitToPlaylist, buildImportReport, summarizeRun } from '../api/resolveApi.js';
import './importPipeline.css';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:8000';

async function fetchPlaylistTracks(playlistId, token) {
  let tracks = [];
  let url = `https://api.spotify.com/v1/playlists/${playlistId}/tracks?fields=next,items(track(id,name,artists(name)))&limit=100`;

  while (url) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch playlist tracks: ${res.statusText}`);
    }
    const data = await res.json();
    if (data.items) {
      for (const item of data.items) {
        if (item.track) {
          tracks.push({
            id: item.track.id,
            title: item.track.name,
            artist: item.track.artists?.[0]?.name ?? ''
          });
        }
      }
    }
    url = data.next;
  }
  return tracks;
}

// ── Pipeline step IDs ────────────────────────────────────────────────────────

const STEPS = [
  { id: 'input',   label: 'Paste songs'    },
  { id: 'resolve', label: 'Spotify search' },
  { id: 'preview', label: 'Review & confirm' },
  { id: 'report',  label: 'Import report'  },
];

// ── Step breadcrumb ───────────────────────────────────────────────────────────

function StepNav({ current, done }) {
  const doneSet = new Set(done);
  return (
    <nav className="ip-steps" aria-label="Import steps">
      {STEPS.map((step, i) => {
        const isDone   = doneSet.has(step.id);
        const isActive = step.id === current;
        return (
          <div key={step.id} style={{ display: 'flex', alignItems: 'center' }}>
            {i > 0 && <span className="ip-step-sep" aria-hidden="true">›</span>}
            <div
              className={`ip-step ${isActive ? 'ip-step--active' : ''} ${isDone ? 'ip-step--done' : ''}`}
              aria-current={isActive ? 'step' : undefined}
            >
              <span className="ip-step__num">{isDone ? '✓' : i + 1}</span>
              {step.label}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

// ── Main pipeline component ───────────────────────────────────────────────────

export default function ImportPipeline({ isLoggedIn }) {
  // ── Step 1: extraction ───────────────────────────────────────────────────

  const [rawInput,     setRawInput]     = useState('');
  const [songs,        setSongs]        = useState([]);   // [{title, artist, rawText}]
  const [extractState, setExtractState] = useState('idle'); // idle | loading | done | error
  const [extractError, setExtractError] = useState(null);

  // Phase 16: AI-suggested playlist name & description (editable by user)
  const [suggestedName, setSuggestedName] = useState('');
  const [suggestedDesc, setSuggestedDesc] = useState('');
  // pendingMatches: set when user clicks "Confirm All" in DryRunPreview,
  // cleared once handleConfirm() fires. While non-null, the naming panel is shown.
  const [pendingMatches, setPendingMatches] = useState(null);

  // ── Step 2: resolution ───────────────────────────────────────────────────

  const [resolveState,   setResolveState]   = useState('idle'); // idle | running | done | error
  const [resolveError,   setResolveError]   = useState(null);
  const [resolveResults, setResolveResults] = useState([]);     // ResolvedMatch[]
  const [batchProgress,  setBatchProgress]  = useState({ completed: 0, total: 0 });
  const [retryNotice,    setRetryNotice]    = useState(null);

  // ── Phase 14: observability ─────────────────────────────────────────────
  // sessionLogs: one entry per resolved song: { rawText, queryRung, topCandidateScore, cacheHit, latencyMs }
  // runMetrics:  the summarized output of summarizeRun(), displayed in the report
  const [sessionLogs,  setSessionLogs]  = useState([]);
  const [runMetrics,   setRunMetrics]   = useState(null);

  // ── Step 3: preview ──────────────────────────────────────────────────────

  const [activeStep,   setActiveStep]   = useState('input');
  const [doneSteps,    setDoneSteps]    = useState([]);
  const [finalMatches, setFinalMatches] = useState(null);

  // Playlist selection & duplicate detection
  const [playlists, setPlaylists] = useState([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [customPlaylistId, setCustomPlaylistId] = useState('');
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [exactTrackIds, setExactTrackIds] = useState([]);
  const [nearDuplicateTrackIds, setNearDuplicateTrackIds] = useState({});
  const [importReport, setImportReport] = useState(null);
  const [commitState, setCommitState] = useState('idle');
  const [existingTrackIds, setExistingTrackIds] = useState(new Set());
  const [deduplicateEnabled, setDeduplicateEnabled] = useState(true);

  // Fetch user playlists when resolution completes
  useEffect(() => {
    async function loadPlaylists() {
      if (!isLoggedIn) return;
      setLoadingPlaylists(true);
      try {
        const token = await getValidAccessToken();
        const res = await fetch('https://api.spotify.com/v1/me/playlists?limit=50', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setPlaylists(data.items ?? []);
        }
      } catch (err) {
        console.error('Failed to load playlists:', err);
      } finally {
        setLoadingPlaylists(false);
      }
    }
    if (activeStep === 'resolve' && resolveState === 'done') {
      loadPlaylists();
    }
  }, [activeStep, resolveState, isLoggedIn]);

  // ── Step 1 handler ────────────────────────────────────────────────────────

  const handleExtract = useCallback(async () => {
    if (!rawInput.trim() || extractState === 'loading') return;

    setExtractState('loading');
    setExtractError(null);
    setSongs([]);
    setSuggestedName('');
    setSuggestedDesc('');
    setResolveState('idle');
    setResolveResults([]);
    setDoneSteps([]);

    try {
      const result = await extractSongs(rawInput);
      const { songs: extracted, playlistName, playlistDescription } = result;
      const lines = rawInput.split('\n').map((l) => l.trim()).filter(Boolean);
      const withRaw = extracted.map((song, i) => ({
        ...song,
        rawText: lines[i] ?? rawInput,
      }));
      setSongs(withRaw);
      setSuggestedName(playlistName || '');
      setSuggestedDesc(playlistDescription || '');
      setExtractState('done');
      setActiveStep('resolve');
      setDoneSteps(['input']);
    } catch (err) {
      setExtractError(err.message);
      setExtractState('error');
    }
  }, [rawInput, extractState]);

  // ── Step 2 handler ────────────────────────────────────────────────────────

  const handleResolveAll = useCallback(async () => {
    if (!isLoggedIn) {
      setResolveError('Log in with Spotify (nav bar) to search.');
      return;
    }
    if (songs.length === 0) return;

    setResolveState('running');
    setResolveError(null);
    setRetryNotice(null);
    setBatchProgress({ completed: 0, total: songs.length });
    setResolveResults([]);
    setSessionLogs([]);
    setRunMetrics(null);

    // Phase 14: accumulate per-song logs and 429 retry count in-closure
    const collectedLogs = [];
    let totalRetries = 0;

    try {
      const token = await getValidAccessToken();
      const results = new Array(songs.length).fill(null);

      await resolveSongsStream(
        songs,
        token,
        (event) => {
          if (event.type === 'progress') {
            setBatchProgress({ completed: event.completed, total: event.total });
          }
          if (event.type === 'retry') {
            totalRetries += 1;
            setRetryNotice(event);
            setTimeout(() => {
              setRetryNotice((cur) => (cur === event ? null : cur));
            }, event.waitSeconds * 1000);
          }
          if (event.type === 'result') {
            const r = event.result;
            results[event.index] = r;
            // Build per-song log entry from the result payload
            if (r) {
              collectedLogs[event.index] = {
                rawText:           r.parsedSong?.rawText ?? r.parsedSong?.title ?? '',
                queryRung:         r.queryRung ?? (r.fromCache ? 'cache' : 'search'),
                topCandidateScore: r.chosen?.score?.final ?? (r.topCandidates?.[0]?.score?.final ?? 0),
                cacheHit:          Boolean(r.fromCache),
                latencyMs:         r.latencyMs ?? 0,
              };
            }
            // Incremental update so the progress is visible
            setResolveResults([...results]);
          }
          if (event.type === 'done') {
            setResolveResults(event.results);
          }
        },
        null, // no 429 simulation in the import pipeline
      );

      // Phase 14: finalise logs and compute run-level summary
      const logs = collectedLogs.filter(Boolean);
      setSessionLogs(logs);
      setRunMetrics(summarizeRun(logs, songs, totalRetries));

      setResolveState('done');
      setDoneSteps((prev) => [...prev.filter((s) => s !== 'resolve'), 'resolve']);
    } catch (err) {
      setResolveError(err.message);
      setResolveState('error');
    }
  }, [songs, isLoggedIn]);

    const handleManualSearch = useCallback(async (originalIndex, correctedText) => {
    if (!isLoggedIn) throw new Error('Log in with Spotify (nav bar) to search.');
    const text = correctedText.trim();
    if (!text) throw new Error('Enter a search term first.');
    const token = await getValidAccessToken();
    const { results } = await resolveSongs([{ title: text, artist: null, rawText: text }], token);
    return results[0];
    }, [isLoggedIn]);

  // ── Step 3: enter preview ─────────────────────────────────────────────────

  async function enterPreview() {
    const playlistId = selectedPlaylistId === 'custom' ? customPlaylistId : selectedPlaylistId;
    if (!playlistId) {
      setExactTrackIds([]);
      setNearDuplicateTrackIds({});
      setExistingTrackIds(new Set());
      setActiveStep('preview');
      setDoneSteps((prev) => [...new Set([...prev, 'resolve'])]);
      return;
    }

    if (!deduplicateEnabled) {
      setExactTrackIds([]);
      setNearDuplicateTrackIds({});
      setExistingTrackIds(new Set());
      setActiveStep('preview');
      setDoneSteps((prev) => [...new Set([...prev, 'resolve'])]);
      return;
    }

    setCheckingDuplicates(true);
    try {
      const token = await getValidAccessToken();
      const existingTracks = await fetchPlaylistTracks(playlistId, token);

      const res = await fetch(`${API_BASE}/api/resolve/check-duplicates`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          resolvedMatches: resolveResults,
          existingTracks: existingTracks
        })
      });
      if (!res.ok) throw new Error('Duplicate check failed.');

      const dupData = await res.json();
      setExactTrackIds(dupData.exactTrackIds ?? []);
      setNearDuplicateTrackIds(dupData.nearDuplicateTrackIds ?? {});

      const exactSet = new Set(dupData.exact);
      const nearMap = new Map(Object.entries(dupData.nearDuplicate).map(([k, v]) => [Number(k), v]));

      setResolveResults((prev) =>
        prev.map((match, i) => {
          if (!match) return null;
          if (exactSet.has(i)) {
            return {
              ...match,
              isDuplicate: true,
              duplicateReason: 'exact'
            };
          }
          if (nearMap.has(i)) {
            return {
              ...match,
              duplicateWarning: `Already in playlist as "${nearMap.get(i)}"`
            };
          }
          return match;
        })
      );
      setExistingTrackIds(new Set(existingTracks.map(t => t.id).filter(Boolean)));
    } catch (err) {
      console.error("Duplicate check error:", err);
      setExactTrackIds([]);
      setNearDuplicateTrackIds({});
    } finally {
      setCheckingDuplicates(false);
      setActiveStep('preview');
      setDoneSteps((prev) => [...new Set([...prev, 'resolve'])]);
    }
  }

  // ── Step 3: confirm ───────────────────────────────────────────────────────

  async function handleConfirm(matches) {
    setFinalMatches(matches);
    setDoneSteps((prev) => [...new Set([...prev, 'preview'])]);
    setCommitState('running');
    setActiveStep('report');

    const activeMatches = (matches ?? []).filter(
      (m) => m && m.status !== 'skipped' && m.chosen && m.chosen.id
    );

    // Idempotency: filter out tracks that are already in the target playlist
    const tracksToCommit = activeMatches.filter((m) => !existingTrackIds.has(m.chosen.id));

    const duplicateInfo = {
      exactTrackIds,
      nearDuplicateTrackIds,
    };

    if (tracksToCommit.length === 0) {
      const report = buildImportReport(matches, duplicateInfo, { succeededChunks: [], failedChunks: [] });
      setImportReport(report);
      setCommitState('done');
      return;
    }

    const commitItems = tracksToCommit.map((m) => ({
      ...m.chosen,
      uri: m.chosen.uri || `spotify:track:${m.chosen.id}`,
      title: m.chosen.title,
      artist: m.chosen.artists || m.chosen.artist || 'Unknown Artist',
    }));

    try {
      const token = await getValidAccessToken();
      let playlistId = selectedPlaylistId === 'custom' ? customPlaylistId : selectedPlaylistId;
      
      // Dynamic playlist creation if no target playlist is selected
      if (!playlistId) {
        const userRes = await fetch("https://api.spotify.com/v1/me", {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!userRes.ok) throw new Error("Could not retrieve Spotify profile to create a new playlist.");
        const userData = await userRes.json();
        const userId = userData.id;

        // Use the AI-suggested name/description (possibly edited by user)
        const finalName = suggestedName.trim() || `Crate Import — ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
        const finalDesc = suggestedDesc.trim() || 'Imported via Crate';
        const plRes = await fetch(`https://api.spotify.com/v1/users/${userId}/playlists`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            name: finalName,
            description: finalDesc,
            public: false
          })
        });
        if (!plRes.ok) throw new Error("Failed to create new playlist on Spotify.");
        const plData = await plRes.json();
        playlistId = plData.id;
        
        // Persist the new playlist ID in state so the report link and retry operations target it correctly
        setSelectedPlaylistId(playlistId);
      }

      const uris = commitItems.map((item) => item.uri);
      const result = await commitToPlaylist(token, playlistId, uris);
      const report = buildImportReport(matches, duplicateInfo, result);
      setImportReport(report);
      setCommitState('done');
    } catch (err) {
      console.error('Commit failed:', err);
      const totalChunks = Math.ceil(commitItems.length / 100);
      const failedChunks = [];
      for (let c = 0; c < totalChunks; c++) {
        failedChunks.push({ index: c, error: err.message || 'Verification or network error' });
      }
      const report = buildImportReport(matches, duplicateInfo, { succeededChunks: [], failedChunks });
      setImportReport(report);
      setCommitState('done');
    }
  }

  async function handleRetryFailed() {
    if (!importReport || importReport.failed.length === 0) return;
    setCommitState('running');

    const retryItems = [...importReport.failed];
    const uris = retryItems.map((item) => item.uri);
    const chunkSize = 100;

    try {
      const token = await getValidAccessToken();
      const playlistId = selectedPlaylistId === 'custom' ? customPlaylistId : selectedPlaylistId;

      const result = await commitToPlaylist(token, playlistId, uris);

      const newlySucceeded = [];
      const newlyFailed = [];

      result.succeededChunks.forEach((idx) => {
        newlySucceeded.push(...retryItems.slice(idx * chunkSize, idx * chunkSize + chunkSize));
      });

      result.failedChunks.forEach((f) => {
        const chunkItems = retryItems.slice(f.index * chunkSize, f.index * chunkSize + chunkSize);
        newlyFailed.push(...chunkItems.map((item) => ({ ...item, error: f.error })));
      });

      setImportReport((prev) => {
        if (!prev) return null;
        const updatedAdded = [
          ...prev.added,
          ...newlySucceeded.map((item) => ({
            ...item,
            confidence: item.confidence,
          })),
        ];
        const updatedFailed = newlyFailed;
        return {
          ...prev,
          added: updatedAdded,
          failed: updatedFailed,
          counts: {
            ...prev.counts,
            added: updatedAdded.length,
            failed: updatedFailed.length,
            total:
              updatedAdded.length +
              prev.skippedDuplicate.length +
              prev.notFound.length +
              updatedFailed.length,
          },
        };
      });
      setCommitState('done');
    } catch (err) {
      console.error('Retry failed:', err);
      setCommitState('done');
      setImportReport((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          failed: prev.failed.map((item) => ({
            ...item,
            error: err.message || 'Retry verification or network error',
          })),
        };
      });
    }
  }

  // ── Derived counts ─────────────────────────────────────────────────────────

  const resolvedCount  = resolveResults.filter(Boolean).length;
  const batchPct       = batchProgress.total
    ? Math.round((batchProgress.completed / batchProgress.total) * 100)
    : 0;

  const autoCount      = resolveResults.filter((r) => r?.status === 'auto').length;
  const reviewCount    = resolveResults.filter((r) => r?.status === 'review').length;
  const missingCount   = resolveResults.filter((r) => r?.status === 'notfound').length;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="ip">
      {/* <header className="ip-header">
        <h1>Import playlist</h1>
        <p className="ip-subtitle">paste → extract → match → review → confirm</p>
      </header> */}

      {/* <StepNav current={activeStep} done={doneSteps} /> */}

      {/* ── Step 1: paste & extract ── */}
      {/* {activeStep === 'input' && (
        <section className="ip-input-section">
          <span className="ip-input-label">Paste your song list</span>
          <div className="ip-input-row">
            <textarea
              className="ip-textarea"
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value);
                if (extractState !== 'idle') {
                  setExtractState('idle');
                  setExtractError(null);
                  setSongs([]);
                }
              }}
              placeholder={
                'Paste anything — numbered lists, bullet points, prose:\n\n' +
                '1. Snowfall - Øneheart\n' +
                '2. Painted Skies - Elaine\n' +
                'been obsessed with Stick Season by Noah Kahan'
              }
              spellCheck={false}
            />
            <button
              className="ip-extract-btn"
              onClick={handleExtract}
              disabled={extractState === 'loading' || !rawInput.trim()}
            >
              {extractState === 'loading' ? 'Extracting…' : 'Extract songs →'}
            </button>
          </div>
          {extractState === 'error' && (
            <p className="ip-extract-error">{extractError}</p>
          )}
        </section>
      )} */}

      

      {/* ── Extracted songs preview (shown while on resolve step) ── */}
      {activeStep === 'resolve' && songs.length > 0 && (
        <div className="ip-extracted-list">
          <div className="ip-extracted-header">
            <span className="ip-extracted-label">Extracted songs</span>
            <span className="ip-extracted-count">{songs.length} found</span>
            <button
              style={{
                font: '11px/1 var(--mono)',
                background: 'none',
                border: 'none',
                color: 'var(--text)',
                opacity: 0.5,
                cursor: 'pointer',
                padding: '0',
                textDecoration: 'underline',
              }}
              onClick={() => {
                setActiveStep('input');
                setDoneSteps([]);
                setExtractState('idle');
                setSongs([]);
                setSuggestedName('');
                setSuggestedDesc('');
                setPendingMatches(null);
                setResolveState('idle');
                setResolveResults([]);
              }}
            >
              ← re-paste
            </button>
          </div>
          <div className="ip-song-chips">
            {songs.map((s, i) => (
              <div key={i} className="ip-song-chip">
                {s.title}
                {s.artist && <span className="ip-song-chip__artist">— {s.artist}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Step 2: resolve ── */}
      {activeStep === 'resolve' && (
        <section className="ip-resolve-section">
          <div className="ip-resolve-header">
            <span className="ip-resolve-label">Spotify search</span>
            {resolveState === 'idle' && (
              <button
                className="ip-resolve-btn"
                onClick={handleResolveAll}
                disabled={!isLoggedIn}
              >
                Search Spotify →
              </button>
            )}
            {resolveState === 'running' && (
              <span className="ip-progress-label">
                {batchProgress.completed}/{batchProgress.total} resolved…
              </span>
            )}
          </div>

          {!isLoggedIn && (
            <p className="ip-login-hint">Log in with Spotify (nav bar) to enable search.</p>
          )}

          {resolveState === 'running' && (
            <div>
              <div className="ip-progress-track">
                <div className="ip-progress-fill" style={{ width: `${batchPct}%` }} />
              </div>
            </div>
          )}

          {retryNotice && (
            <p className="ip-retry-banner" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" className="bi bi-hourglass-top" viewBox="0 0 16 16" style={{ flexShrink: 0, animation: 'spin 2s linear infinite' }}>
                <path d="M2 14.5a.5.5 0 0 0 .5.5h11a.5.5 0 1 0 0-1h-1v-1a4.5 4.5 0 0 0-2.557-4.06c-.29-.139-.443-.377-.443-.59v-.7c0-.213.154-.451.443-.59A4.5 4.5 0 0 0 12.5 3V2h1a.5.5 0 0 0 0-1h-11a.5.5 0 0 0 0 1h1v1a4.5 4.5 0 0 0 2.557 4.06c.29.139.443.377.443.59v.7c0 .213-.154.451-.443.59A4.5 4.5 0 0 0 3.5 13v1h-1a.5.5 0 0 0-.5.5m2.5-.5v-1a3.5 3.5 0 0 1 1.989-3.158c.533-.256 1.011-.79 1.011-1.491v-.702s.18.101.5.101.5-.1.5-.1v.7c0 .701.478 1.236 1.011 1.492A3.5 3.5 0 0 1 11.5 13v1z"/>
              </svg>
              <span>Rate-limited on "{retryNotice.title}" — retrying in {retryNotice.waitSeconds}s</span>
            </p>
          )}

          {resolveState === 'error' && (
            <p className="ip-resolve-error">{resolveError}</p>
          )}

          {resolveState === 'done' && (
            <>

              <div className="ip-playlist-selector" style={{ marginTop: '16px', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>

                <label style={{ display: 'block', marginBottom: '8px', fontSize: '14px', fontWeight: '500' }}>
                  Target Spotify Playlist:
                </label>
                {loadingPlaylists ? (
                  <div style={{ color: 'var(--text-muted)' }}>Loading your playlists...</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '400px' }}>
                    <select
                      style={{
                        padding: '8px',
                        borderRadius: '4px',
                        border: '1px solid var(--border)',
                        background: 'var(--input-bg)',
                        color: 'var(--text)',
                        width: '100%',
                      }}
                      value={selectedPlaylistId}
                      onChange={(e) => setSelectedPlaylistId(e.target.value)}
                    >
                      <option value="">-- No target playlist (optional) --</option>
                      <option value="custom">-- Enter Playlist ID manually --</option>
                      {playlists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name} ({pl.tracks?.total ?? 0} tracks)
                        </option>
                      ))}
                    </select>

                    {selectedPlaylistId === 'custom' && (
                      <input
                        type="text"
                        placeholder="Paste Spotify Playlist ID here"
                        style={{
                          padding: '8px',
                          borderRadius: '4px',
                          border: '1px solid var(--border)',
                          background: 'var(--input-bg)',
                          color: 'var(--text)',
                          width: '100%',
                        }}
                        value={customPlaylistId}
                        onChange={(e) => setCustomPlaylistId(e.target.value.trim())}
                      />
                    )}
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginTop: '6px', cursor: 'pointer', color: 'var(--text-muted)' }}>
                      <input
                        type="checkbox"
                        checked={deduplicateEnabled}
                        onChange={(e) => setDeduplicateEnabled(e.target.checked)}
                      />
                      Check playlist for duplicates before importing
                    </label>
                  </div>
                )}
              </div>

              <div className="ip-resolve-done-row" style={{ marginTop: '16px' }}>
                <span className="ip-resolve-done-summary">
                  <strong>{autoCount}</strong> auto · {reviewCount} need review · {missingCount} not found
                </span>
                <button
                  className="ip-preview-btn"
                  onClick={enterPreview}
                  disabled={checkingDuplicates || (selectedPlaylistId === 'custom' && !customPlaylistId)}
                >
                  {checkingDuplicates ? 'Checking duplicates...' : 'Review & confirm →'}
                </button>
              </div>
            </>
          )}

          {(resolveState === 'running' || resolveState === 'done') && resolveResults.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {resolveResults.map((r, i) => (
                r && (
                  <span
                    key={i}
                    style={{
                      font: '11px/1 var(--mono)',
                      padding: '2px 6px',
                      borderRadius: '3px',
                      border: '1px solid var(--border)',
                      background: r.status === 'auto'
                        ? 'rgba(34,197,94,0.1)'
                        : r.status === 'review'
                        ? 'rgba(245,158,11,0.1)'
                        : 'var(--code-bg)',
                      color: r.status === 'auto'
                        ? '#16a34a'
                        : r.status === 'review'
                        ? '#b45309'
                        : 'var(--text)',
                    }}
                    title={r.parsedSong?.title}
                  >
                    {r.status === 'auto' ? '✓' : r.status === 'review' ? '⚠' : '✗'}{' '}
                    {r.parsedSong?.title?.slice(0, 20) ?? `#${i + 1}`}
                  </span>
                )
              ))}
            </div>
          )}
        </section>
      )}

      {/* ── Step 3: dry-run preview ── */}
      {activeStep === 'preview' && (
        pendingMatches ? (
          /* ── Phase 16: naming panel — shown after "Confirm All", before the commit ── */
          <section style={{ maxWidth: '520px', margin: '0 auto', padding: '24px 0' }}>
            <div style={{
              padding: '20px 22px',
              background: 'rgba(139,92,246,0.06)',
              border: '1px solid rgba(139,92,246,0.25)',
              borderRadius: '10px',
              marginBottom: '16px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--brand)' }}>
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" className="bi bi-stars" viewBox="0 0 16 16">
                    <path d="M7.657 6.247c.11-.33.576-.33.686 0l.645 1.937a2.89 2.89 0 0 0 1.829 1.828l1.936.645c.33.11.33.576 0 .686l-1.937.645a2.89 2.89 0 0 0-1.828 1.829l-.645 1.936a.361.361 0 0 1-.686 0l-.645-1.937a2.89 2.89 0 0 0-1.828-1.828l-1.937-.645a.361.361 0 0 1 0-.686l1.937-.645a2.89 2.89 0 0 0 1.828-1.828zM3.794 1.148a.217.217 0 0 1 .412 0l.387 1.162c.173.518.579.924 1.097 1.097l1.162.387a.217.217 0 0 1 0 .412l-1.162.387A1.73 1.73 0 0 0 4.593 5.69l-.387 1.162a.217.217 0 0 1-.412 0L3.407 5.69A1.73 1.73 0 0 0 2.31 4.593l-1.162-.387a.217.217 0 0 1 0-.412l1.162-.387A1.73 1.73 0 0 0 3.407 2.31zM10.863.099a.145.145 0 0 1 .274 0l.258.774c.115.346.386.617.732.732l.774.258a.145.145 0 0 1 0 .274l-.774.258a1.16 1.16 0 0 0-.732.732l-.258.774a.145.145 0 0 1-.274 0l-.258-.774a1.16 1.16 0 0 0-.732-.732L9.1 2.137a.145.145 0 0 1 0-.274l.774-.258c.346-.115.617-.386.732-.732z"/>
                  </svg>
                </span>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text)' }}>Name your playlist</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'var(--mono)', marginTop: '2px' }}>AI-suggested based on your track list — edit freely</div>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontFamily: 'var(--mono)', color: 'var(--text-muted)', marginBottom: '5px', letterSpacing: '0.04em' }}>
                    PLAYLIST NAME
                  </label>
                  <input
                    type="text"
                    value={suggestedName}
                    onChange={(e) => setSuggestedName(e.target.value)}
                    placeholder="Playlist name..."
                    maxLength={100}
                    autoFocus
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '6px',
                      border: '1px solid rgba(139,92,246,0.35)',
                      background: 'var(--bg)',
                      color: 'var(--text)',
                      fontSize: '16px',
                      fontWeight: '600',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontFamily: 'var(--mono)', color: 'var(--text-muted)', marginBottom: '5px', letterSpacing: '0.04em' }}>
                    DESCRIPTION
                  </label>
                  <input
                    type="text"
                    value={suggestedDesc}
                    onChange={(e) => setSuggestedDesc(e.target.value)}
                    placeholder="One-line description..."
                    maxLength={200}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '6px',
                      border: '1px solid rgba(139,92,246,0.35)',
                      background: 'var(--bg)',
                      color: 'var(--text)',
                      fontSize: '14px',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                </div>
                {!selectedPlaylistId && (
                  <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--mono)' }}>
                    This will be the name & description of your new Spotify playlist.
                  </p>
                )}
                {selectedPlaylistId && (
                  <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--mono)' }}>
                    You’re adding to an existing playlist — name & description won’t be applied.
                  </p>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                onClick={() => setPendingMatches(null)}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  background: 'transparent',
                  color: 'var(--text)',
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                ← Back to review
              </button>
              <button
                onClick={() => { handleConfirm(pendingMatches); setPendingMatches(null); }}
                style={{
                  flex: 2,
                  padding: '10px 16px',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'var(--accent)',
                  color: '#fff',
                  fontSize: '13px',
                  fontWeight: '600',
                  cursor: 'pointer',
                }}
              >
                Finalize import →
              </button>
            </div>
          </section>
        ) : (
          (() => {
            const activeSelectedPlaylistId = selectedPlaylistId === 'custom' ? customPlaylistId : selectedPlaylistId;
            const activeSelectedPlaylist = playlists.find((p) => p.id === activeSelectedPlaylistId);
            const currentPlaylistName = activeSelectedPlaylist 
              ? activeSelectedPlaylist.name 
              : (selectedPlaylistId === 'custom' 
                  ? 'Custom Playlist' 
                  : (suggestedName?.trim() || 'Untitled Playlist'));

            return (
              <DryRunPreview
                resolvedMatches={resolveResults}
                onConfirm={(matches) => setPendingMatches(matches)}
                onManualSearch={handleManualSearch}
                onBack={() => {
                  setActiveStep('resolve');
                  setDoneSteps((prev) => prev.filter((s) => s !== 'preview'));
                }}
                exactTrackIds={exactTrackIds}
                nearDuplicateTrackIds={nearDuplicateTrackIds}
                hasPlaylist={Boolean(activeSelectedPlaylistId)}
                playlistName={currentPlaylistName}
              />
            );
          })()
        )
      )}

      {/* ── Step 4: Import report ── */}
      {activeStep === 'report' && (
        <section className="ip-report-section" style={{ padding: '24px 0' }}>
          {commitState === 'running' ? (
            <div className="ip-commit-loading" style={{ textAlign: 'center', padding: '40px 20px', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: '8px', maxWidth: '600px', margin: '0 auto' }}>
              <div className="spinner" style={{ marginBottom: '16px', display: 'flex', justifyContent: 'center', animation: 'spin 2s linear infinite', color: 'var(--brand)' }}>
                <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="currentColor" className="bi bi-hourglass-top" viewBox="0 0 16 16">
                  <path d="M2 14.5a.5.5 0 0 0 .5.5h11a.5.5 0 1 0 0-1h-1v-1a4.5 4.5 0 0 0-2.557-4.06c-.29-.139-.443-.377-.443-.59v-.7c0-.213.154-.451.443-.59A4.5 4.5 0 0 0 12.5 3V2h1a.5.5 0 0 0 0-1h-11a.5.5 0 0 0 0 1h1v1a4.5 4.5 0 0 0 2.557 4.06c.29.139.443.377.443.59v.7c0 .213-.154.451-.443.59A4.5 4.5 0 0 0 3.5 13v1h-1a.5.5 0 0 0-.5.5m2.5-.5v-1a3.5 3.5 0 0 1 1.989-3.158c.533-.256 1.011-.79 1.011-1.491v-.702s.18.101.5.101.5-.1.5-.1v.7c0 .701.478 1.236 1.011 1.492A3.5 3.5 0 0 1 11.5 13v1z"/>
                </svg>
              </div>
              <h2 style={{ margin: '0 0 8px 0', fontSize: '20px' }}>Adding songs to Spotify...</h2>
              <p style={{ color: 'var(--text-muted)', margin: '0' }}>Please don't close or refresh this page.</p>
            </div>
          ) : (
            <ReportView
              report={importReport}
              runMetrics={runMetrics}
              playlistId={selectedPlaylistId === 'custom' ? customPlaylistId : selectedPlaylistId}
              onRetry={handleRetryFailed}
              onReset={() => {
                setActiveStep('input');
                setDoneSteps([]);
                setExtractState('idle');
                setSongs([]);
                setSuggestedName('');
                setSuggestedDesc('');
                setPendingMatches(null);
                setResolveState('idle');
                setResolveResults([]);
                setImportReport(null);
                setSessionLogs([]);
                setRunMetrics(null);
              }}
            />
          )}
        </section>
      )}
    </div>
  );
}

function ms(durationMs) {
  if (!durationMs) return '';
  const m = Math.floor(durationMs / 60000);
  const s = String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0');
  return `${m}:${s}`;
}

function ReportThumb({ url, alt }) {
  if (url) return <img src={url} alt={alt} style={{ width: '48px', height: '48px', borderRadius: '4px', objectFit: 'cover', flexShrink: 0 }} />;
  return <div style={{ width: '48px', height: '48px', borderRadius: '4px', background: 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '18px', flexShrink: 0 }}>♪</div>;
}

function MetricCard({ label, value, sub }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      padding: '14px 10px', background: 'rgba(255,255,255,0.03)',
      border: '1px solid var(--border)', borderRadius: '8px', gap: '4px',
    }}>
      <span style={{ fontSize: '22px', fontWeight: '700', color: 'var(--text)', fontFamily: 'var(--mono)' }}>{value}</span>
      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.3 }}>{label}</span>
      {sub && <span style={{ fontSize: '10px', color: 'var(--text-muted)', opacity: 0.6 }}>{sub}</span>}
    </div>
  );
}

function ReportView({ report, runMetrics, playlistId, onRetry, onReset }) {
  const [activeTab, setActiveTab] = useState('added');
  const [copied, setCopied] = useState(false);
  
  if (!report) return null;
  const { added, skippedDuplicate, notFound, failed, counts } = report;
  const playlistUrl = playlistId ? `https://open.spotify.com/playlist/${playlistId}` : null;
  
  const handleCopyNotFound = () => {
    const text = notFound.map(item => item.rawText).join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const hasFailures = failed.length > 0;

  return (
    <div className="ip-report" style={{ maxWidth: '700px', margin: '0 auto' }}>
      {/* Overview Card */}
      <div style={{
        background: 'var(--card-bg)',
        border: '1px solid var(--border)',
        borderRadius: '8px',
        padding: '24px',
        marginBottom: '20px',
        textAlign: 'center'
      }}>
        <span style={{ fontSize: '48px', display: 'block', marginBottom: '12px' }}>
          {hasFailures ? (
            <span style={{ color: 'var(--warning)', display: 'inline-flex' }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" className="bi bi-exclamation-triangle-fill" viewBox="0 0 16 16">
                <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5m.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/>
              </svg>
            </span>
          ) : (
            <span style={{ color: '#16a34a', display: 'inline-flex' }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" className="bi bi-check-circle" viewBox="0 0 16 16">
                <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16"/>
                <path d="m10.97 4.97-.02.022-3.473 4.425-2.093-2.094a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-1.071-1.05"/>
              </svg>
            </span>
          )}
        </span>
        <h2 style={{ fontSize: '24px', margin: '0 0 8px 0', color: hasFailures ? 'var(--text)' : '#16a34a' }}>
          {hasFailures ? 'Import completed with warnings' : 'Import successful!'}
        </h2>
        <p style={{ color: 'var(--text-muted)', margin: '0 0 16px 0' }}>
          Reconciled {counts.total} total tracks.
        </p>

        {playlistUrl && counts.added > 0 && (
          <a
            href={playlistUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ip-preview-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              textDecoration: 'none',
              textAlign: 'center',
              width: '100%',
              boxSizing: 'border-box'
            }}
          >
            Open playlist on Spotify ↗
          </a>
        )}
      </div>

      {/* ── Phase 14: Run-level observability metrics dashboard ── */}
      {runMetrics && (
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '8px', fontFamily: 'var(--mono)' }}>
            Run metrics
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(5, 1fr)',
            gap: '8px',
          }}>
            <MetricCard
              label="Avg latency"
              value={`${runMetrics.avgLatencyMs}ms`}
            />
            <MetricCard
              label="Avg confidence"
              value={`${runMetrics.avgTopConfidence}%`}
            />
            <MetricCard
              label="Cache hit rate"
              value={`${Math.round(runMetrics.cacheHitRate * 100)}%`}
              sub={runMetrics.cacheHitRate >= 0.9 ? '✓ cache working' : null}
            />
            <MetricCard
              label="LLM fallback"
              value={`${Math.round(runMetrics.llmFallbackRate * 100)}%`}
            />
            <MetricCard
              label="429 retries"
              value={runMetrics.retryCount}
            />
          </div>
        </div>
      )}

      {/* Tabs Header */}
      <div style={{
        display: 'flex',
        borderBottom: '1px solid var(--border)',
        marginBottom: '16px',
        gap: '4px'
      }}>
        {[
          { key: 'added', label: 'Added', count: counts.added, color: '#16a34a' },
          { key: 'skipped', label: 'Skipped', count: counts.skippedDuplicate, color: 'var(--text-muted)' },
          { key: 'notFound', label: 'Not Found', count: counts.notFound, color: '#b45309' },
          { key: 'failed', label: 'Failed', count: counts.failed, color: '#ef4444' }
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            style={{
              flex: 1,
              background: activeTab === tab.key ? 'var(--card-bg)' : 'transparent',
              border: '1px solid transparent',
              borderBottom: activeTab === tab.key ? '1px solid transparent' : '1px solid var(--border)',
              borderTopLeftRadius: '6px',
              borderTopRightRadius: '6px',
              borderLeftColor: activeTab === tab.key ? 'var(--border)' : 'transparent',
              borderRightColor: activeTab === tab.key ? 'var(--border)' : 'transparent',
              borderTopColor: activeTab === tab.key ? 'var(--border)' : 'transparent',
              padding: '12px 8px',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: '500',
              color: activeTab === tab.key ? 'var(--text)' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              position: 'relative',
              top: '1px'
            }}
          >
            {tab.label}
            <span style={{
              fontSize: '11px',
              padding: '2px 6px',
              borderRadius: '10px',
              background: activeTab === tab.key ? tab.color : 'rgba(255,255,255,0.05)',
              color: activeTab === tab.key ? '#fff' : 'var(--text-muted)'
            }}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Tab Content Card */}
      <div style={{
        background: 'var(--card-bg)',
        border: '1px solid var(--border)',
        borderRadius: '8px',
        padding: '20px',
        minHeight: '200px',
        marginBottom: '20px'
      }}>
        {/* Added List */}
        {activeTab === 'added' && (
          <div>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '16px' }}>Added to Playlist ({added.length})</h3>
            {added.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontStyle: 'italic', margin: 0 }}>No tracks were added.</p>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {added.map((item, idx) => (
                  <li key={idx} style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '12px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid var(--border)',
                    borderRadius: '6px',
                    gap: '10px'
                  }}>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <ReportThumb url={item.imageUrl} alt={item.album} />
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                          <strong style={{ fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text)' }}>
                            {item.title}
                          </strong>
                          <span style={{
                            fontSize: '11px',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontWeight: 'bold',
                            whiteSpace: 'nowrap',
                            background: item.confidence >= 90 ? 'rgba(34,197,94,0.1)' : item.confidence >= 70 ? 'rgba(245,158,11,0.1)' : 'rgba(239,68,68,0.1)',
                            color: item.confidence >= 90 ? '#10b981' : item.confidence >= 70 ? '#f59e0b' : '#ef4444',
                            border: '1px solid currentColor'
                          }}>
                            {item.confidence}% Match
                          </span>
                        </div>
                        <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.artists || item.artist}
                        </span>
                        {item.album && (
                          <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {item.album}{item.releaseYear ? ` (${item.releaseYear})` : ''}{item.durationMs ? ` · ${ms(item.durationMs)}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Collapsible Score Breakdown details container */}
                    {item.score && (
                      <details style={{
                        borderTop: '1px solid var(--border)',
                        paddingTop: '8px',
                        fontSize: '12px',
                        color: 'var(--text-muted)'
                      }}>
                        <summary style={{ cursor: 'pointer', outline: 'none', userSelect: 'none', fontWeight: '500' }}>
                          Confidence Score Breakdown
                        </summary>
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, 1fr)',
                          gap: '8px',
                          padding: '10px',
                          marginTop: '8px',
                          background: 'rgba(0,0,0,0.15)',
                          borderRadius: '4px',
                          border: '1px solid var(--border)'
                        }}>
                          <div>Title similarity: <strong style={{ color: 'var(--text)' }}>{Math.round((item.score.title ?? 0) * 100)}%</strong></div>
                          <div>Artist similarity: <strong style={{ color: 'var(--text)' }}>{Math.round((item.score.artist ?? 0) * 100)}%</strong></div>
                          <div>Popularity weight: <strong style={{ color: 'var(--text)' }}>{Math.round((item.score.popularity ?? 0) * 100)}%</strong></div>
                          <div>Modifier factor: <strong style={{ color: 'var(--text)' }}>{item.score.modifierFactor ?? 1}</strong></div>
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Skipped duplicates */}
        {activeTab === 'skipped' && (
          <div>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '16px' }}>Skipped Duplicates ({skippedDuplicate.length})</h3>
            {skippedDuplicate.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontStyle: 'italic', margin: 0 }}>No tracks were skipped as duplicates.</p>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {skippedDuplicate.map((item, idx) => (
                  <li key={idx} style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '12px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid var(--border)',
                    borderRadius: '6px',
                    gap: '10px'
                  }}>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <ReportThumb url={item.imageUrl} alt={item.album} />
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <strong style={{ display: 'block', fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text)' }}>
                          {item.title}
                        </strong>
                        <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.artists || item.artist}
                        </span>
                        {item.album && (
                          <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {item.album}{item.releaseYear ? ` (${item.releaseYear})` : ''}{item.durationMs ? ` · ${ms(item.durationMs)}` : ''}
                          </span>
                        )}
                        <div style={{ fontSize: '12px', color: '#d97706', marginTop: '6px', fontWeight: '500' }}>
                          ↳ Skipped: {item.matchedWith}
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Not Found */}
        {activeTab === 'notFound' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px' }}>Not Found ({notFound.length})</h3>
              {notFound.length > 0 && (
                <button
                  onClick={handleCopyNotFound}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border)',
                    borderRadius: '4px',
                    padding: '4px 8px',
                    fontSize: '11px',
                    cursor: 'pointer',
                    color: 'var(--text)'
                  }}
                >
                  {copied ? 'Copied ✓' : 'Copy All'}
                </button>
              )}
            </div>
            {notFound.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontStyle: 'italic', margin: 0 }}>No tracks were not found.</p>
            ) : (
              <div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: 0, marginBottom: '12px' }}>
                  These queries didn't yield matches. Copy them to retry or search manually.
                </p>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {notFound.map((item, idx) => (
                    <li key={idx} style={{
                      padding: '8px 12px',
                      background: 'rgba(255,255,255,0.01)',
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      fontFamily: 'var(--mono)',
                      fontSize: '12px'
                    }}>
                      {item.rawText}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Failed */}
        {activeTab === 'failed' && (
          <div>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '16px' }}>Failed Commits ({failed.length})</h3>
            {failed.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontStyle: 'italic', margin: 0 }}>No tracks failed to write.</p>
            ) : (
              <div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: 0, marginBottom: '12px' }}>
                  The following songs could not be written to Spotify due to api/network transaction failures.
                </p>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                  {failed.map((item, idx) => (
                    <li key={idx} style={{
                      display: 'flex',
                      flexDirection: 'column',
                      padding: '12px',
                      background: 'rgba(239,68,68,0.02)',
                      border: '1px solid rgba(239,68,68,0.2)',
                      borderRadius: '6px',
                      gap: '10px'
                    }}>
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                        <ReportThumb url={item.imageUrl} alt={item.album} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong style={{ display: 'block', fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text)' }}>
                            {item.title}
                          </strong>
                          <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.artists || item.artist}
                          </span>
                          {item.album && (
                            <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              {item.album}{item.releaseYear ? ` (${item.releaseYear})` : ''}{item.durationMs ? ` · ${ms(item.durationMs)}` : ''}
                            </span>
                          )}
                          <div style={{ fontSize: '11px', color: '#ef4444', fontStyle: 'italic', marginTop: '6px', fontWeight: '500' }}>
                            Reason (Chunk #{item.chunk + 1}): {item.error}
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={onRetry}
                  className="ip-preview-btn"
                  style={{
                    background: '#ef4444',
                    borderColor: '#ef4444',
                    color: '#fff',
                    width: '100%',
                    cursor: 'pointer'
                  }}
                >
                  Retry Failed Chunks
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}