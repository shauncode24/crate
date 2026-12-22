/**
 * spotifyApi.js — direct browser → Spotify Web API calls.
 *
 * Uses the 2026 endpoints: /playlists/{id}/items and POST /me/playlists.
 */
import { getValidAccessToken } from '../auth/spotifyAuth.js';

const SPOTIFY = 'https://api.spotify.com/v1';
const MAX_ATTEMPTS = 3;
const MAX_WAIT_SECONDS = 30;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * fetch() with a fresh token, one forced refresh on 401 and Retry-After
 * handling on 429. Other failures are not retried: playlist writes are not
 * idempotent, so a blind retry could add tracks twice.
 */
async function spotifyFetch(pathOrUrl, options = {}) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${SPOTIFY}${pathOrUrl}`;
  let forceRefresh = false;

  for (let attempt = 1; ; attempt++) {
    const token = await getValidAccessToken({ forceRefresh });
    const res = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` },
    });

    if (attempt < MAX_ATTEMPTS && res.status === 401 && !forceRefresh) {
      forceRefresh = true;
      continue;
    }
    if (attempt < MAX_ATTEMPTS && res.status === 429) {
      const wait = Number(res.headers.get('Retry-After')) || attempt;
      if (wait <= MAX_WAIT_SECONDS) {
        await sleep(wait * 1000);
        continue;
      }
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error?.message ?? `Spotify API error ${res.status}`);
    }
    return res.json();
  }
}

const jsonPost = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Accepts a bare ID, an open.spotify.com link or a spotify:playlist: URI. */
export function parsePlaylistId(input = '') {
  const value = input.trim();
  const match = value.match(/playlist[/:]([A-Za-z0-9]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9]+$/.test(value) ? value : '';
}

/** The logged-in user's profile. */
export const fetchProfile = () => spotifyFetch('/me');

/** Every playlist the current user can add to (owned or collaborative). */
export async function listWritablePlaylists() {
  const me = await spotifyFetch('/me');
  const playlists = [];
  let url = '/me/playlists?limit=50';
  while (url) {
    const page = await spotifyFetch(url);
    playlists.push(...(page.items ?? []).filter((p) => p && (p.collaborative || p.owner?.id === me.id)));
    url = page.next;
  }
  return playlists;
}

export async function fetchPlaylistTracks(playlistId) {
  const tracks = [];
  const entry = '(id,name,artists(name))';
  let url = `/playlists/${encodeURIComponent(playlistId)}/items?limit=50&fields=next,items(item${entry},track${entry})`;
  while (url) {
    const page = await spotifyFetch(url);
    for (const row of page.items ?? []) {
      const track = row.item ?? row.track;
      if (track?.id) {
        tracks.push({ id: track.id, title: track.name, artist: (track.artists ?? []).map((a) => a.name).join(', ') });
      }
    }
    url = page.next;
  }
  return tracks;
}

export async function createPlaylist(name, description, isPublic = false) {
  const playlist = await spotifyFetch('/me/playlists', jsonPost({ name, description, public: isPublic }));
  return playlist.id;
}

/**
 * Add track URIs to a playlist in chunks of 100. A failed chunk does not stop
 * the rest.
 *
 * @returns {Promise<{ succeededChunks: number[], failedChunks: Array<{ index: number, error: string }> }>}
 */
export async function commitToPlaylist(playlistId, trackUris) {
  const succeededChunks = [];
  const failedChunks = [];

  for (let index = 0; index * 100 < trackUris.length; index++) {
    const uris = trackUris.slice(index * 100, (index + 1) * 100);
    try {
      await spotifyFetch(`/playlists/${encodeURIComponent(playlistId)}/items`, jsonPost({ uris }));
      succeededChunks.push(index);
    } catch (err) {
      failedChunks.push({ index, error: err.message || 'Unknown network error' });
    }
  }

  return { succeededChunks, failedChunks };
}
