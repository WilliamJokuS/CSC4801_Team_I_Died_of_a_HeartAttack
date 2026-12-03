/**
 * Regression test for in-container `npm --prefix /app/testing run test:bugs` failure:
 * Dockerfile must COPY `reference/`, `specs/`, and `LICENSE` into `/app` (and `.dockerignore`
 * must not exclude them) so all relative links checked by `issue-22-readme-links.test.ts`
 * exist inside the built container image, matching INSTALL.md §8.
 *
 * Scope: FP-SUB-1, FP-DOC-1.
 * Target file: Dockerfile
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');

function parseCopyInstruction(rest: string): { sources: string[]; dest: string } | null {
  const trimmed = rest.trim();
  const withoutFlags = trimmed.replace(/^(?:--\S+\s+)+/, '').trim();
  if (!withoutFlags) {
    return null;
  }

  let tokens: string[];
  if (withoutFlags.startsWith('[')) {
    try {
      const parsed = JSON.parse(withoutFlags);
      if (!Array.isArray(parsed) || parsed.length < 2 || !parsed.every((v) => typeof v === 'string')) {
        return null;
      }
      tokens = parsed;
    } catch {
      return null;
    }
  } else {
    tokens = withoutFlags.split(/\s+/);
    if (tokens.length < 2) {
      return null;
    }
  }

  return {
    sources: tokens.slice(0, -1),
    dest: tokens[tokens.length - 1],
  };
}

function extractAppTargets(dockerfileContent: string): { targets: Set<string>; copiesWholeContextToApp: boolean } {
  const logicalLines = dockerfileContent.replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  const targets = new Set<string>();
  let copiesWholeContextToApp = false;
  let workdir = '/';

  for (const rawLine of logicalLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const workdirMatch = /^WORKDIR\s+(.+)$/i.exec(trimmed);
    if (workdirMatch) {
      const nextDir = workdirMatch[1].trim();
      workdir = nextDir.startsWith('/') ? posix.normalize(nextDir) : posix.resolve(workdir, nextDir);
      continue;
    }

    const copyMatch = /^COPY\s+(.+)$/i.exec(trimmed);
    if (!copyMatch) {
      continue;
    }

    const parsed = parseCopyInstruction(copyMatch[1]);
    if (!parsed) {
      continue;
    }

    const destIsDir = parsed.dest === '.' || parsed.dest === './' || parsed.dest.endsWith('/');
    const resolvedDest = parsed.dest.startsWith('/')
      ? posix.normalize(parsed.dest)
      : posix.resolve(workdir, parsed.dest);

    for (const rawSrc of parsed.sources) {
      const src = rawSrc.replace(/^\.\//, '').replace(/\/+$/, '');
      if (src === '.' || src === '') {
        if (resolvedDest === '/app') {
          copiesWholeContextToApp = true;
        }
        continue;
      }

      const hostPath = resolve(REPO_ROOT, src);
      const isDirSource = existsSync(hostPath) && statSync(hostPath).isDirectory();

      // In Docker, COPY <dir> <dest> copies the directory's contents directly into <dest>,
      // whereas COPY <file> <dest>/ (or multiple sources) places the file at <dest>/<basename>.
      const targetPath = isDirSource
        ? resolvedDest
        : destIsDir || parsed.sources.length > 1
          ? posix.join(resolvedDest, posix.basename(src))
          : resolvedDest;

      if (targetPath.startsWith('/app/')) {
        targets.add(targetPath.slice('/app/'.length));
      }
    }
  }

  return { targets, copiesWholeContextToApp };
}

describe('Dockerfile copies paths required by test:bugs in container', () => {
  it('(FP-SUB-1, FP-DOC-1): Dockerfile copies reference, specs, and LICENSE into /app and .dockerignore does not exclude them', () => {
    const dockerfile = readFileSync(resolve(REPO_ROOT, 'Dockerfile'), 'utf8');
    const dockerignore = readFileSync(resolve(REPO_ROOT, '.dockerignore'), 'utf8');
    const { targets, copiesWholeContextToApp } = extractAppTargets(dockerfile);

    for (const requiredPath of ['reference', 'specs', 'LICENSE']) {
      expect(
        copiesWholeContextToApp || targets.has(requiredPath),
        `Dockerfile must COPY ${requiredPath} into /app/${requiredPath}`,
      ).toBe(true);
    }

    const ignoredPatterns = dockerignore
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && !line.startsWith('!'))
      .map((line) => line.replace(/^\.\//, '').replace(/\/+$/, ''));

    for (const requiredPath of ['reference', 'specs', 'LICENSE']) {
      expect(
        ignoredPatterns.includes(requiredPath),
        `.dockerignore must not exclude ${requiredPath}`,
      ).toBe(false);
    }
  });
});
