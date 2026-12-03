// @vitest-environment jsdom
/**
 * Regression test for EmployerApplicantsPage applicant row ordering after status refresh:
 * After a job's required_skills are edited in another session (e.g. "python" -> "rust"),
 * updating an applicant's status refreshes match scores AND must reorder rows by
 * descending match score (tie-broken by case-insensitive display_name ascending, then
 * candidate id ascending) in the DOM without a page reload, while preserving local status state.
 *
 * Scope: FP-EMP-3, FP-MATCH-1, Contract/API_Contract.md (GET /api/jobs/{id}/applicants).
 * Target file: frontend/src/pages/EmployerApplicantsPage.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import EmployerApplicantsPage from '../../../frontend/src/pages/EmployerApplicantsPage';

const empUser = {
  id: 'emp-1',
  email: 'hr@acme.demo.test',
  role: 'Employer' as const,
  display_name: 'Acme HR',
  created_at: '2026-01-01T00:00:00Z',
};

const staticAuth = {
  user: empUser,
  isLoading: false,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  previewAs: () => {},
};

function getApplicantCards(container: HTMLElement): HTMLLIElement[] {
  return Array.from(container.querySelectorAll('h2'))
    .map((heading) => heading.closest('li'))
    .filter((card): card is HTMLLIElement => card !== null);
}

afterEach(() => {
  cleanup();
});

describe('EmployerApplicantsPage applicant row order on status refresh', () => {
  it('(FP-EMP-3, FP-MATCH-1): Candidate B (100%) reorders above Candidate A (0%) in the DOM after a status update without reloading', async () => {
    let jobEditedInOtherSession = false;
    let statusA: 'Pending' | 'Interviewing' = 'Pending';

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/jobs/job-1') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            id: 'job-1',
            employer_id: 'emp-1',
            company_name: 'Acme Analytics',
            company_description: 'Analytics',
            title: 'Systems Engineer',
            description: 'Role description',
            required_skills: jobEditedInOtherSession ? ['rust'] : ['python'],
            tags: [],
            created_at: '2026-01-01T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/jobs/job-1/applicants') && (!init?.method || init.method === 'GET')) {
        const candA = {
          id: 'app-a',
          job_id: 'job-1',
          candidate_id: 'cand-a',
          status: statusA,
          created_at: '2026-01-02T00:00:00Z',
          interview_slot_id: null,
          match_score: jobEditedInOtherSession ? 0 : 100,
          job: { id: 'job-1', title: 'Systems Engineer', company_name: 'Acme Analytics' },
          candidate: { id: 'cand-a', display_name: 'Candidate A', skills: ['python'] },
          interview_slot: null,
        };
        const candB = {
          id: 'app-b',
          job_id: 'job-1',
          candidate_id: 'cand-b',
          status: 'Pending' as const,
          created_at: '2026-01-02T01:00:00Z',
          interview_slot_id: null,
          match_score: jobEditedInOtherSession ? 100 : 0,
          job: { id: 'job-1', title: 'Systems Engineer', company_name: 'Acme Analytics' },
          candidate: { id: 'cand-b', display_name: 'Candidate B', skills: ['rust'] },
          interview_slot: null,
        };
        // Backend returns applicants sorted descending by match_score.
        const sorted = jobEditedInOtherSession ? [candB, candA] : [candA, candB];
        return new Response(JSON.stringify(sorted), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/api/applications/app-a/status') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as { status: 'Interviewing' };
        statusA = body.status;
        return new Response(
          JSON.stringify({
            id: 'app-a',
            job_id: 'job-1',
            candidate_id: 'cand-a',
            status: statusA,
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      const { container } = render(
        <ToastProvider>
          <AuthContext.Provider value={staticAuth}>
            <MemoryRouter initialEntries={['/employer/jobs/job-1/applicants']}>
              <Routes>
                <Route path="/employer/jobs/:jobId/applicants" element={<EmployerApplicantsPage />} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>,
      );

      // Initial load: job requires ["python"], so Candidate A (100%) precedes Candidate B (0%).
      await waitFor(() => {
        const cards = getApplicantCards(container);
        expect(cards).toHaveLength(2);
        expect(cards[0].querySelector('h2')?.textContent?.trim()).toBe('Candidate A');
        expect(cards[0].textContent).toContain('100% match');
        expect(cards[1].querySelector('h2')?.textContent?.trim()).toBe('Candidate B');
        expect(cards[1].textContent).toMatch(/(^|\D)0% match/);
      });

      const selectA = container.querySelector('#status-app-a') as HTMLSelectElement;
      expect(selectA.value).toBe('Pending');

      // In another session, the job's required_skills change from ["python"] to ["rust"].
      jobEditedInOtherSession = true;

      // Without reloading, update Candidate A's status from Pending to Interviewing.
      fireEvent.change(selectA, { target: { value: 'Interviewing' } });

      // Match scores refresh AND Candidate B (100%) reorders above Candidate A (0%) in the DOM.
      await waitFor(() => {
        const cards = getApplicantCards(container);
        expect(cards).toHaveLength(2);
        expect(cards[0].querySelector('h2')?.textContent?.trim()).toBe('Candidate B');
        expect(cards[0].textContent).toContain('100% match');
        expect(cards[1].querySelector('h2')?.textContent?.trim()).toBe('Candidate A');
        expect(cards[1].textContent).toMatch(/(^|\D)0% match/);
        expect((container.querySelector('#status-app-a') as HTMLSelectElement).value).toBe('Interviewing');
        expect((container.querySelector('#status-app-b') as HTMLSelectElement).value).toBe('Pending');
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('(FP-EMP-3, FP-MATCH-1): breaks tied refreshed scores by case-insensitive display_name then candidate id while preserving local status override', async () => {
    let jobClearedSkills = false;

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/jobs/job-2') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            id: 'job-2',
            employer_id: 'emp-1',
            company_name: 'Acme Analytics',
            company_description: 'Analytics',
            title: 'Generalist Engineer',
            description: 'Role description',
            required_skills: jobClearedSkills ? [] : ['python', 'sql'],
            tags: [],
            created_at: '2026-01-01T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/jobs/job-2/applicants') && (!init?.method || init.method === 'GET')) {
        // Deliberately return stale status "Pending" for app-z during refresh to verify
        // the page preserves the local status override ("Interviewing") after reordering.
        const zoe = {
          id: 'app-z',
          job_id: 'job-2',
          candidate_id: 'cand-2',
          status: 'Pending' as const,
          created_at: '2026-01-02T00:00:00Z',
          interview_slot_id: null,
          match_score: 100,
          job: { id: 'job-2', title: 'Generalist Engineer', company_name: 'Acme Analytics' },
          candidate: { id: 'cand-2', display_name: 'Zoe', skills: ['python', 'sql'] },
          interview_slot: null,
        };
        const aliceLaterId = {
          id: 'app-a2',
          job_id: 'job-2',
          candidate_id: 'cand-20',
          status: 'Pending' as const,
          created_at: '2026-01-02T01:00:00Z',
          interview_slot_id: null,
          match_score: jobClearedSkills ? 100 : 50,
          job: { id: 'job-2', title: 'Generalist Engineer', company_name: 'Acme Analytics' },
          candidate: { id: 'cand-20', display_name: 'alice', skills: ['python'] },
          interview_slot: null,
        };
        const aliceEarlierId = {
          id: 'app-a1',
          job_id: 'job-2',
          candidate_id: 'cand-10',
          status: 'Pending' as const,
          created_at: '2026-01-02T02:00:00Z',
          interview_slot_id: null,
          match_score: jobClearedSkills ? 100 : 0,
          job: { id: 'job-2', title: 'Generalist Engineer', company_name: 'Acme Analytics' },
          candidate: { id: 'cand-10', display_name: 'Alice', skills: ['rust'] },
          interview_slot: null,
        };
        const sorted = jobClearedSkills
          ? [aliceEarlierId, aliceLaterId, zoe]
          : [zoe, aliceLaterId, aliceEarlierId];
        return new Response(JSON.stringify(sorted), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/api/applications/app-z/status') && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            id: 'app-z',
            job_id: 'job-2',
            candidate_id: 'cand-2',
            status: 'Interviewing',
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      const { container } = render(
        <ToastProvider>
          <AuthContext.Provider value={staticAuth}>
            <MemoryRouter initialEntries={['/employer/jobs/job-2/applicants']}>
              <Routes>
                <Route path="/employer/jobs/:jobId/applicants" element={<EmployerApplicantsPage />} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>,
      );

      await waitFor(() => {
        const names = getApplicantCards(container).map((c) => c.querySelector('h2')?.textContent?.trim());
        expect(names).toEqual(['Zoe', 'alice', 'Alice']);
      });

      // Required skills are cleared in another session, so all three tie at 100%.
      jobClearedSkills = true;

      fireEvent.change(container.querySelector('#status-app-z') as HTMLSelectElement, {
        target: { value: 'Interviewing' },
      });

      // Expected tie-break order: Alice (cand-10) -> alice (cand-20) -> Zoe (cand-2),
      // while Zoe keeps the local "Interviewing" status override.
      await waitFor(() => {
        const cards = getApplicantCards(container);
        expect(cards).toHaveLength(3);
        expect(cards.map((c) => c.querySelector('h2')?.textContent?.trim())).toEqual([
          'Alice',
          'alice',
          'Zoe',
        ]);
        expect(cards.every((c) => c.textContent?.includes('100% match'))).toBe(true);
        expect((container.querySelector('#status-app-z') as HTMLSelectElement).value).toBe('Interviewing');
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
