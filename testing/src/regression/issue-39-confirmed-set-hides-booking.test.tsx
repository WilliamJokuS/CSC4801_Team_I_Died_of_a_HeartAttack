// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #39:
 * After the employer moves Alice to Interviewing (adding Alice to locallyConfirmed),
 * Alice books an interview, and the employer later moves Bob (triggering a refresh).
 * Because locallyConfirmed is never cleared, Alice's row keeps showing "No interview booked yet"
 * instead of her booked slot.
 *
 * Scope: FP-EMP-3, FP-SCHED-2.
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

describe('Audit Issue #39: Locally confirmed row must still show a later interview booking on refresh', () => {
  it('(FP-EMP-3, FP-SCHED-2): after moving Alice to Interviewing, Alice books a slot, then moving Bob refreshes Alice to show her booking', async () => {
    let aliceStatus: 'Pending' | 'Interviewing' = 'Pending';
    let bobStatus: 'Pending' | 'Interviewing' = 'Pending';
    let aliceBooked = false;

    const aliceSlot = {
      id: 'slot-alice-1',
      employer_id: 'emp-1',
      start_time: '2029-12-12T10:00:00.000Z',
      end_time: '2029-12-12T10:30:00.000Z',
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
          required_skills: ['python'],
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
            status: aliceStatus,
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: aliceBooked ? aliceSlot.id : null,
            match_score: 100,
            job: { id: 'job-1', title: 'Data Analyst', company_name: 'Acme Analytics' },
            candidate: { id: 'cand-alice', display_name: 'Alice Tan', skills: ['python'] },
            interview_slot: aliceBooked ? aliceSlot : null,
          },
          {
            id: 'app-bob',
            job_id: 'job-1',
            candidate_id: 'cand-bob',
            status: bobStatus,
            created_at: '2026-01-02T00:00:00Z',
            interview_slot_id: null,
            match_score: 50,
            job: { id: 'job-1', title: 'Data Analyst', company_name: 'Acme Analytics' },
            candidate: { id: 'cand-bob', display_name: 'Bob Lim', skills: [] },
            interview_slot: null,
          },
        ]);
      }
      if (url.endsWith('/api/applications/app-alice/status') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as { status: 'Interviewing' };
        aliceStatus = body.status;
        return Response.json({
          id: 'app-alice',
          job_id: 'job-1',
          candidate_id: 'cand-alice',
          status: aliceStatus,
          created_at: '2026-01-02T00:00:00Z',
          interview_slot_id: null,
        });
      }
      if (url.endsWith('/api/applications/app-bob/status') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as { status: 'Interviewing' };
        bobStatus = body.status;
        return Response.json({
          id: 'app-bob',
          job_id: 'job-1',
          candidate_id: 'cand-bob',
          status: bobStatus,
          created_at: '2026-01-02T00:00:00Z',
          interview_slot_id: null,
        });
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

      await waitFor(() => {
        expect(container.querySelector('#status-app-alice')).not.toBeNull();
      });

      // Step 1: Employer moves Alice from Pending -> Interviewing.
      const aliceSelect = container.querySelector('#status-app-alice') as HTMLSelectElement;
      fireEvent.change(aliceSelect, { target: { value: 'Interviewing' } });
      await waitFor(() => {
        expect(aliceSelect.value).toBe('Interviewing');
      });

      // Step 2: Alice books an interview slot on the server.
      aliceBooked = true;

      // Step 3: Employer moves Bob from Pending -> Interviewing, triggering background refresh.
      const bobSelect = container.querySelector('#status-app-bob') as HTMLSelectElement;
      fireEvent.change(bobSelect, { target: { value: 'Interviewing' } });

      // Alice's row must now show her booked interview (not "No interview booked yet").
      await waitFor(() => {
        expect(bobSelect.value).toBe('Interviewing');
        const aliceCard = container.querySelector('#status-app-alice')?.closest('li');
        expect(aliceCard?.textContent).not.toContain('No interview booked yet');
        expect(aliceCard?.textContent).toContain('2029');
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
