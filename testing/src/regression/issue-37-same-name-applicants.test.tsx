// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #37:
 * Two distinct candidates who share the same display_name (and skills/applied minute)
 * render completely indistinguishable applicant cards on EmployerApplicantsPage because
 * no stable candidate/application identifier is displayed.
 *
 * Scope: FP-EMP-3 (reference/REQUIREMENTS.md:70-72).
 * Target file: frontend/src/pages/EmployerApplicantsPage.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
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

describe('Audit Issue #37: Same-name applicants must have distinguishable cards', () => {
  it('(FP-EMP-3): two distinct candidates named "Alex Lee" with identical skills and applied minute do not render identical card text', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/jobs/job-1')) {
        return Response.json({
          id: 'job-1',
          employer_id: 'emp-1',
          company_name: 'Acme Studio',
          company_description: 'Studio',
          title: 'SQL Engineer',
          description: 'Role',
          required_skills: ['sql'],
          tags: [],
          created_at: '2026-01-01T00:00:00Z',
        });
      }
      if (url.endsWith('/api/jobs/job-1/applicants')) {
        return Response.json([
          {
            id: '11111111-0000-4000-8000-000000000001',
            job_id: 'job-1',
            candidate_id: 'aaaa1111-0000-4000-8000-000000000001',
            status: 'Pending',
            created_at: '2026-12-04T05:26:10.000Z',
            interview_slot_id: null,
            match_score: 100,
            job: { id: 'job-1', title: 'SQL Engineer', company_name: 'Acme Studio' },
            candidate: {
              id: 'aaaa1111-0000-4000-8000-000000000001',
              display_name: 'Alex Lee',
              skills: ['sql'],
            },
            interview_slot: null,
          },
          {
            id: '22222222-0000-4000-8000-000000000002',
            job_id: 'job-1',
            candidate_id: 'bbbb2222-0000-4000-8000-000000000002',
            status: 'Pending',
            created_at: '2026-12-04T05:26:25.000Z',
            interview_slot_id: null,
            match_score: 100,
            job: { id: 'job-1', title: 'SQL Engineer', company_name: 'Acme Studio' },
            candidate: {
              id: 'bbbb2222-0000-4000-8000-000000000002',
              display_name: 'Alex Lee',
              skills: ['sql'],
            },
            interview_slot: null,
          },
        ]);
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
        expect(container.querySelectorAll('li.card-panel')).toHaveLength(2);
      });

      const cards = [...container.querySelectorAll('li.card-panel')];
      const text0 = cards[0].textContent?.trim() ?? '';
      const text1 = cards[1].textContent?.trim() ?? '';

      expect(
        text0,
        'Two distinct candidate accounts sharing display_name "Alex Lee" rendered identical visible card content',
      ).not.toBe(text1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
