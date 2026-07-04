import { useState, useEffect } from 'react';
import './HelpGuide.css';

/**
 * HelpGuide — a question mark button (inline or floating) that opens
 * a premium, glassmorphic modal explaining why Crate exists and its step-by-step usage.
 */
export default function HelpGuide({ inline = false }) {
  const [isOpen, setIsOpen] = useState(false);

  // Close modal on escape key press
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Prevent background scroll when the modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  return (
    <>
      <button
        className={`help-guide-btn ${inline ? 'help-guide-btn--inline' : ''}`}
        onClick={() => setIsOpen(true)}
        aria-label="Open application user guide"
        title="How to use Crate"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </button>

      {isOpen && (
        <div className="help-modal-overlay" onClick={() => setIsOpen(false)} role="dialog" aria-modal="true">
          <div className="help-modal-card" onClick={(e) => e.stopPropagation()}>
            <button
              className="help-modal-close"
              onClick={() => setIsOpen(false)}
              aria-label="Close user guide"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            <div className="help-modal-header">
              <h2 className="help-modal-title">Welcome to Crate</h2>
              <p className="help-modal-tagline">Your workflow for converting raw tracklists into Spotify playlists.</p>
            </div>

            <div className="help-modal-body">
              {/* Section 1: Why Crate exists */}
              <section className="help-section help-section--intro">
                <h3 className="help-section-title">Why Crate Exists</h3>
                <div className="help-section-content">
                  <p>
                    Music recommendations, album charts, and tracklists are scattered everywhere — in blogs, articles, 
                    social media screenshots, chat messages, or plain text notes. 
                  </p>
                  <p>
                    Manually copying each track title, opening Spotify, searching for the song, and adding it to a playlist 
                    is slow and tedious. <strong>Crate solves this frustration.</strong>
                  </p>
                  <p>
                    By combining <strong>intelligent song extraction</strong> with the <strong>Spotify catalog search API</strong>, 
                    Crate processes unstructured lists of songs, finds exact match candidates, runs automatic deduplication, 
                    and saves complete playlists to your library in a single, streamlined pipeline.
                  </p>
                </div>
              </section>

              {/* Section 2: Step-by-Step Explanation */}
              <section className="help-section">
                <h3 className="help-section-title">Step-by-Step Process</h3>
                <div className="help-steps">
                  <div className="help-step">
                    <div className="help-step-badge">1</div>
                    <div className="help-step-icon">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                        <polyline points="14 2 14 8 20 8"/>
                        <line x1="16" y1="13" x2="8" y2="13"/>
                        <line x1="16" y1="17" x2="8" y2="17"/>
                        <circle cx="8" cy="9" r="1"/>
                      </svg>
                    </div>
                    <div className="help-step-text">
                      <h4>Paste Your Text</h4>
                      <p>
                        Paste any text containing song references. Crate handles messy lists, 
                        numbered charts, articles, and informal paragraphs.
                      </p>
                    </div>
                  </div>

                  <div className="help-step">
                    <div className="help-step-badge">2</div>
                    <div className="help-step-icon">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"/>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"/>
                      </svg>
                    </div>
                    <div className="help-step-text">
                      <h4>Resolve & Match</h4>
                      <p>
                        Crate processes the text to extract tracks/artists and performs parallel matches 
                        against Spotify. You can choose to create a <strong>New Playlist</strong> or select an 
                        <strong> Existing Playlist</strong>.
                      </p>
                    </div>
                  </div>

                  <div className="help-step">
                    <div className="help-step-badge">3</div>
                    <div className="help-step-icon">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                      </svg>
                    </div>
                    <div className="help-step-text">
                      <h4>Smart Deduplication</h4>
                      <p>
                        Toggle the deduplication option to scan your target playlist. If a song is already present, 
                        Crate will automatically filter or label it to avoid cluttering your library.
                      </p>
                    </div>
                  </div>

                  <div className="help-step">
                    <div className="help-step-badge">4</div>
                    <div className="help-step-icon">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/>
                        <circle cx="12" cy="12" r="3"/>
                      </svg>
                    </div>
                    <div className="help-step-text">
                      <h4>Preview & Fine-tune</h4>
                      <p>
                        Inspect the matches. If Crate found the wrong version or failed to match a track, 
                        use the manual search to swap matching options, or exclude the song entirely.
                      </p>
                    </div>
                  </div>

                  <div className="help-step">
                    <div className="help-step-badge">5</div>
                    <div className="help-step-icon">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                        <polyline points="7 10 12 15 17 10"/>
                        <line x1="12" y1="15" x2="12" y2="3"/>
                      </svg>
                    </div>
                    <div className="help-step-text">
                      <h4>Commit & Save</h4>
                      <p>
                        Press save. Crate creates the new playlist (or adds tracks to the existing one) 
                        and redirects you to open it directly inside the Spotify app.
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            </div>
            
            <div className="help-modal-footer">
              <button className="help-modal-btn-close" onClick={() => setIsOpen(false)}>
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
