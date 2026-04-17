import splashUrl from '../assets/splash.png';

interface Props {
  message?: string;
  /** When true, the splash shows a pulsing "press any key" hint. */
  ready?: boolean;
}

export function SplashScreen({ message = 'Loading…', ready = false }: Props) {
  return (
    <div className="splash-screen" role="status" aria-live="polite">
      <img className="splash-image" src={splashUrl} alt="Agenda 123" />
      <div className={`splash-message ${ready ? 'splash-message-ready' : ''}`}>
        {message}
      </div>
    </div>
  );
}
