import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRetryResult, assignRawText, buildImportReport, reportToCsv, summarizeRun } from '../src/lib/report.js';
import { applyDuplicates, applyReview, pendingIndexes, planImport, urisToAdd } from '../src/lib/review.js';

const match = (id, extra = {}) => ({ status: 'auto', chosen: { id }, parsedSong: { title: id }, ...extra });
const ok = { succeededChunks: [0], failedChunks: [] };

test('tracks already in the playlist are skipped and do not shift chunks', () => {
  const plan = planImport([match('old'), match('new')], { existingTrackIds: new Set(['old']) });
  assert.deepEqual(urisToAdd(plan), ['spotify:track:new']);
  const report = buildImportReport(plan, ok);
  assert.deepEqual(report.added.map((t) => t.id), ['new']);
  assert.equal(report.counts.skippedDuplicate, 1);
});

test('a song listed twice is added once, unless duplicates are allowed or forced', () => {
  const twice = [match('a'), match('a')];
  assert.equal(urisToAdd(planImport(twice)).length, 1);
  assert.equal(urisToAdd(planImport(twice, { dedupe: false })).length, 2);
  assert.equal(urisToAdd(planImport([match('a'), match('a', { forced: true })])).length, 2);
});

test('failed tracks keep a URI so they can be retried', () => {
  const report = buildImportReport(planImport([match('a')]), { succeededChunks: [], failedChunks: [{ index: 0, error: 'x' }] });
  assert.equal(report.failed[0].uri, 'spotify:track:a');
  const after = applyRetryResult(report, ok);
  assert.equal(after.counts.added, 1);
  assert.equal(after.counts.failed, 0);
});

test('the user can rescue a song that was not found', () => {
  const results = [{ status: 'notfound', chosen: null, parsedSong: { title: 'x' } }];
  assert.equal(planImport(applyReview(results, {}))[0].action, 'missing');
  assert.deepEqual(urisToAdd(planImport(applyReview(results, { 0: { chosen: { id: 'found' } } }))), ['spotify:track:found']);
});

test('duplicates are skipped automatically only when the match is certain', () => {
  const results = [match('a'), match('a'), { status: 'review', chosen: null, topCandidates: [{ id: 'a' }] }];
  const out = applyDuplicates(results, {}, { exact: [1, 2] });
  assert.deepEqual(out.reviewState, { 1: { skipped: true, isDuplicate: true } });
  assert.equal(out.results[1].duplicateNote, 'Repeated in this list');
});

test('rechecking duplicates keeps user decisions and drops stale automatic ones', () => {
  const before = { 0: { skipped: true, isDuplicate: true }, 1: { chosen: { id: 'b' } } };
  assert.deepEqual(applyDuplicates([match('a'), match('b')], before, null).reviewState, { 1: { chosen: { id: 'b' } } });
});

test('only unsearched and failed songs are searched again', () => {
  assert.deepEqual(pendingIndexes([1, 2, 3], [match('a'), { status: 'error' }]), [1, 2]);
});

test('raw text follows the song, not the line number', () => {
  const songs = assignRawText([{ title: 'Yellow' }, { title: 'Hello' }], 'my favourites:\nHello live\nYellow');
  assert.deepEqual(songs.map((s) => s.rawText), ['Yellow', 'Hello live']);
});

test('confidence is reported as a percentage', () => {
  assert.equal(summarizeRun([{ topCandidateScore: 0.9 }]).avgTopConfidence, 90);
});

test('CSV export quotes values and defuses formulas', () => {
  const report = buildImportReport(planImport([match('a', { chosen: { id: 'a', title: '=SUM(1)', artists: 'A, "B"' } })]), ok);
  assert.equal(reportToCsv(report).split('\r\n')[1], `Added,'=SUM(1),"A, ""B""",,https://open.spotify.com/track/a,`);
});
