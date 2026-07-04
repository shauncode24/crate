import { useState } from 'react';
import { extractSongs } from '../../extraction/extract.js';
import { formatErrorMessage } from '../../lib/errors.js';
import './Step1Input.css';

/**
 * Step1Input — paste + AI extraction screen.
 *
 * Same functionality as the original inline block in importPipeline.jsx:
 *   - holds rawInput locally
 *   - calls extractSongs(rawInput) on submit
 *   - on success, hands (rawText, result) up to the parent via onExtracted()
 *
 * Props:
 *   onExtracted(rawText, result) — called with the raw input text and the
 *                                   extractSongs() result
 */
export default function Step1Input({ onExtracted }) {
  const [rawInput, setRawInput] = useState('');
  const [status, setStatus] = useState('idle'); // idle | loading | error
  const [error, setError] = useState(null);

  async function handleExtract() {
    if (!rawInput.trim() || rawInput.length > 20000 || status === 'loading') return;
    setStatus('loading');
    setError(null);
    try {
      const result = await extractSongs(rawInput);
      onExtracted(rawInput, result);
    } catch (err) {
      setError(formatErrorMessage(err));
      setStatus('error');
      return;
    }
    setStatus('idle');
  }

  function handleKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      if (rawInput.trim() && rawInput.length <= 20000 && status !== 'loading') {
        e.preventDefault();
        handleExtract();
      }
    }
  }

  return (
    <div className="step1__container">
      <div className="step1__form-card">
        <div className="step1__intro">
          <h2 className="step1__title">Got a list of songs?</h2>
          <p className="step1__subtitle">
            Paste it below. Works with messy text, numbered lists, even rambling paragraphs.
          </p>
        </div>

        <div className="step1__textarea-wrapper">
          <textarea
            className="step1__textarea"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={'e.g.\nBohemian Rhapsody - Queen\nHotel California - Eagles'}
            spellCheck={false}
            disabled={status === 'loading'}
          />
          
          <div className="step1__counter-row">
            <span className="step1__shortcut-tip">Press Ctrl + Enter to submit</span>
            <span className={`step1__char-count ${rawInput.length > 20000 ? 'step1__char-count--over' : ''}`}>
              {rawInput.length.toLocaleString()} / 20,000 chars
            </span>
          </div>
        </div>

        <div className="step1__actions">
          <button
            className="step1__submit"
            onClick={handleExtract}
            disabled={!rawInput.trim() || rawInput.length > 20000 || status === 'loading'}
          >
            {status === 'loading' && <span className="step1__spinner" aria-hidden="true" />}
            {status === 'loading' ? 'Extracting…' : 'Extract Songs'}
          </button>
          {status === 'error' && <p className="step1__error">{error}</p>}
        </div>
      </div>
    </div>
  );
}