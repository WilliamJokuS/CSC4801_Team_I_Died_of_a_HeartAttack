// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #17 (Team 7 / Zzz):
 * Saving a job in a second tab must not overwrite/erase a job saved in the first tab.
 *
 * Scope: SPEC.md §5 ("browser-local saved jobs") & README.md Known Limitations.
 * Target file: frontend/src/hooks/useSavedJobs.ts
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import CandidateJobsView from '../../../frontend/src/pages/CandidateJobsView';
import { loadSavedJobIds } from '../../../frontend/src/lib/savedJobs';

const candUser = {
  id: 'cand-alice',
  email: 'alice@demo.test',
  role: 'Candidate' as const,
  display_name: 'Alice Tan',
  created_at: '2026-01-01T00:00:00Z',
};

const staticAuth = {
  user: candUser,
  isLoading: false,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  previewAs: () => {},
};

const sampleJobs = [
  {
    id: 'job-data-analyst',
    employer_id: 'emp-1',
    company_name: 'Acme Analytics',
    company_description: 'Analytics team',
    title: 'Data Analyst',
    description: 'Analyze datasets',
    required_skills: ['python', 'sql'],
    tags: ['Full-time'],
    created_at: '2026-01-01T00:00:00Z',
    match_score: 100,
    has_applied: true,
  },
  {
    id: 'job-backend-eng',
    employer_id: 'emp-1',
    company_name: 'Acme Analytics',
    company_description: 'Platform team',
    title: 'Backend Engineer',
    description: 'Build APIs',
    required_skills: ['python'],
    tags: ['Full-time'],
    created_at: '2026-01-02T00:00:00Z',
    match_score: 80,
    has_applied: false,
  },
];

beforeEach(() => {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true, writable: true });
  Object.defineProperty(window, 'localStorage', { value: mockStorage, configurable: true, writable: true });
});

afterEach(() => {
  cleanup();
});

describe('Audit Issue #17: Cross-tab saved jobs persistence', () => {
  it('(SPEC §5): saving a second job in another open tab preserves the job saved in the first tab', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/jobs')) {
        return new Response(JSON.stringify(sampleJobs), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/api/candidates/me/profile')) {
        return new Response(
          JSON.stringify({ user_id: candUser.id, display_name: candUser.display_name, skills: ['python', 'sql'], resume_text: '' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      // Mount two independent Find Jobs instances simulating two open tabs sharing localStorage.
      const tab1 = render(
        <ToastProvider>
          <AuthContext.Provider value={staticAuth}>
            <MemoryRouter initialEntries={['/candidate/jobs']}>
              <CandidateJobsView />
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>,
      );

      const tab2 = render(
        <ToastProvider>
          <AuthContext.Provider value={staticAuth}>
            <MemoryRouter initialEntries={['/candidate/jobs']}>
              <CandidateJobsView />
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>,
      );

      const tab1Scope = within(tab1.container);
      const tab2Scope = within(tab2.container);

      // Both tabs finish loading while saved jobs are initially empty.
      await tab1Scope.findByRole('button', { name: /Save job/i });
      await tab2Scope.findByRole('button', { name: /Save job/i });

      // Tab 1 saves "Data Analyst" (already selected first).
      fireEvent.click(tab1Scope.getByRole('button', { name: /Save job/i }));
      expect(loadSavedJobIds(candUser.id)).toEqual(['job-data-analyst']);

      // Tab 2 (without reloading) selects "Backend Engineer" and saves it.
      const backendCardTab2 = tab2Scope.getByRole('button', { name: /Backend Engineer/i });
      fireEvent.click(backendCardTab2);
      const saveBtnTab2 = await tab2Scope.findByRole('button', { name: /Save job/i });
      fireEvent.click(saveBtnTab2);

      // Both jobs must remain persisted in localStorage; Tab 2 must not erase Tab 1's save.
      await waitFor(() => {
        const persisted = loadSavedJobIds(candUser.id);
        expect(persisted).toContain('job-data-analyst');
        expect(persisted).toContain('job-backend-eng');
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
