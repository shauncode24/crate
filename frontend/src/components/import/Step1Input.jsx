import { useEffect, useRef, useState } from 'react';
import { extractSongs, extractSongsBasic } from '../../extraction/extract.js';
import { formatErrorMessage } from '../../lib/errors.js';
import { MAX_FILE_BYTES, MAX_SONGS, nameFromFile, readSongFile } from '../../lib/importFile.js';
import RecentImports from './RecentImports.jsx';
import './Step1Input.css';

const MAX_CHARS = 20000;
const OFFER_SKIP_AFTER_MS = 4000;

/** Paste text or open a file, then turn it into a list of songs. */
export default function Step1Input({ pipeline }) {
  const { rawInput, patch, acceptExtraction, setSongs } = pipeline;
  const [loading, setLoading] = useState(false);
  const [offerSkip, setOfferSkip] = useState(false);
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef(null);
  const abort = useRef(null);

  const tooLong = rawInput.length > MAX_CHARS;
  const canSubmit = Boolean(rawInput.trim()) && !tooLong && !loading;

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setOfferSkip(true), OFFER_SKIP_AFTER_MS);
    return () => { clearTimeout(timer); setOfferSkip(false); };
  }, [loading]);

  useEffect(() => () => abort.current?.abort(), []);

  function accept(result) {
    if (!result.songs.length) throw new Error('No songs found in this text. Try one song per line, like: Title - Artist');
    acceptExtraction(rawInput, { ...result, songs: result.songs.slice(0, MAX_SONGS) });
  }

  async function handleExtract() {
    if (!canSubmit) return;
    const controller = new AbortController();
    abort.current = controller;
    setLoading(true);
    setError(null);
    try {
      accept(await extractSongs(rawInput, { signal: controller.signal }));
    } catch (err) {
      if (!controller.signal.aborted) setError(formatErrorMessage(err));
    } finally {
      if (abort.current === controller) setLoading(false);
    }
  }

  async function handleSkipAi() {
    try {
      const result = await extractSongsBasic(rawInput);
      abort.current?.abort();
      accept(result);
    } catch (err) {
      setError(formatErrorMessage(err));   // the AI request carries on
    }
  }

  async function openFile(file) {
    if (!file || loading) return;
    setError(null);
    if (file.size > MAX_FILE_BYTES) { setError('That file is too large (5 MB at most).'); return; }
    const result = readSongFile(file.name, await file.text());
    if (result.text !== undefined) {
      if (result.text.includes('\0')) setError('That does not look like a text file. Use .txt, .csv or .m3u.');
      else patch({ rawInput: result.text });
      return;
    }
    setSongs(result.songs, {
      rawInput: '',
      suggestedName: nameFromFile(file.name),
      suggestedDesc: '',
      notice: result.truncated ? `Only the first ${MAX_SONGS.toLocaleString()} songs of ${file.name} were loaded.` : null,
    });
  }

  return (
    <div className="step1__container">
      <div
        className={`step1__form-card ${dragging ? 'step1__form-card--dragging' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragging(false);
          openFile(e.dataTransfer.files[0]);
        }}
      >
        <div className="step1__intro">
          <h1 className="step1__title">Got a list of songs?</h1>
          <p className="step1__subtitle" id="step1-help">
            Paste messy text, a numbered list or a rambling paragraph. Or drop in a file: Shazam and Exportify CSV, M3U or plain text.
          </p>
        </div>

        <div className="step1__textarea-wrapper">
          <textarea
            className="step1__textarea"
            value={rawInput}
            onChange={(e) => patch({ rawInput: e.target.value })}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handleExtract(); }
            }}
            placeholder={'e.g.\nBohemian Rhapsody - Queen\nHotel California - Eagles'}
            aria-label="Your list of songs"
            aria-describedby="step1-help"
            spellCheck={false}
            disabled={loading}
            autoFocus
          />

          <div className="step1__counter-row">
            <span className="step1__shortcut-tip">Ctrl + Enter to submit</span>
            <span className={`step1__char-count ${tooLong ? 'step1__char-count--over' : ''}`}>
              {rawInput.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} chars
            </span>
          </div>
        </div>

        <div className="step1__actions">
          <div className="step1__buttons">
            <input
              ref={fileInput}
              type="file"
              accept=".txt,.csv,.tsv,.m3u,.m3u8,text/plain,text/csv"
              hidden
              onChange={(e) => { openFile(e.target.files[0]); e.target.value = ''; }}
            />
            <button type="button" className="step1__file" onClick={() => fileInput.current.click()} disabled={loading}>
              Open a file
            </button>
            {loading && (
              <button type="button" className="step1__file" onClick={() => { abort.current.abort(); setLoading(false); }}>
                Cancel
              </button>
            )}
            <button type="button" className="step1__submit" onClick={handleExtract} disabled={!canSubmit}>
              {loading && <span className="step1__spinner" aria-hidden="true" />}
              {loading ? 'Extracting…' : 'Extract Songs'}
            </button>
          </div>
          {loading && offerSkip && (
            <p className="step1__hint" role="status">
              AI can take up to a minute. Already one song per line?{' '}
              <button type="button" className="step1__link" onClick={handleSkipAi}>Read it without AI</button>
            </p>
          )}
          {error && <p className="step1__error" role="alert">{error}</p>}
        </div>
      </div>

      <RecentImports />
    </div>
  );
}
