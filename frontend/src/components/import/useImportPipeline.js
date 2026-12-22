import { useState, useCallback, useEffect } from 'react';
import { getValidAccessToken } from '../../auth/spotifyAuth.js';
import { resolveSongsStream, resolveSongs } from '../../api/resolveApi.js';
import {
  commitToPlaylist,
  createPlaylist,
  fetchPlaylistTracks,
  listWritablePlaylists,
  parsePlaylistId,
} from '../../api/spotifyApi.js';
import { applyRetryResult, assignRawText, buildImportReport, summarizeRun } from '../../lib/report.js';
import { backendError } from '../../lib/apiError.js';
import { formatErrorMessage } from '../../lib/errors.js';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:8000';
const RESOLVE_BATCH_SIZE = 100;   // backend limit per request

export function useImportPipeline({ isLoggedIn }) {
  // ── Step 1: extracted songs ───────────────────────────────────────────────
  const [songs, setSongs] = useState([]);
  const [suggestedName, setSuggestedName] = useState('');
  const [suggestedDesc, setSuggestedDesc] = useState('');

  // ── Step 2: resolution ────────────────────────────────────────────────────
  const [resolveState, setResolveState] = useState('idle');
  const [resolveError, setResolveError] = useState(null);
  const [resolveResults, setResolveResults] = useState([]);
  const [batchProgress, setBatchProgress] = useState({ completed: 0, total: 0 });
  const [retryNotice, setRetryNotice] = useState(null);
  const [runMetrics, setRunMetrics] = useState(null);

  // ── Step 2: playlist selection ────────────────────────────────────────────
  const [playlists, setPlaylists] = useState([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [customPlaylistId, setCustomPlaylistId] = useState('');
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [deduplicateEnabled, setDeduplicateEnabled] = useState(true);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [duplicateError, setDuplicateError] = useState(null);

  // ── Step 3: preview ───────────────────────────────────────────────────────
  const [pendingMatches, setPendingMatches] = useState(null);
  const [exactTrackIds, setExactTrackIds] = useState([]);
  const [nearDuplicateTrackIds, setNearDuplicateTrackIds] = useState({});
  const [existingTrackIds, setExistingTrackIds] = useState(new Set());

  // ── Step 4: report ────────────────────────────────────────────────────────
  const [importReport, setImportReport] = useState(null);
  const [commitState, setCommitState] = useState('idle');

  // ── Nav ───────────────────────────────────────────────────────────────────
  const [activeStep, setActiveStep] = useState('input');
  const [doneSteps, setDoneSteps] = useState([]);

  // ── Full reset ────────────────────────────────────────────────────────────
  const resetToInput = useCallback(() => {
    setActiveStep('input');
    setDoneSteps([]);
    setSongs([]);
    setSuggestedName('');
    setSuggestedDesc('');
    setPendingMatches(null);
    setResolveState('idle');
    setResolveResults([]);
    setImportReport(null);
    setRunMetrics(null);
    setExactTrackIds([]);
    setNearDuplicateTrackIds({});
    setExistingTrackIds(new Set());
    setSelectedPlaylistId('');
    setCustomPlaylistId('');
    setDuplicateError(null);
    setResolveError(null);
    setCommitState('idle');
  }, []);

  // ── Load playlists when resolution completes ──────────────────────────────
  useEffect(() => {
    if (activeStep !== 'resolve' || resolveState !== 'done') return;
    async function load() {
      if (!isLoggedIn) return;
      setLoadingPlaylists(true);
      try {
        setPlaylists(await listWritablePlaylists());
      } catch (err) { console.error('Failed to load playlists:', err); }
      finally { setLoadingPlaylists(false); }
    }
    load();
  }, [activeStep, resolveState, isLoggedIn]);

  // ── Handler: Step1 extracted ──────────────────────────────────────────────
  const handleExtracted = useCallback((rawText, result) => {
    const { songs: extracted, playlistName, playlistDescription } = result;
    setSongs(assignRawText(extracted, rawText));
    setSuggestedName(playlistName || '');
    setSuggestedDesc(playlistDescription || '');
    setResolveState('idle');
    setResolveResults([]);
    setActiveStep('resolve');
    setDoneSteps(['input']);
  }, []);

  // ── Handler: Step2 resolve all ────────────────────────────────────────────
  const handleResolveAll = useCallback(async () => {
    if (!isLoggedIn) { setResolveError('Log in with Spotify to search.'); return; }
    if (songs.length === 0) return;

    setResolveState('running');
    setResolveError(null);
    setRetryNotice(null);
    setBatchProgress({ completed: 0, total: songs.length });
    setResolveResults([]);
    setRunMetrics(null);

    const collectedLogs = [];
    let totalRetries = 0;

    try {
      const results = new Array(songs.length).fill(null);

      for (let offset = 0; offset < songs.length; offset += RESOLVE_BATCH_SIZE) {
        const batch = songs.slice(offset, offset + RESOLVE_BATCH_SIZE);
        const token = await getValidAccessToken();
        let finished = false;

        await resolveSongsStream(batch, token, (event) => {
          if (event.type === 'error') throw new Error(event.message);
          if (event.type === 'progress') setBatchProgress({ completed: offset + event.completed, total: songs.length });
          if (event.type === 'retry') {
            totalRetries += 1;
            setRetryNotice(event);
            setTimeout(() => setRetryNotice(cur => cur === event ? null : cur), event.waitSeconds * 1000);
          }
          if (event.type === 'result') {
            const r = event.result;
            const index = offset + event.index;
            results[index] = r;
            if (r) collectedLogs[index] = {
              topCandidateScore: r.allCandidates?.[0]?.score?.final ?? 0,
              cacheHit:          Boolean(r.fromCache),
              latencyMs:         r.latencyMs ?? 0,
            };
            setResolveResults([...results]);
          }
          if (event.type === 'done') finished = true;
        });

        if (!finished) throw new Error('The search was interrupted. Please try again.');
      }

      setRunMetrics(summarizeRun(collectedLogs.filter(Boolean), songs, totalRetries));
      setResolveState('done');
      setDoneSteps(prev => [...prev.filter(s => s !== 'resolve'), 'resolve']);
    } catch (err) {
      setResolveError(formatErrorMessage(err));
      setResolveState('error');
    }
  }, [songs, isLoggedIn]);

  // ── Handler: Step2 manual search ──────────────────────────────────────────
  const handleManualSearch = useCallback(async (originalIndex, correctedText) => {
    if (!isLoggedIn) throw new Error('Log in with Spotify to search.');
    const text = correctedText.trim();
    if (!text) throw new Error('Enter a search term first.');
    const token = await getValidAccessToken();
    const { results } = await resolveSongs([{ title: text, artist: null, rawText: text }], token);
    return results[0];
  }, [isLoggedIn]);

  // ── Handler: Step2 → Step3 transition (runs duplicate check) ─────────────
  const enterPreview = useCallback(async () => {
    const playlistId = selectedPlaylistId === 'custom' ? parsePlaylistId(customPlaylistId) : selectedPlaylistId;
    setDuplicateError(null);
    if (selectedPlaylistId === 'custom' && !playlistId) {
      setDuplicateError('That is not a valid playlist link or ID.');
      return;
    }

    // Drop flags left over from a previous check against another playlist.
    const clean = resolveResults.map(m => {
      if (!m) return m;
      const copy = { ...m };
      delete copy.isDuplicate;
      delete copy.duplicateReason;
      delete copy.duplicateWarning;
      return copy;
    });

    const goToPreview = () => {
      setActiveStep('preview');
      setDoneSteps(prev => [...new Set([...prev, 'resolve'])]);
    };

    if (!playlistId || !deduplicateEnabled) {
      setResolveResults(clean);
      setExactTrackIds([]);
      setNearDuplicateTrackIds({});
      setExistingTrackIds(new Set());
      goToPreview();
      return;
    }

    setCheckingDuplicates(true);
    try {
      const existingTracks = await fetchPlaylistTracks(playlistId);
      const token = await getValidAccessToken();
      const res = await fetch(`${API_BASE}/api/resolve/check-duplicates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ resolvedMatches: clean, existingTracks }),
      });
      if (!res.ok) throw await backendError(res);
      const dupData = await res.json();
      setExactTrackIds(dupData.exactTrackIds ?? []);
      setNearDuplicateTrackIds(dupData.nearDuplicateTrackIds ?? {});
      const exactSet = new Set(dupData.exact);
      const nearMap  = new Map(Object.entries(dupData.nearDuplicate).map(([k, v]) => [Number(k), v]));
      setResolveResults(clean.map((m, i) => {
        if (!m) return null;
        if (exactSet.has(i)) return { ...m, isDuplicate: true, duplicateReason: 'exact' };
        if (nearMap.has(i)) return { ...m, duplicateWarning: `Already in playlist as "${nearMap.get(i)}"` };
        return m;
      }));
      setExistingTrackIds(new Set(existingTracks.map(t => t.id)));
      goToPreview();
    } catch (err) {
      console.error('Duplicate check error:', err);
      setDuplicateError(`Duplicate check failed: ${formatErrorMessage(err)} Untick the check to continue without it.`);
    } finally {
      setCheckingDuplicates(false);
    }
  }, [selectedPlaylistId, customPlaylistId, deduplicateEnabled, resolveResults]);

  // Returns the target playlist, creating a new one the first time.
  const ensurePlaylist = useCallback(async () => {
    const existing = selectedPlaylistId === 'custom' ? parsePlaylistId(customPlaylistId) : selectedPlaylistId;
    if (existing) return existing;
    const name = suggestedName.trim() || `Crate Import — ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const playlistId = await createPlaylist(name, suggestedDesc.trim() || 'Imported via Crate');
    setSelectedPlaylistId(playlistId);
    return playlistId;
  }, [selectedPlaylistId, customPlaylistId, suggestedName, suggestedDesc]);

  // ── Handler: Step3 finalize import (Spotify write) ────────────────────────
  const handleConfirm = useCallback(async (matches) => {
    setDoneSteps(prev => [...new Set([...prev, 'preview'])]);
    setCommitState('running');
    setActiveStep('report');

    const duplicateInfo = { exactTrackIds, nearDuplicateTrackIds, existingTrackIds };
    const uris = (matches ?? [])
      .filter(m => m && m.status !== 'skipped' && m.chosen?.id && !existingTrackIds.has(m.chosen.id))
      .map(m => m.chosen.uri || `spotify:track:${m.chosen.id}`);

    let result = { succeededChunks: [], failedChunks: [] };
    if (uris.length > 0) {
      try {
        result = await commitToPlaylist(await ensurePlaylist(), uris);
      } catch (err) {
        console.error('Commit failed:', err);
        result.failedChunks = Array.from(
          { length: Math.ceil(uris.length / 100) },
          (_, index) => ({ index, error: err.message || 'Network error' }),
        );
      }
    }
    setImportReport(buildImportReport(matches, duplicateInfo, result));
    setCommitState('done');
  }, [existingTrackIds, exactTrackIds, nearDuplicateTrackIds, ensurePlaylist]);

  // ── Handler: Step4 retry failed chunks ───────────────────────────────────
  const handleRetryFailed = useCallback(async () => {
    if (!importReport || importReport.failed.length === 0) return;
    setCommitState('running');
    try {
      const playlistId = await ensurePlaylist();
      const result = await commitToPlaylist(playlistId, importReport.failed.map(item => item.uri));
      setImportReport(applyRetryResult(importReport, result));
    } catch (err) {
      console.error('Retry failed:', err);
      setImportReport({ ...importReport, failed: importReport.failed.map(item => ({ ...item, error: err.message || 'Retry error' })) });
    } finally {
      setCommitState('done');
    }
  }, [importReport, ensurePlaylist]);

  const resolvedPlaylistId = selectedPlaylistId === 'custom' ? parsePlaylistId(customPlaylistId) : selectedPlaylistId;

  return {
    songs,
    suggestedName,
    suggestedDesc,
    resolveState,
    resolveError,
    resolveResults,
    batchProgress,
    retryNotice,
    playlists,
    selectedPlaylistId,
    customPlaylistId,
    loadingPlaylists,
    deduplicateEnabled,
    checkingDuplicates,
    duplicateError,
    pendingMatches,
    exactTrackIds,
    nearDuplicateTrackIds,
    importReport,
    commitState,
    runMetrics,
    activeStep,
    doneSteps,
    resolvedPlaylistId,

    setSelectedPlaylistId,
    setCustomPlaylistId,
    setDeduplicateEnabled,
    setSuggestedName,
    setSuggestedDesc,
    setPendingMatches,
    setActiveStep,
    setDoneSteps,

    handleExtracted,
    handleResolveAll,
    handleManualSearch,
    enterPreview,
    handleConfirm,
    handleRetryFailed,
    resetToInput,
  };
}
