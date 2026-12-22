/**
 * review.js — from search results plus the user's decisions to the list of
 * tracks that will be written. Pure functions, shared by the review screen,
 * the commit step and the report so that they can never disagree.
 *
 * reviewState: { [index]: { chosen?, skipped?, isDuplicate?, forced? } }
 */

/** Which songs are searched when the user presses Search. */
export const pendingIndexes = (songs, results) =>
  songs.flatMap((_, i) => (!results[i] || results[i].status === 'error' ? [i] : []));

/** Apply the response of the duplicate check to the results. */
export function applyDuplicates(results, reviewState, dupData) {
  const exact = new Set(dupData?.exact ?? []);
  const near = dupData?.nearDuplicate ?? {};
  const playlistIds = new Set(dupData?.exactTrackIds ?? []);
  const nearIds = dupData?.nearDuplicateTrackIds ?? {};

  // Keep the user's own decisions; recompute the automatic ones.
  const nextReview = Object.fromEntries(Object.entries(reviewState).filter(([, r]) => !r.isDuplicate));

  const nextResults = results.map((match, i) => {
    if (!match) return match;
    const next = { ...match };
    delete next.duplicateNote;
    const chosenId = match.chosen?.id;
    // Only confident matches are skipped for the user. For the rest the best
    // guess may be wrong, so the choice stays with them.
    if (exact.has(i) && match.status === 'auto') {
      next.duplicateNote = playlistIds.has(chosenId) ? 'Already in playlist' : 'Repeated in this list';
      nextReview[i] ??= { skipped: true, isDuplicate: true };
    } else if (near[i] !== undefined) {
      next.duplicateNote = nearIds[chosenId]
        ? `Already in playlist as "${near[i]}"`
        : `Similar to "${near[i]}", earlier in this list`;
    }
    return next;
  });

  return { results: nextResults, reviewState: nextReview };
}

/** Results with the user's picks and skips applied. */
export function applyReview(results, reviewState) {
  return results.map((match, i) => {
    const decision = reviewState[i];
    if (!match || !decision) return match;
    if (decision.skipped) return { ...match, status: 'skipped', isDuplicate: Boolean(decision.isDuplicate) };
    if (decision.chosen) {
      return { ...match, status: 'auto', chosen: decision.chosen, userPicked: true, forced: Boolean(decision.forced) };
    }
    return match;
  });
}

/**
 * Decide what happens to every song.
 *
 * @returns {Array<{ action: 'add'|'skip'|'missing', match: object, reason?: string }>}
 */
export function planImport(matches, { existingTrackIds = new Set(), dedupe = true } = {}) {
  const seen = new Set();
  return matches.filter(Boolean).map((match) => {
    if (match.status === 'skipped') {
      return { action: 'skip', match, reason: match.isDuplicate ? match.duplicateNote || 'Duplicate' : 'Skipped by you' };
    }
    const id = match.chosen?.id;
    if (!id) {
      return { action: 'missing', match, reason: match.status === 'error' ? match.error || 'Search failed' : 'Not found' };
    }
    if (dedupe && !match.forced) {
      if (existingTrackIds.has(id)) return { action: 'skip', match, reason: 'Already in playlist' };
      if (seen.has(id)) return { action: 'skip', match, reason: 'Repeated in this list' };
    }
    seen.add(id);
    return { action: 'add', match };
  });
}

export const trackUri = (track) => track.uri || `spotify:track:${track.id}`;

export const urisToAdd = (plan) => plan.filter((p) => p.action === 'add').map((p) => trackUri(p.match.chosen));

/** Why a track counts as a duplicate of the target playlist, or null. */
export function duplicateNoteFor(track, exactTrackIds, nearDuplicateTrackIds) {
  if (!track) return null;
  if (exactTrackIds.includes(track.id)) return 'Already in playlist';
  const near = nearDuplicateTrackIds[track.id];
  return near ? `Already in playlist as "${near}"` : null;
}
