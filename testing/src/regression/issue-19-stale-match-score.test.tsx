// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #19 (Team 7 / Zzz — TA confirmed):
 * After a job's required_skills are edited in another tab, updating an applicant's
 * status on an already-open EmployerApplicantsPage must refresh the displayed
 * match score (0% instead of stale 100%) without requiring a full page reload.
 *
 * Scope: FP-EMP-3, FP-MATCH-1.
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

afterEach(() => {
  cleanup();
});

describe('Audit Issue #19: Refresh match score after status change on stale Applicants page', () => {
  it('(FP-EMP-3, FP-MATCH-1): changing applicant status reconciles an obsolete 100% match score to 0% after job skills changed in another tab', async () => {
    let jobEditedInOtherTab = false;
    let currentStatus: 'Pending' | 'Interviewing' = 'Pending';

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
            title: 'Python Role',
            description: 'Role description',
            required_skills: jobEditedInOtherTab ? ['rust'] : ['python'],
            tags: [],
            created_at: '2026-01-01T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/jobs/job-1/applicants') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify([
            {
              id: 'app-1',
              job_id: 'job-1',
              candidate_id: 'cand-1',
              status: currentStatus,
              created_at: '2026-01-02T00:00:00Z',
              interview_slot_id: null,
              match_score: jobEditedInOtherTab ? 0 : 100,
              job: { id: 'job-1', title: 'Python Role', company_name: 'Acme Analytics' },
              candidate: { id: 'cand-1', display_name: 'Alice Tan', skills: ['python'] },
              interview_slot: null,
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/applications/app-1/status') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as { status: 'Interviewing' };
        currentStatus = body.status;
        return new Response(
          JSON.stringify({
            id: 'app-1',
            job_id: 'job-1',
            candidate_id: 'cand-1',
            status: currentStatus,
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      const { container, findByLabelText } = render(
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

      // Initial load: job requires ["python"], Alice has ["python"] -> 100% match.
      const statusSelect = (await findByLabelText(/Update status/i)) as HTMLSelectElement;
      expect(statusSelect.value).toBe('Pending');
      expect(container.textContent).toContain('100% match');

      // In a second employer tab, the job's required skills are updated to ["rust"].
      jobEditedInOtherTab = true;

      // Without reloading, the employer moves Alice from Pending to Interviewing.
      fireEvent.change(statusSelect, { target: { value: 'Interviewing' } });

      // Status updates AND match score refreshes to 0% (no longer stale 100%).
      await waitFor(() => {
        expect(statusSelect.value).toBe('Interviewing');
        expect(container.textContent).toMatch(/(^|\D)0% match/);
        expect(container.textContent).not.toContain('100% match');
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
