import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { getValidAccessToken } from '../../auth/spotifyAuth.js';
import { checkDuplicates, resolveSongs, resolveSongsStream } from '../../api/resolveApi.js';
import {
  commitToPlaylist,
  createPlaylist,
  fetchPlaylistTracks,
  listWritablePlaylists,
  parsePlaylistId,
} from '../../api/spotifyApi.js';
import { formatErrorMessage } from '../../lib/errors.js';
import { addToHistory } from '../../lib/history.js';
import { applyRetryResult, assignRawText, buildImportReport } from '../../lib/report.js';
import { applyDuplicates, applyReview, pendingIndexes, planImport, urisToAdd } from '../../lib/review.js';
import { clearSession, loadSession, saveSession } from '../../lib/session.js';

const RESOLVE_BATCH_SIZE = 100;   // backend limit per request

/** Everything that survives a reload. */
const EMPTY = {
  activeStep: 'input',            // input | resolve | preview | report
  rawInput: '',
  songs: [],
  notice: null,
  suggestedName: '',
  suggestedDesc: '',
  isPublic: false,
  results: [],                    // aligned with songs; undefined = not searched yet
  selectedPlaylistId: '',         // '' = create new, 'custom' = customPlaylistId
  customPlaylistId: '',
  deduplicate: true,
  reviewState: {},                // see lib/review.js
  exactTrackIds: [],
  nearDuplicateTrackIds: {},
  existingTrackIds: [],
  naming: false,                  // second half of the preview step
  committing: false,
  report: null,
};

const targetPlaylist = (s) =>
  (s.selectedPlaylistId === 'custom' ? parsePlaylistId(s.customPlaylistId) : s.selectedPlaylistId);

