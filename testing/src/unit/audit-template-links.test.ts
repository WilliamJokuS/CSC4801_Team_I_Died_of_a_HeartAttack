import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('FP-DOC-2: README links to the four existing audit issue forms (audit #22)', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const links = [...readme.matchAll(/\]\((\.github\/ISSUE_TEMPLATE\/[^)]+)\)/g)].map((match) => match[1]);
  expect(links.sort()).toEqual(
    ['environment', 'functional', 'performance', 'security'].map(
      (type) => `.github/ISSUE_TEMPLATE/bug_report_${type}.yml`,
    ),
  );
  for (const link of links) expect(existsSync(join(root, link)), link).toBe(true);
});
