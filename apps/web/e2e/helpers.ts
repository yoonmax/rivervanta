import { expect, type Page } from '@playwright/test';

/** Collects uncaught errors and console errors; call `assertClean()` at the end of a test. */
export function watchErrors(page: Page): { assertClean: () => void } {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return { assertClean: () => expect(errors, errors.join('\n')).toEqual([]) };
}
