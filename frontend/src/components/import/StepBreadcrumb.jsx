import { Fragment } from 'react';
import './StepBreadcrumb.css';

const STEPS = [
  { id: 'input',   label: 'Input'   },
  { id: 'resolve', label: 'Match'   },
  { id: 'preview', label: 'Review'  },
  { id: 'report',  label: 'Report'  },
];

/** Progress through the import. Earlier steps can be reopened without losing work. */
export default function StepBreadcrumb({ current, canOpen, onOpen, onReset }) {
  const currentIdx = STEPS.findIndex((s) => s.id === current);

  return (
    <div className="step-breadcrumb-wrap">
      <nav className="step-breadcrumb" aria-label="Import steps">
        {STEPS.map((step, idx) => (
          <Fragment key={step.id}>
            <button
              type="button"
              onClick={() => onOpen(step.id)}
              disabled={!canOpen(step.id)}
              aria-current={step.id === current ? 'step' : undefined}
              className={`step-pill ${step.id === current ? 'step-pill--active' : ''} ${idx < currentIdx ? 'step-pill--done' : ''}`}
            >
              {step.label}
            </button>
            {idx < STEPS.length - 1 && <span className="step-breadcrumb__sep" aria-hidden="true" />}
          </Fragment>
        ))}
      </nav>

      {currentIdx > 0 && currentIdx < STEPS.length - 1 && (
        <button type="button" className="step-breadcrumb__reset" onClick={onReset}>
          Start over
        </button>
      )}
    </div>
  );
}
