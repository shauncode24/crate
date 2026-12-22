import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRetryResult, assignRawText, buildImportReport, summarizeRun } from '../src/lib/report.js';

const match = (id, extra = {}) => ({ status: 'auto', chosen: { id }, parsedSong: { title: id }, ...extra });

test('tracks already in the playlist are skipped and do not shift chunks', () => {
  const report = buildImportReport(
    [match('old'), match('new')],
    { existingTrackIds: new Set(['old']) },
    { succeededChunks: [0], failedChunks: [] },
  );
  assert.deepEqual(report.added.map((t) => t.id), ['new']);
  assert.equal(report.counts.skippedDuplicate, 1);
});

test('failed tracks keep a URI so they can be retried', () => {
  const report = buildImportReport([match('a')], {}, { succeededChunks: [], failedChunks: [{ index: 0, error: 'x' }] });
  assert.equal(report.failed[0].uri, 'spotify:track:a');
  const after = applyRetryResult(report, { succeededChunks: [0], failedChunks: [] });
  assert.equal(after.counts.added, 1);
  assert.equal(after.counts.failed, 0);
});

test('raw text follows the song, not the line number', () => {
  const songs = assignRawText([{ title: 'Yellow' }, { title: 'Hello' }], 'my favourites:\nHello live\nYellow');
  assert.deepEqual(songs.map((s) => s.rawText), ['Yellow', 'Hello live']);
});

test('confidence is reported as a percentage', () => {
  assert.equal(summarizeRun([{ topCandidateScore: 0.9 }]).avgTopConfidence, 90);
});
