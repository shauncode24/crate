import './Step4Report.css';
import ImportHeader from './report/ImportHeader.jsx';
import ReportTabPanel from './report/ReportTabPanel.jsx';
import ReportFooterActions from './report/ReportFooterActions.jsx';

/** Outcome of the import, with ways to fix what went wrong. */
export default function Step4Report({ pipeline }) {
  const { committing, report } = pipeline;

  if (committing || !report) {
    return (
      <div className="rpt-loading" role="status">
        <div className="rpt-loading__spinner" aria-hidden="true" />
        <h1 className="rpt-loading__title">Adding songs to Spotify…</h1>
        <p className="rpt-loading__sub">Please keep this page open.</p>
      </div>
    );
  }

  const hasFailures = report.failed.length > 0;

  return (
    <div className="rpt">
      <ImportHeader
        addedCount={report.counts.added}
        playlistId={pipeline.playlistId}
        playlistName={pipeline.playlistName}
        hasFailures={hasFailures}
      />
      <ReportTabPanel report={report} onRetry={pipeline.retryFailed} />
      <ReportFooterActions
        report={report}
        hasFailures={hasFailures}
        missingCount={report.notFound.length}
        onRetry={pipeline.retryFailed}
        onFixMissing={pipeline.fixMissing}
        onReset={pipeline.reset}
      />
    </div>
  );
}
