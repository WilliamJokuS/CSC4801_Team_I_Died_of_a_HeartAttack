/**
 * Regression test for Audit Issue #22 (Team 7 / Zzz):
 * Every relative file link in README.md must resolve to an existing file or directory
 * in the repository (e.g., no dead link to .github/ISSUE_TEMPLATE/audit_bug_report.yml).
 *
 * Scope: FP-DOC-2, FP-SUB-1.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');

describe('Audit Issue #22: README.md relative links', () => {
  it('(FP-DOC-2, FP-SUB-1): every relative markdown link in README.md resolves to an existing path', () => {
    const readme = readFileSync(resolve(REPO_ROOT, 'README.md'), 'utf8');
    const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
    const missing: string[] = [];

    for (const match of readme.matchAll(linkPattern)) {
      const rawTarget = match[1].trim();
      if (/^(https?:|mailto:|#)/i.test(rawTarget)) {
        continue;
      }
      const pathOnly = rawTarget.split('#')[0];
      if (!pathOnly) {
        continue;
      }
      const resolved = resolve(REPO_ROOT, pathOnly);
      if (!existsSync(resolved)) {
        missing.push(rawTarget);
      }
    }

    expect(missing, `Broken relative links in README.md: ${missing.join(', ')}`).toEqual([]);
  });
});
