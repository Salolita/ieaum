import { createRoot } from 'react-dom/client';
import { QuizPanel } from '../portal/client/components/QuizPanel';
import '../portal/client/index.css';

export function mountQuizManagement(container: HTMLElement, showSamples: boolean) {
  createRoot(container).render(
    <div className="solver-panel p-5 sm:p-7">
      <QuizPanel role="teacher" management showSamples={showSamples} />
    </div>,
  );
}
