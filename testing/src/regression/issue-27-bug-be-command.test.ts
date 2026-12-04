/**
 * Regression test for Audit Issue #27:
 * Documented backend "BUG-BE" regression command in backend/README.md runs zero tests
 * and exits 0 because no test title in testing/src/regression/ contains "BUG-BE".
 *
 * Scope: PEER_REVIEW.md §2 (documented behavior exposed to users), FP-TEST-1.
 * Target file: backend/README.md
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, '..', '..', '..');

describe('Audit Issue #27: Documented backend regression filter matches real tests', () => {
  it('every vitest -t filter documented in backend/README.md for src/regression matches at least one test title', () => {
    const readme = readFileSync(resolve(REPO_ROOT, 'backend', 'README.md'), 'utf8');
    const filterMatches = [...readme.matchAll(/vitest(?:\.mjs)?\s+run[^\n]*src\/regression[^\n]*-t\s+(['"]?)([^\s'"]+)\1/g)];

    const testFiles = readdirSync(THIS_DIR).filter(
      (name) => /\.test\.tsx?$/.test(name) && name !== 'issue-27-bug-be-command.test.ts',
    );
    const titles: string[] = [];
    for (const file of testFiles) {
      const src = readFileSync(resolve(THIS_DIR, file), 'utf8');
      for (const m of src.matchAll(/\b(?:describe|it|test)\(\s*(['"`])([^'"`]+)\1/g)) {
        titles.push(m[2]);
      }
    }

    for (const match of filterMatches) {
      const pattern = match[2];
      const regex = new RegExp(pattern);
      const matched = titles.filter((t) => regex.test(t));
      expect(
        matched.length,
        `backend/README.md documents "-t ${pattern}" for src/regression, but 0 test titles match /${pattern}/`,
      ).toBeGreaterThan(0);
    }
  });
});
