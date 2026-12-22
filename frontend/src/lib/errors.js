/** Turn any thrown value into one sentence a person can act on. */

const RULES = [
  // [pattern, message]. The first match wins.
  [/gemini.*(429|quota)|quota.*(429|gemini)|generativelanguage|resource_exhausted/i,
    'The AI has reached its usage limit. Wait a minute and try again, or put one song per line and read the list without AI.'],
  [/spotify.*(rate.?limit|\b429\b)|(rate.?limit|\b429\b).*spotify/i,
    'Spotify is limiting requests right now. Wait a minute and try again.'],
  [/rate.?limit|too many requests|\b429\b/i, 'Too many requests. Wait a minute and try again.'],
  [/^failed to fetch$|networkerror|load failed|\bcors\b/i,
    'Could not connect. Check your internet connection and that the Crate server is running.'],
  [/\b504\b|gateway timeout/i, 'The server took too long to answer. Try again with fewer songs.'],
  [/^(backend|spotify api) error 50[0-9]$|internal server error|bad gateway/i,
    'Something went wrong on the server. Please try again shortly.'],
  [/^(backend|spotify api) error 403$|^forbidden$|insufficient client scope/i,
    'Spotify did not allow this. Log out and in again, and check that you can edit the playlist.'],
];

const MAX_LENGTH = 200;

/** Some services wrap the message in JSON, sometimes behind a prefix. */
function unwrapJson(message) {
  const start = message.indexOf('{');
  const end = message.lastIndexOf('}');
  if (start === -1 || end < start) return message;
  try {
    const body = JSON.parse(message.slice(start, end + 1));
    const inner = body.error?.message ?? body.message ?? body.detail;
    return typeof inner === 'string' ? inner : message;
  } catch {
    return message;
  }
}

export function formatErrorMessage(error) {
  if (!error) return 'An unexpected error occurred.';
  const raw = typeof error === 'string' ? error : (error.message || String(error));
  const message = unwrapJson(raw.trim());
  const rule = RULES.find(([pattern]) => pattern.test(message));
  if (rule) return rule[1];
  return message.length > MAX_LENGTH ? `${message.slice(0, MAX_LENGTH - 3)}...` : message;
}
