import splashUrl from '../assets/splash.png';

interface Props {
  message?: string;
}

export function SplashScreen({ message = 'Loading…' }: Props) {
  return (
    <div className="splash-screen" role="status" aria-live="polite">
      <img className="splash-image" src={splashUrl} alt="Agenda 123" />
      <div className="splash-message">{message}</div>
    </div>
  );
}
