import test from 'node:test';
import assert from 'node:assert/strict';
import { nameFromFile, parseCsv, readSongFile } from '../src/lib/importFile.js';

const pairs = (result) => result.songs.map((s) => [s.title, s.artist]);

test('Exportify CSV with quoted commas', () => {
  const csv = '\uFEFF"Track URI","Track Name","Artist Name(s)"\r\n"x","Hello, Goodbye","The Beatles"\r\n"y","Yellow","Coldplay"\r\n';
  assert.deepEqual(pairs(readSongFile('list.csv', csv)), [['Hello, Goodbye', 'The Beatles'], ['Yellow', 'Coldplay']]);
});

test('Shazam CSV with a caption above the header', () => {
  const csv = 'Shazam Library\nIndex,TagTime,Title,Artist,URL,TrackKey\n1,2024-01-01,Yellow,Coldplay,https://x,1\n';
  assert.deepEqual(pairs(readSongFile('shazamlibrary.csv', csv)), [['Yellow', 'Coldplay']]);
});

test('semicolon CSV and quoted line breaks', () => {
  assert.deepEqual(pairs(readSongFile('a.csv', 'Artist;Title\nQueen;Radio Ga Ga')), [['Radio Ga Ga', 'Queen']]);
  assert.deepEqual(parseCsv('a,"b\nc ""d"""'), [['a', 'b\nc "d"']]);
});

test('M3U entries are artist first', () => {
  const m3u = '#EXTM3U\n#EXTINF:215,Coldplay - Yellow\nC:\\Music\\yellow.mp3\n';
  assert.deepEqual(pairs(readSongFile('mix.m3u8', m3u)), [['Yellow', 'Coldplay']]);
});

test('anything else is handed on as text', () => {
  assert.deepEqual(readSongFile('notes.txt', 'Yellow - Coldplay'), { text: 'Yellow - Coldplay' });
  assert.deepEqual(readSongFile('odd.csv', 'foo,bar\n1,2'), { text: 'foo,bar\n1,2' });
});

test('long files are cut at the limit', () => {
  const csv = 'Title,Artist\n' + 'Yellow,Coldplay\n'.repeat(1200);
  const result = readSongFile('long.csv', csv);
  assert.equal(result.songs.length, 1000);
  assert.equal(result.truncated, true);
});

test('playlist name comes from the file name', () => {
  assert.equal(nameFromFile('my_road-trip.csv'), 'my road trip');
});
