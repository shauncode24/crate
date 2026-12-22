/** 215000 → "3:35" */
export function formatDuration(ms) {
  if (!ms) return '';
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** 0.86 → "86%" */
export const formatScore = (score) => (score?.final == null ? '—' : `${Math.round(score.final * 100)}%`);

/** Below the auto-accept threshold a match is not shown in green. */
export const isWeakScore = (score) => (score?.final ?? 0) < 0.8;

export const artistsOf = (track) => track?.artists || track?.artist || 'Unknown Artist';

export const songLabel = (song) => (song.artist ? `${song.title} - ${song.artist}` : song.title);

export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
