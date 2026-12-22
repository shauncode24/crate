/**
 * report.js — pure functions that turn pipeline state into the import report
 * and run metrics. No browser or build-tool APIs, so `node --test` can load it.
 */

const CHUNK_SIZE = 100;

const trackUri = (track) => track.uri || `spotify:track:${track.id}`;

/**
 * Aggregate the confirmed matches, duplicate information and commit result.
 *
 * @param {Array<object>} resolvedMatches - matches confirmed by the user
 * @param {object} duplicateInfo - { exactTrackIds, nearDuplicateTrackIds, existingTrackIds: Set }
 * @param {object} commitResult - { succeededChunks, failedChunks }
 */
export function buildImportReport(resolvedMatches, duplicateInfo, commitResult) {
  const {
    exactTrackIds = [],
    nearDuplicateTrackIds = {},
    existingTrackIds = new Set(),
  } = duplicateInfo || {};
  const { succeededChunks = [], failedChunks = [] } = commitResult || {};

  const added = [];
  const skippedDuplicate = [];
  const notFound = [];
  const failed = [];

  // Position among the tracks actually sent to Spotify; decides the chunk.
  let committedIndex = 0;

  resolvedMatches.forEach((match, i) => {
    if (!match) return;

    const rawText = match.parsedSong?.rawText || match.parsedSong?.title || `Song #${i + 1}`;
    const skipped = (matchedWith) => skippedDuplicate.push({
      ...(match.chosen || {}),
      title: match.parsedSong?.title || match.chosen?.title || 'Unknown Track',
      artist: match.parsedSong?.artist || match.chosen?.artists || match.chosen?.artist || 'Unknown Artist',
      matchedWith,
    });

    if (match.status === 'notfound') {
      notFound.push({ rawText });
      return;
    }

    if (match.status === 'skipped') {
      const nearTitle = match.duplicateWarning
        ? match.duplicateWarning.replace('Already in playlist as "', '').replace(/"$/, '')
        : nearDuplicateTrackIds[match.chosen?.id];
      const isExact = match.isDuplicate || exactTrackIds.includes(match.chosen?.id);
      skipped(nearTitle || (isExact ? match.chosen?.title || 'Exact duplicate' : 'Manually skipped'));
      return;
    }

    if (!match.chosen?.id) {
      notFound.push({ rawText });
      return;
    }

    if (existingTrackIds.has(match.chosen.id)) {
      skipped('Already in playlist');
      return;
    }

    const chunk = Math.floor(committedIndex / CHUNK_SIZE);
    committedIndex++;

    const track = {
      ...match.chosen,
      uri: trackUri(match.chosen),
      confidence: match.chosen.score ? Math.round(match.chosen.score.final * 100) : null,
    };

    if (succeededChunks.includes(chunk)) {
      added.push(track);
    } else {
      const failure = failedChunks.find((f) => f.index === chunk);
      failed.push({ ...track, chunk, error: failure?.error || 'Not written to Spotify' });
    }
  });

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
