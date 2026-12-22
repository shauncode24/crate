import { Component } from 'react';
import { clearSession } from '../../lib/session.js';
import './ErrorBoundary.css';

/** Last resort: without it a rendering error leaves a blank page. */
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error('Unexpected rendering error:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Something broke</h1>
        <p>Reload to pick up where you left off. If it happens again, start fresh: this clears the current list, not your playlists.</p>
        <div className="crash__actions">
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
          <button type="button" onClick={async () => { await clearSession(); window.location.reload(); }}>Start fresh</button>
        </div>
      </div>
    );
  }
}
