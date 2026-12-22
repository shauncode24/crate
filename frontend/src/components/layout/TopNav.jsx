import './TopNav.css';
import ThemeToggle from '../ui/ThemeToggle.jsx';
import HelpGuide from '../help/HelpGuide.jsx';
import logoImg from '../../assets/logo.webp';

export default function TopNav({ displayName, onLogout }) {
  return (
    <header className="topnav">
      <div className="topnav__inner">
        <div className="topnav__brand">
          <div className="topnav__logo">
            <img
              src={logoImg}
              alt="Crate Logo"
              className="topnav__logo-img"
              style={{ width: '30px', height: '30px', objectFit: 'contain' }}
            />
          </div>
          <span className="topnav__name">Crate</span>
        </div>

        <div className="topnav__right">
          <ThemeToggle inline={true} />
          <HelpGuide inline={true} />
          
          <div className="topnav__user">

            <div className="topnav__avatar" aria-hidden="true">{displayName?.charAt(0).toUpperCase() || '♪'}</div>
            {displayName && <span className="topnav__username">{displayName}</span>}
          </div>
          <button type="button" className="topnav__logout" aria-label="Log out" onClick={onLogout}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span className="topnav__logout-text">Log out</span>
          </button>
        </div>
      </div>
    </header>
  );
}