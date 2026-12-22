import { reportToCsv } from '../../../lib/report.js';

function downloadCsv(report) {
  // The byte order mark makes Excel read the file as UTF-8.
  const url = URL.createObjectURL(new Blob(['\uFEFF', reportToCsv(report)], { type: 'text/csv' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'crate-import.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * ReportFooterActions
 * Renders retry buttons and reset flow triggers at the bottom.
 */
export default function ReportFooterActions({ report, hasFailures = false, missingCount = 0, onRetry, onFixMissing, onReset }) {
  return (
    <div className="rpt-footer">
      {hasFailures && (
        <button 
          type="button" 
          className="rpt-footer__retry-btn" 
          onClick={onRetry}
        >
          <svg className="rpt-footer__retry-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="23 4 23 10 17 10" />
            <polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          Retry failed tracks
        </button>
      )}

      {missingCount > 0 && (
        <button type="button" className="rpt-footer__reset-btn" onClick={onFixMissing}>
          Fix {missingCount === 1 ? 'the missing song' : `${missingCount} missing songs`}
        </button>
      )}

      <button type="button" className="rpt-footer__reset-btn" onClick={() => downloadCsv(report)}>
        Download as CSV
      </button>

      <button 
        type="button" 
        className="rpt-footer__reset-btn" 
        onClick={onReset}
      >
        Import another list
      </button>
    </div>
  );
}
