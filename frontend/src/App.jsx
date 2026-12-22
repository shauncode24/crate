import { useEffect, useState } from 'react';
import {
  loginWithSpotify,
  handleAuthCallback,
  getValidAccessToken,
  isLoggedIn,
  clearTokens,
} from './auth/spotifyAuth.js';

import WelcomeScreen from './components/welcome/WelcomeScreen.jsx';
// The playground component is unused, but live screens rely on its :root and
// .resolve-btn styles.
import './components/resolverPlayground.css';
import './App.css';
import ImportPage from './pages/ImportPage.jsx';
import { formatErrorMessage } from './lib/errors.js';

let isAuthCallbackStarted = false;

export default function App() {
  const [authStatus, setAuthStatus] = useState('checking'); // checking | logged-in | logged-out | error
  const [profile, setProfile]       = useState(null);
  const [error, setError]           = useState(null);

  async function handleFetchProfile() {
    setError(null);
    try {
      const token = await getValidAccessToken();
      const res = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Spotify returned ${res.status}`);
      setProfile(await res.json());
    } catch (err) {
      setError(formatErrorMessage(err));
    }
  }

  useEffect(() => {
    async function init() {
      try {
        if (window.location.pathname === '/callback') {
          if (isAuthCallbackStarted) return;
          isAuthCallbackStarted = true;
          
          const handled = await handleAuthCallback();
          if (handled) {
            window.location.href = '/';
            return;
          }
        }
        if (isLoggedIn()) {
          setAuthStatus('logged-in');
          handleFetchProfile();
        } else {
          setAuthStatus('logged-out');
        }
      } catch (err) {
        setError(formatErrorMessage(err));
        setAuthStatus('error');
      }
    }
    init();
  }, []);

  function handleLogout() {
    isAuthCallbackStarted = false;
    clearTokens();
    setProfile(null);
    setAuthStatus('logged-out');
  }

  // ── Not logged in yet: show the welcome / login screen ──
  if (authStatus === 'checking' || authStatus === 'logged-out' || authStatus === 'error') {
    return (
      <WelcomeScreen
        authStatus={authStatus}
        error={error}
        onLogin={loginWithSpotify}
      />
    );
  }

  // ── Logged in: render the ImportPage flow directly ──
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <ImportPage
          isLoggedIn={true}
          profile={profile}
          onLogout={handleLogout}
        />
      </main>
    </div>
  );
}
