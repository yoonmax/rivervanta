import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default function globalSetup(): void {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  execSync('pnpm exec tsx e2e/make-fixtures.ts', { cwd, stdio: 'inherit' });
}
