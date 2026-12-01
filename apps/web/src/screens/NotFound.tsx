import { Button } from '@rivervanta/ui';
import { navigate } from '../lib/router';

export default function NotFound() {
  return (
    <div className="grid min-h-[50vh] place-items-center text-center">
      <div>
        <div className="font-mono text-sm text-faint">404</div>
        <h1 className="mt-2 text-xl font-semibold text-text">Page not found</h1>
        <Button className="mt-4" variant="secondary" onClick={() => navigate('/')}>
          Go home
        </Button>
      </div>
    </div>
  );
}