const fallbackName = () =>
  `Crate Import — ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;

/** Undo half-finished work that a reload interrupted. */
function restore(saved) {
  const state = { ...EMPTY, ...saved };
  if (!state.committing) return state;
  return {
    ...state,
    activeStep: 'resolve',
    naming: false,
    committing: false,
    notice: 'The last import was interrupted, so some songs may already be in the playlist. Keep the duplicate check on and import again to add the rest.',
  };
}

export function useImportPipeline() {
  const [state, setState] = useState(EMPTY);
  const [ready, setReady] = useState(false);
  const patch = useCallback((changes) => {
    setState((prev) => ({ ...prev, ...(typeof changes === 'function' ? changes(prev) : changes) }));
  }, []);

  // Not worth keeping across reloads.
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [retryNotice, setRetryNotice] = useState(null);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [duplicateError, setDuplicateError] = useState(null);
  const [playlists, setPlaylists] = useState([]);
  const [playlistsState, setPlaylistsState] = useState('idle');   // idle | loading | done | error
  const searchAbort = useRef(null);

  // ── Session ───────────────────────────────────────────────────────────────
  useEffect(() => {
    let current = true;
    loadSession().then((saved) => {
      if (!current) return;
      if (saved) setState(restore(saved));
      setReady(true);
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const empty = state.activeStep === 'input' && !state.rawInput && state.songs.length === 0;
    // Written at once while committing: that flag must survive a sudden close.
    const timer = setTimeout(() => (empty ? clearSession() : saveSession(state)), state.committing ? 0 : 400);
    return () => clearTimeout(timer);
  }, [state, ready]);

  useEffect(() => {
    if (!state.committing) return;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state.committing]);

  const reset = useCallback(() => {
    searchAbort.current?.abort();
    setState(EMPTY);
    setSearchError(null);
    setDuplicateError(null);
  }, []);

  // ── Derived ───────────────────────────────────────────────────────────────
  const { songs, results, reviewState } = state;
  const pendingCount = useMemo(() => pendingIndexes(songs, results).length, [songs, results]);
  const failedCount = useMemo(() => results.filter((r) => r?.status === 'error').length, [results]);

  const plan = useMemo(
    () => planImport(applyReview(results, reviewState), {
      existingTrackIds: new Set(state.existingTrackIds),
      dedupe: state.deduplicate,
    }),
    [results, reviewState, state.existingTrackIds, state.deduplicate],
  );

  let searchState = 'idle';
  if (searching) searchState = 'running';
  else if (searchError) searchState = 'error';
  else if (songs.length > 0 && songs.every((_, i) => results[i])) searchState = 'done';

  const playlistId = targetPlaylist(state);
  const playlistName = playlists.find((p) => p.id === playlistId)?.name
    || (state.selectedPlaylistId === 'custom' ? 'Your playlist' : state.suggestedName.trim() || 'New playlist');

  // ── Playlists for the target picker ───────────────────────────────────────
  const loadPlaylists = useCallback(async () => {
    setPlaylistsState('loading');
    try {
      setPlaylists(await listWritablePlaylists());
      setPlaylistsState('done');
    } catch (err) {
      console.error('Failed to load playlists:', err);
      setPlaylistsState('error');
    }
  }, []);

  useEffect(() => {
    if (state.activeStep === 'resolve' && playlistsState === 'idle') loadPlaylists();
  }, [state.activeStep, playlistsState, loadPlaylists]);

  // ── Step 1 → 2 ────────────────────────────────────────────────────────────
  const setSongs = useCallback((songList, details = {}) => {
    setSearchError(null);
    setDuplicateError(null);
    patch({
      songs: songList,
      results: [],
      reviewState: {},
      naming: false,
      report: null,
      activeStep: 'resolve',
      notice: null,
      ...details,
    });
  }, [patch]);

  const acceptExtraction = useCallback((rawText, result) => {
    setSongs(assignRawText(result.songs, rawText), {
      rawInput: rawText,
      suggestedName: result.playlistName || '',
      suggestedDesc: result.playlistDescription || '',
      notice: result.method === 'basic'
        ? 'Read as a simple list, without AI. Check the titles and artists below before searching.'
        : null,
    });
  }, [setSongs]);

  // ── Step 2: edit the list ─────────────────────────────────────────────────
  /** Replace, add or (with song = null) remove one song, and forget its result. */
  const editSong = useCallback((index, song) => {
    patch((prev) => {
      const replacement = song ? [{ ...song, rawText: song.artist ? `${song.title} - ${song.artist}` : song.title }] : [];
      const nextSongs = [...prev.songs];
      nextSongs.splice(index, 1, ...replacement);
      const nextResults = Array.from(prev.songs, (_, i) => prev.results[i]);
      nextResults.splice(index, 1, ...replacement.map(() => undefined));
      const nextReview = {};
      for (const [key, decision] of Object.entries(prev.reviewState)) {
        const i = Number(key);
        if (i === index) continue;
        nextReview[!song && i > index ? i - 1 : i] = decision;
      }
      return { songs: nextSongs, results: nextResults, reviewState: nextReview };
    });
    setSearchError(null);
  }, [patch]);

  // ── Step 2: search ────────────────────────────────────────────────────────
  /** Search every song that has no result yet or whose search failed. */
  const search = useCallback(async () => {
    const indexes = pendingIndexes(songs, results);
    if (indexes.length === 0) return;

    const abort = new AbortController();
    searchAbort.current = abort;
    setSearching(true);
    setSearchError(null);
    setRetryNotice(null);
    // Failed songs count as open again.
    patch((prev) => ({ results: Array.from(prev.songs, (_, i) => (prev.results[i]?.status === 'error' ? undefined : prev.results[i])) }));

    try {
      for (let offset = 0; offset < indexes.length; offset += RESOLVE_BATCH_SIZE) {
        const batch = indexes.slice(offset, offset + RESOLVE_BATCH_SIZE);
        const token = await getValidAccessToken();
        let finished = false;

        await resolveSongsStream(
          batch.map((i) => ({ title: songs[i].title, artist: songs[i].artist, rawText: songs[i].rawText })),
          token,
          (event) => {
            if (event.type === 'error') throw new Error(event.message);
            if (event.type === 'retry') {
              setRetryNotice(event);
              setTimeout(() => setRetryNotice((cur) => (cur === event ? null : cur)), event.waitSeconds * 1000);
            }
            if (event.type === 'result') {
              patch((prev) => {
                const next = [...prev.results];
                next[batch[event.index]] = event.result;
                return { results: next };
              });
            }
            if (event.type === 'done') finished = true;
          },
          { signal: abort.signal },
        );

        if (!finished) throw new Error('The search was interrupted.');
      }
    } catch (err) {
      if (!abort.signal.aborted) setSearchError(formatErrorMessage(err));
    } finally {
      if (searchAbort.current === abort) {
        searchAbort.current = null;
        setSearching(false);
        setRetryNotice(null);
      }
    }
  }, [songs, results, patch]);

  const cancelSearch = useCallback(() => searchAbort.current?.abort(), []);

  /** One-off search from the review screen. */
  const manualSearch = useCallback(async (text) => {
    const query = text.trim();
    if (!query) throw new Error('Enter a search term first.');
    const token = await getValidAccessToken();
    const { results: [result] } = await resolveSongs([{ title: query, artist: null, rawText: query }], token);
    if (result.status === 'error') throw new Error(result.error);
    return result.allCandidates ?? [];
  }, []);

  // ── Step 2 → 3, including the duplicate check ─────────────────────────────
  const enterPreview = useCallback(async () => {
    const target = targetPlaylist(state);
    setDuplicateError(null);
    if (state.selectedPlaylistId === 'custom' && !target) {
      setDuplicateError('That is not a valid playlist link or ID.');
      return;
    }

    const open = (existingTrackIds, dupData) => patch((prev) => ({
      ...applyDuplicates(prev.results, prev.reviewState, dupData),
      existingTrackIds,
      exactTrackIds: dupData?.exactTrackIds ?? [],
      nearDuplicateTrackIds: dupData?.nearDuplicateTrackIds ?? {},
      naming: false,
      activeStep: 'preview',
    }));

    if (!state.deduplicate) {
      open([], null);
      return;
    }

    setCheckingDuplicates(true);
    try {
      const existingTracks = target ? await fetchPlaylistTracks(target) : [];
      const dupData = await checkDuplicates(state.results, existingTracks, await getValidAccessToken());
      open(existingTracks.map((t) => t.id), dupData);
    } catch (err) {
      console.error('Duplicate check error:', err);
      setDuplicateError(`Duplicate check failed: ${formatErrorMessage(err)} Untick the check to continue without it.`);
    } finally {
      setCheckingDuplicates(false);
    }
  }, [state, patch]);

  // ── Step 3: decisions ─────────────────────────────────────────────────────
  /** decision: { chosen } | { skipped: true } | { chosen, forced: true } | null to undo */
  const decide = useCallback((index, decision) => {
    patch((prev) => {
      const next = { ...prev.reviewState };
      if (decision) next[index] = decision;
      else delete next[index];
      return { reviewState: next };
    });
  }, [patch]);

  /** Take the top suggestion for every song that still needs a choice. */
  const acceptBestMatches = useCallback(() => {
    patch((prev) => {
      const next = { ...prev.reviewState };
      prev.results.forEach((match, i) => {
        if (match?.status === 'review' && !next[i] && match.topCandidates?.[0]) next[i] = { chosen: match.topCandidates[0] };
      });
      return { reviewState: next };
    });
  }, [patch]);

  // ── Step 3 → 4: write to Spotify ──────────────────────────────────────────
  /** Returns the target playlist, creating a new one the first time. */
  const ensurePlaylist = useCallback(async () => {
    const existing = targetPlaylist(state);
    if (existing) return { id: existing, name: playlistName };
    const name = state.suggestedName.trim() || fallbackName();
    const id = await createPlaylist(name, state.suggestedDesc.trim() || 'Imported via Crate', state.isPublic);
    patch({ selectedPlaylistId: id });
    setPlaylists((prev) => [{ id, name, items: { total: 0 } }, ...prev]);
    return { id, name };
  }, [state, playlistName, patch]);

  const commit = useCallback(async () => {
    patch({ activeStep: 'report', naming: false, committing: true, notice: null, report: null });

    const uris = urisToAdd(plan);
    let result = { succeededChunks: [], failedChunks: [] };
    let playlist = null;
    if (uris.length > 0) {
      try {
        playlist = await ensurePlaylist();
        result = await commitToPlaylist(playlist.id, uris);
      } catch (err) {
        console.error('Commit failed:', err);
        result.failedChunks = Array.from(
          { length: Math.ceil(uris.length / 100) },
          (_, index) => ({ index, error: formatErrorMessage(err) }),
        );
      }
    }

    const report = buildImportReport(plan, result);
    patch({ report, committing: false });
    if (playlist && report.counts.added > 0) {
      addToHistory({ id: crypto.randomUUID(), date: Date.now(), playlistId: playlist.id, name: playlist.name, counts: report.counts });
    }
  }, [plan, ensurePlaylist, patch]);

  const retryFailed = useCallback(async () => {
    const { report } = state;
    if (!report?.failed.length) return;
    patch({ committing: true });
    try {
      const { id } = await ensurePlaylist();
      const result = await commitToPlaylist(id, report.failed.map((item) => item.uri));
      patch({ report: applyRetryResult(report, result), committing: false });
    } catch (err) {
      console.error('Retry failed:', err);
      const error = formatErrorMessage(err);
      patch({ report: { ...report, failed: report.failed.map((item) => ({ ...item, error })) }, committing: false });
    }
  }, [state, ensurePlaylist, patch]);

  /** Start again with only the songs that were not found, for the same playlist. */
  const fixMissing = useCallback(() => {
    const missing = state.report?.notFound ?? [];
    setSongs(missing.map(({ title, artist, rawText }) => ({ title: title || rawText, artist, rawText })), {
      customPlaylistId: state.customPlaylistId,
      notice: 'These songs were not found last time. Correct them below, then search again.',
    });
  }, [state.report, state.customPlaylistId, setSongs]);

  // ── Navigation ────────────────────────────────────────────────────────────
  const order = ['input', 'resolve', 'preview', 'report'];
  const canOpen = (step) => {
    if (state.activeStep === 'report' || searching || checkingDuplicates || step === state.activeStep) return false;
    if (step === 'resolve') return songs.length > 0;
    return order.indexOf(step) < order.indexOf(state.activeStep);
  };
  const goTo = (step) => { if (canOpen(step)) patch({ activeStep: step, naming: false }); };

  return {
    ...state,
    ready,
    searchState,
    searchError,
    pendingCount,
    failedCount,
    retryNotice,
    playlists,
    playlistsState,
    checkingDuplicates,
    duplicateError,
    plan,
    playlistId,
    playlistName,

    patch,
    canOpen,
    goTo,
    setSongs,
    acceptExtraction,
    editSong,
    search,
    cancelSearch,
    manualSearch,
    loadPlaylists,
    enterPreview,
    decide,
    acceptBestMatches,
    commit,
    retryFailed,
    fixMissing,
    reset,
  };
}
