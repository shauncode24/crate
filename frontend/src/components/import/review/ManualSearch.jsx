import { useState } from 'react';
import { formatErrorMessage } from '../../../lib/errors.js';

/** Free-text Spotify search. Hands the tracks it finds to onResults. */
export default function ManualSearch({ initialText = '', label, autoFocus = false, onSearch, onResults }) {
  const [text, setText] = useState(initialText);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);   // { error?: bool, text }

  async function handleSubmit(e) {
    e.preventDefault();
    const query = text.trim();
    if (!query || loading) return;
    setLoading(true);
    setMessage(null);
    try {
      const tracks = await onSearch(query);
      if (tracks.length === 0) setMessage({ text: `Nothing on Spotify for "${query}". Try fewer words.` });
      else onResults(tracks);
    } catch (err) {
      setMessage({ error: true, text: formatErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="review-manual-search-box" onSubmit={handleSubmit}>
      <div className="review-manual-search-box__row">
        <input
          type="search"
          className="review-manual-input"
          aria-label={label}
          placeholder="Title, artist or both"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus={autoFocus}
        />
        <button type="submit" className="review-manual-btn" disabled={loading || !text.trim()}>
          {loading ? 'Searching…' : 'Search'}
        </button>
      </div>
      {message && (
        <p className={message.error ? 'review-manual-error' : 'review-manual-notice'} role="status">{message.text}</p>
      )}
    </form>
  );
}
