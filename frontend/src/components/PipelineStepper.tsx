export const PHASES = [
  { id: 1, label: 'Upload', short: 'Upload' },
  { id: 2, label: 'Authenticité', short: 'Auth.' },
  { id: 3, label: 'Prix', short: 'Prix' },
  { id: 4, label: 'Post', short: 'Post' },
  { id: 5, label: 'Smart Contract', short: 'SC' },
  { id: 6, label: 'Enchère', short: 'Enchère' },
];

interface PipelineStepperProps {
  currentPhase: number;
  activeStep?: number;
  onStepClick?: (step: number) => void;
}

export function PipelineStepper({ currentPhase, activeStep, onStepClick }: PipelineStepperProps) {
  const viewStep = activeStep ?? currentPhase;
  return (
    <div className="pipeline-stepper">
      {PHASES.map(({ id, label }) => {
        const done = currentPhase > id;
        const active = viewStep === id;
        const clickable = onStepClick != null;
        const content = (
          <>
            <span className="step-num">{done ? '✓' : id}</span>
            <span className="step-label">{label}</span>
          </>
        );
        return (
          <div
            key={id}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => onStepClick(id) : undefined}
            onKeyDown={clickable ? (e) => e.key === 'Enter' && onStepClick?.(id) : undefined}
            className={`step ${done ? 'done' : ''} ${active ? 'active' : ''} ${clickable ? 'clickable' : ''}`}
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}
