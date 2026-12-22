import { useEffect, useState } from 'react';
import {
  SESSION_EXPIRED_EVENT,
  loginWithSpotify,
  handleAuthCallback,
  isLoggedIn,
  clearTokens,
} from './auth/spotifyAuth.js';
import { fetchProfile } from './api/spotifyApi.js';
import { formatErrorMessage } from './lib/errors.js';
import { clearHistory } from './lib/history.js';
import { clearSession } from './lib/session.js';
import ErrorBoundary from './components/ui/ErrorBoundary.jsx';
import WelcomeScreen from './components/welcome/WelcomeScreen.jsx';
import ImportPage from './pages/ImportPage.jsx';

let isAuthCallbackStarted = false;

export default function App() {
  const [authStatus, setAuthStatus] = useState('checking'); // checking | logged-in | logged-out | error
  const [profile, setProfile]       = useState(null);
  const [error, setError]           = useState(null);

  useEffect(() => {
    async function init() {
      try {
        if (window.location.pathname === '/callback') {
          if (isAuthCallbackStarted) return;
          isAuthCallbackStarted = true;

          if (await handleAuthCallback()) {
            window.location.replace('/');
            return;
          }
        }
        if (!isLoggedIn()) {
          setAuthStatus('logged-out');
          return;
        }
        setAuthStatus('logged-in');
        fetchProfile().then(setProfile, (err) => setError(formatErrorMessage(err)));
      } catch (err) {
        setError(formatErrorMessage(err));
        setAuthStatus('error');
      }
    }
    init();
  }, []);

  useEffect(() => {
    function onExpired() {
      setProfile(null);
      setError('Your Spotify login has expired. Log in again to continue: your list is saved.');
      setAuthStatus('error');
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  async function handleLogout() {
    isAuthCallbackStarted = false;
    clearTokens();
    clearHistory();   // the next person on this browser should not see it
    setProfile(null);
    setError(null);
    setAuthStatus('logged-out');
    // After the import page is gone, so that it cannot save the session again.
    setTimeout(clearSession, 500);
  }

  return (
    <ErrorBoundary>
      {authStatus === 'logged-in' ? (
        <ImportPage profile={profile} profileError={error} onLogout={handleLogout} />
      ) : (
        <WelcomeScreen authStatus={authStatus} error={error} onLogin={loginWithSpotify} />
      )}
    </ErrorBoundary>
  );
}
