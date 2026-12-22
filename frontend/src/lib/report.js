/**
 * report.js — pure functions that turn pipeline state into the import report
 * and run metrics. No browser or build-tool APIs, so `node --test` can load it.
 */

import { trackUri } from './review.js';

const CHUNK_SIZE = 100;

/**
 * Combine the import plan with what Spotify accepted.
 *
 * @param {Array<object>} plan - from planImport()
 * @param {{ succeededChunks: number[], failedChunks: Array<{ index, error }> }} commitResult
 */
export function buildImportReport(plan, { succeededChunks = [], failedChunks = [] } = {}) {
  const added = [];
  const skippedDuplicate = [];
  const notFound = [];
  const failed = [];

  // Position among the tracks actually sent to Spotify; decides the chunk.
  let committedIndex = 0;

  for (const { action, match, reason } of plan) {
    const { parsedSong = {}, chosen } = match;

    if (action === 'missing') {
      notFound.push({
        title: parsedSong.title,
        artist: parsedSong.artist ?? null,
        rawText: parsedSong.rawText || parsedSong.title || 'Unknown song',
        reason,
      });
      continue;
    }

    if (action === 'skip') {
      skippedDuplicate.push({
        ...chosen,
        title: parsedSong.title || chosen?.title || 'Unknown Track',
        artist: parsedSong.artist || chosen?.artists || chosen?.artist || 'Unknown Artist',
        matchedWith: reason,
      });
      continue;
    }

    const chunk = Math.floor(committedIndex / CHUNK_SIZE);
    committedIndex++;

    const track = {
      ...chosen,
      uri: trackUri(chosen),
      confidence: chosen.score ? Math.round(chosen.score.final * 100) : null,
    };

    if (succeededChunks.includes(chunk)) {
      added.push(track);
    } else {
      const failure = failedChunks.find((f) => f.index === chunk);
      failed.push({ ...track, chunk, error: failure?.error || 'Not written to Spotify' });
    }
  }

  return {
    added,
    skippedDuplicate,
    notFound,
    failed,
    counts: {
      added: added.length,
      skippedDuplicate: skippedDuplicate.length,
      notFound: notFound.length,
      failed: failed.length,
      total: added.length + skippedDuplicate.length + notFound.length + failed.length,
    },
  };
}

const csvCell = (value) => {
  let text = String(value ?? '');
  // Spreadsheets run cells that start like a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The whole report as CSV, one row per song. */
export function reportToCsv(report) {
  const row = (status, item, note) => [
    status, item.title, item.artists || item.artist, item.album,
    item.id ? `https://open.spotify.com/track/${item.id}` : '', note,
  ];
  const rows = [
    ['Status', 'Title', 'Artist', 'Album', 'Spotify link', 'Note'],
    ...report.added.map((t) => row('Added', t, '')),
    ...report.skippedDuplicate.map((t) => row('Skipped', t, t.matchedWith)),
    ...report.notFound.map((t) => row('Not found', t, t.reason)),
    ...report.failed.map((t) => row('Failed', t, t.error)),
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

/** Merge the result of retrying `report.failed` back into the report. */
export function applyRetryResult(report, { succeededChunks, failedChunks }) {
  const slice = (i) => report.failed.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
  const added = [...report.added, ...succeededChunks.flatMap(slice)];
  const failed = failedChunks.flatMap((f) => slice(f.index).map((item) => ({ ...item, error: f.error })));
  return { ...report, added, failed, counts: { ...report.counts, added: added.length, failed: failed.length } };
}

/** Pair each extracted song with the input line that mentions it, if any. */
export function assignRawText(songs, rawText) {
  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
  const used = new Set();
  return songs.map((song) => {
    const needle = song.title.toLowerCase();
    const index = lines.findIndex((line, i) => !used.has(i) && line.toLowerCase().includes(needle));
    if (index === -1) return { ...song, rawText: song.title };
    used.add(index);
    return { ...song, rawText: lines[index] };
  });
}

/**
 * Run-level metrics from the per-song resolution logs.
 *
 * @param {Array<{ topCandidateScore: number, cacheHit: boolean, latencyMs: number }>} logs
 * @param {Array<{ parseMethod?: string }>} parsedSongs
 * @param {number} retryCount - total 429 retries observed during this run
 */
export function summarizeRun(logs = [], parsedSongs = [], retryCount = 0) {
  const n = logs.length;
  const mean = (key) => (n ? logs.reduce((sum, l) => sum + (l[key] ?? 0), 0) / n : 0);
  const llmCount = parsedSongs.filter((s) => s?.parseMethod === 'llm').length;

  return {
    avgLatencyMs: Math.round(mean('latencyMs')),
    avgTopConfidence: Math.round(mean('topCandidateScore') * 100),
    cacheHitRate: n ? Math.round((logs.filter((l) => l.cacheHit === true).length / n) * 100) / 100 : 0,
    llmFallbackRate: parsedSongs.length ? Math.round((llmCount / parsedSongs.length) * 100) / 100 : 0,
    retryCount: retryCount ?? 0,
  };
}
