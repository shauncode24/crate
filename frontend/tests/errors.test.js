import test from 'node:test';
import assert from 'node:assert/strict';
import { formatErrorMessage } from '../src/lib/errors.js';

const says = (input, pattern) => assert.match(formatErrorMessage(new Error(input)), pattern);

test('known failures become advice', () => {
  says('Gemini quota exceeded (429). Please wait and try again.', /AI has reached/);
  says("Spotify rate-limited 'Hello' after 3 retries.", /Spotify is limiting/);
  says('Failed to fetch', /Could not connect/);
  says('Backend error 500', /on the server/);
  says('Spotify API error 403', /did not allow/);
});

test('numbers in ordinary messages are not mistaken for status codes', () => {
  const message = 'maximum 500 songs per request';
  assert.equal(formatErrorMessage(new Error(message)), message);
});

test('messages are unwrapped from JSON and shortened', () => {
  assert.equal(formatErrorMessage('Token exchange failed: {"error":{"message":"Bad code"}}'), 'Bad code');
  assert.equal(formatErrorMessage('x'.repeat(300)).length, 200);
  assert.equal(formatErrorMessage(null), 'An unexpected error occurred.');
});
