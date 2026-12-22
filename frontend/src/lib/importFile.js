/**
 * importFile.js — read song lists exported from other apps.
 *
 * CSV (Exportify, Shazam, TuneMyMusic, spreadsheets) and M3U playlists already
 * separate title from artist, so they skip the AI step. Everything else is
 * returned as text for the normal extraction.
 */

export const MAX_SONGS = 1000;
export const MAX_FILE_BYTES = 5_000_000;

const TITLE_COLUMNS = ['track name', 'track title', 'song title', 'song name', 'title', 'song', 'track', 'name'];
const ARTIST_COLUMNS = ['artist name(s)', 'artist name', 'artist names', 'artists', 'artist', 'performer', 'album artist'];

/** RFC 4180 rows, including quoted separators, quotes and line breaks. */
export function parseCsv(text, separator = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') {
      quoted = true;
    } else if (c === separator) {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else {
      cell += c;
    }
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((value) => value.trim()));
}

function findColumn(header, names) {
  for (const name of names) {
    const index = header.indexOf(name);
    if (index !== -1) return index;
  }
  return -1;
}

function songsFromTable(text) {
  for (const separator of [',', ';', '\t']) {
    const rows = parseCsv(text, separator);
    // Some exports (Shazam) put a caption above the header.
    for (let h = 0; h < Math.min(rows.length, 5); h++) {
      const header = rows[h].map((cell) => cell.trim().toLowerCase());
      const title = findColumn(header, TITLE_COLUMNS);
      const artist = findColumn(header, ARTIST_COLUMNS);
      if (title === -1 || artist === -1) continue;
      return rows.slice(h + 1)
        .map((r) => ({ title: (r[title] ?? '').trim(), artist: (r[artist] ?? '').trim() || null }))
        .filter((song) => song.title);
    }
  }
  return null;
}

function songsFromM3u(text) {
  const songs = [];
  for (const line of text.split(/\r?\n/)) {
    const info = line.match(/^#EXTINF:[^,]*,(.+)$/i);
    if (!info) continue;
    const [first, ...rest] = info[1].split(/\s+[-–—]\s+/);
    songs.push(rest.length
      ? { title: rest.join(' - ').trim(), artist: first.trim() }
      : { title: first.trim(), artist: null });
  }
  return songs.length ? songs : null;
}

/**
 * @returns {{ songs: Array<{title, artist, rawText}>, truncated: boolean } | { text: string }}
 */
export function readSongFile(filename, content) {
  const text = content.replace(/^\uFEFF/, '');
  const extension = filename.toLowerCase().split('.').pop();

  let songs = null;
  if (extension === 'm3u' || extension === 'm3u8') songs = songsFromM3u(text);
  else if (extension === 'csv' || extension === 'tsv') songs = songsFromTable(text);

  if (!songs?.length) return { text };
  return {
    songs: songs.slice(0, MAX_SONGS).map((song) => ({
      ...song,
      title: song.title.slice(0, 500),
      artist: song.artist?.slice(0, 500) ?? null,
      rawText: song.artist ? `${song.title} - ${song.artist}`.slice(0, 1000) : song.title,
    })),
    truncated: songs.length > MAX_SONGS,
  };
}

/** "my_road-trip.csv" → "my road trip" */
export const nameFromFile = (filename) =>
  filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 100);
