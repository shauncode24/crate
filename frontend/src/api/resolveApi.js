/**
 * resolveApi.js — Frontend client for the /api/resolve endpoint.
 *
 * This is the only file the frontend needs for resolution now.
 * All Spotify search, scoring, bucketing, and caching happens server-side.
 */
import { backendError } from '../lib/apiError.js';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:8000';

/**
 * Resolve an array of parsed songs via the backend pipeline.
 *
 * The backend runs: Spotify search → score → bucket → cache
 * and returns the same ResolvedMatch shape the frontend already knows how
 * to render (status, chosen, topCandidates, allCandidates, parsedSong).
 *
 * @param {Array<{ title: string, artist: string|null, rawText?: string }>} songs
 * @param {string} spotifyAccessToken  — user's OAuth token from getValidAccessToken()
 * @returns {Promise<{ results: ResolvedMatch[], cacheStats: object }>}
 */
export async function resolveSongs(songs, spotifyAccessToken) {
  const res = await fetch(`${API_BASE}/api/resolve`, {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${spotifyAccessToken}`,
    },
    body: JSON.stringify({ songs }),
  });

  if (res.status === 401) {
    throw new Error('Spotify token expired — please log in again.');
  }
  if (!res.ok) throw await backendError(res);

  return res.json();
}

/**
 * Fetch cache stats and all stored entries from the backend.
 * Used by the cache debug panel.
 *
 * @returns {Promise<{ stats: object, entries: Array<{ key: string, match: object }> }>}
 */
export async function getCacheState() {
  const res = await fetch(`${API_BASE}/api/resolve/cache`);
  if (!res.ok) throw new Error(`Cache fetch error ${res.status}`);
  return res.json();
}

/**
 * Wipe the server-side cache.
 */
export async function clearCache() {
  const res = await fetch(`${API_BASE}/api/resolve/cache`, { method: 'DELETE' });
  if (res.status !== 204 && !res.ok) throw new Error(`Cache clear error ${res.status}`);
}

/**
 * Resolve songs via the streaming endpoint (Phase 8 test harness).
 * Reads the response as newline-delimited JSON and calls onEvent for each
 * line: {type:"progress"|"retry"|"done", ...}.
 *
 * @param {Array<{title, artist, rawText}>} songs
 * @param {string} spotifyAccessToken
 * @param {(event: object) => void} onEvent
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] — cancels the search
 * @param {number|null} [options.simulate429At] — TODO(phase-8-cleanup): dev-only fault injection
 */
export async function resolveSongsStream(songs, spotifyAccessToken, onEvent, { signal, simulate429At = null } = {}) {
  const res = await fetch(`${API_BASE}/api/resolve/stream`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${spotifyAccessToken}`,
    },
    body: JSON.stringify({
      songs,
      ...(simulate429At != null ? { simulate429At } : {}),
    }),
  });

  if (!res.ok) throw await backendError(res);
  if (!res.body) {
    throw new Error('Streaming not supported by this browser.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer.trim()));
}

/** Only what the duplicate check reads: full candidates would be megabytes. */
const slimTrack = (t) => t && { id: t.id, title: t.title, artist: t.artist, artists: t.artists };

/**
 * Find matches that are already in the playlist or repeated in the list.
 *
 * @param {ResolvedMatch[]} matches
 * @param {Array<{ id, title, artist }>} existingTracks — [] for a new playlist
 */
export async function checkDuplicates(matches, existingTracks, spotifyAccessToken) {
  const resolvedMatches = matches.map((m) => ({
    status: m.status,
    chosen: slimTrack(m.chosen),
    topCandidates: (m.topCandidates ?? []).map(slimTrack),
    allCandidates: (m.allCandidates ?? []).map(slimTrack),
  }));
  const res = await fetch(`${API_BASE}/api/resolve/check-duplicates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${spotifyAccessToken}` },
    body: JSON.stringify({ resolvedMatches, existingTracks }),
  });
  if (!res.ok) throw await backendError(res);
  return res.json();
}
