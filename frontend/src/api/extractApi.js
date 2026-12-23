/**
 * extractApi.js — pasted text → songs, via the backend.
 *
 * Returns { songs: [{ title, artist }], playlistName, playlistDescription, method }
 * where method is "ai", or "basic" when the text was read as a plain list.
 */
import { getValidAccessToken } from '../auth/spotifyAuth.js';
import { backendError } from '../lib/apiError.js';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:8000';

async function parse(path, rawText, { signal, headers } = {}) {
  const res = await fetch(`${API_BASE}/api/parse/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ raw_text: rawText }),
    signal,
  });
  if (!res.ok) throw await backendError(res);
  return res.json();
}

/** Gemini extraction. The backend falls back to the basic parser if it can. */
export async function extractSongs(rawText, { signal } = {}) {
  const token = await getValidAccessToken();
  return parse('llm', rawText, { signal, headers: { Authorization: `Bearer ${token}` } });
}

/** Instant extraction for one-song-per-line lists. Rejects other text. */
export const extractSongsBasic = (rawText) => parse('basic', rawText);
