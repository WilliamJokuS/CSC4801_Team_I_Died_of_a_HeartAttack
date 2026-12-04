// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #28:
 * After updating one applicant's status, EmployerApplicantsPage refreshes the list from
 * GET /api/jobs/:id/applicants, but discards fresh status and interview_slot updates on
 * all other rows that have no pending update.
 *
 * Scope: FP-EMP-3, FP-SCHED-2, SPEC.md §5.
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

describe('Audit Issue #28: Applicant refresh applies fresh status and booking for non-pending rows', () => {
  it('(FP-EMP-3, FP-SCHED-2): updating Chen refreshes Alice Accepted status and Bob newly booked interview', async () => {
    let externalChangesApplied = false;
    let chenStatus: 'Rejected' | 'Pending' = 'Rejected';

    const bookedSlot = {
      id: 'slot-bob-1',
      employer_id: 'emp-1',
      start_time: '2028-12-06T06:00:00.000Z',
      end_time: '2028-12-06T06:30:00.000Z',
      is_booked: true,
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/jobs/job-1') && (!init?.method || init.method === 'GET')) {
        return Response.json({
          id: 'job-1',
          employer_id: 'emp-1',
          company_name: 'Acme Analytics',
          company_description: 'Analytics',
          title: 'Data Analyst',
          description: 'Analyze data',
          required_skills: ['python', 'sql'],
          tags: [],
          created_at: '2026-01-01T00:00:00Z',
        });
      }
      if (url.endsWith('/api/jobs/job-1/applicants') && (!init?.method || init.method === 'GET')) {
        return Response.json([
          {
            id: 'app-alice',
            job_id: 'job-1',
            candidate_id: 'cand-alice',
            status: externalChangesApplied ? 'Accepted' : 'Interviewing',
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: null,
            match_score: 100,
            job: { id: 'job-1', title: 'Data Analyst', company_name: 'Acme Analytics' },
            candidate: { id: 'cand-alice', display_name: 'Alice Tan', skills: ['python', 'sql'] },
            interview_slot: null,
          },
          {
            id: 'app-bob',
            job_id: 'job-1',
            candidate_id: 'cand-bob',
            status: 'Interviewing',
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: externalChangesApplied ? bookedSlot.id : null,
            match_score: 50,
            job: { id: 'job-1', title: 'Data Analyst', company_name: 'Acme Analytics' },
            candidate: { id: 'cand-bob', display_name: 'Bob Lim', skills: ['python'] },
            interview_slot: externalChangesApplied ? bookedSlot : null,
          },
          {
            id: 'app-chen',
            job_id: 'job-1',
            candidate_id: 'cand-chen',
            status: chenStatus,
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: null,
            match_score: 0,
            job: { id: 'job-1', title: 'Data Analyst', company_name: 'Acme Analytics' },
            candidate: { id: 'cand-chen', display_name: 'Chen Wei', skills: ['rust'] },
            interview_slot: null,
          },
        ]);
      }
      if (url.endsWith('/api/applications/app-chen/status') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as { status: 'Pending' };
        chenStatus = body.status;
        return Response.json({
          id: 'app-chen',
          job_id: 'job-1',
          candidate_id: 'cand-chen',
          status: chenStatus,
          created_at: '2026-01-02T00:00:00Z',
          interview_slot_id: null,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      const { container, findByRole } = render(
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

      await waitFor(() => {
        expect(container.querySelector('#status-app-chen')).not.toBeNull();
      });

      // Bob books an interview and Alice is accepted from another session/tab.
      externalChangesApplied = true;

      // Employer changes Chen from Rejected -> Pending and confirms dialog.
      const chenSelect = container.querySelector('#status-app-chen') as HTMLSelectElement;
      fireEvent.change(chenSelect, { target: { value: 'Pending' } });
      const confirmBtn = await findByRole('button', { name: /^(OK|Confirm)$/i });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        const aliceSelect = container.querySelector('#status-app-alice') as HTMLSelectElement;
        expect(aliceSelect.value).toBe('Accepted');
        expect(container.textContent).toContain('1 pending · 1 interviewing · 1 accepted · 0 rejected');
        expect(container.textContent).not.toContain('No interview booked yet');
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
