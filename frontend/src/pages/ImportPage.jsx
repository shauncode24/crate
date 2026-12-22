import TopNav         from '../components/layout/TopNav.jsx';
import StepBreadcrumb from '../components/import/StepBreadcrumb.jsx';
import Step1Input     from '../components/import/Step1Input.jsx';
import Step2Resolve   from '../components/import/Step2Resolve.jsx';
import Step3Preview   from '../components/import/Step3Preview.jsx';
import Step4Report    from '../components/import/Step4Report.jsx';
import { useImportPipeline } from '../components/import/useImportPipeline.js';

export default function ImportPage({ profile, profileError, onLogout }) {
  const pipeline = useImportPipeline();
  const { activeStep } = pipeline;

  return (
    <div className="import-page">
      <TopNav displayName={profile?.display_name} onLogout={onLogout} />

      <main className="import-page__inner">
        {profileError && (
          <p className="page-notice page-notice--danger" role="alert">
            Could not load your Spotify profile: {profileError}
          </p>
        )}

        <StepBreadcrumb
          current={activeStep}
          canOpen={pipeline.canOpen}
          onOpen={pipeline.goTo}
          onReset={pipeline.reset}
        />

        {pipeline.notice && (
          <p className="page-notice" role="status">
            <span>{pipeline.notice}</span>
            <button type="button" className="page-notice__close" aria-label="Dismiss" onClick={() => pipeline.patch({ notice: null })}>
              &times;
            </button>
          </p>
        )}

        {/* Wait for the saved session, so the input step does not flash. */}
        {pipeline.ready && activeStep === 'input' && <Step1Input pipeline={pipeline} />}
        {activeStep === 'resolve' && <Step2Resolve pipeline={pipeline} />}
        {activeStep === 'preview' && <Step3Preview pipeline={pipeline} />}
        {activeStep === 'report' && <Step4Report pipeline={pipeline} />}
      </main>
    </div>
  );
}
