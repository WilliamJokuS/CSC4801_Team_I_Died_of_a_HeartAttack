// @vitest-environment jsdom
/**
 * Regression tests for Audit Issue #6 (replaces #2):
 * Reconciling a mid-session candidate interview booking when an employer
 * accepts an applicant on EmployerApplicantsPage.
 *
 * Requirement IDs: FP-EMP-3, FP-SCHED-2
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import { formatDateTime } from '../../../frontend/src/lib/formatDateTime';
import EmployerApplicantsPage from '../../../frontend/src/pages/EmployerApplicantsPage';

const empUser = {
  id: 'emp-1',
  email: 'hr@acme.test',
  role: 'Employer' as const,
  display_name: 'Acme HR',
  created_at: '2026-01-01T00:00:00Z',
};

const jobFixture = {
  id: 'job-1',
  employer_id: 'emp-1',
  company_name: 'Acme',
  company_description: 'Cloud platform',
  title: 'Backend Engineer',
  description: 'Build APIs in Python and SQL',
  required_skills: ['python', 'sql'],
  tags: ['Remote'],
  created_at: '2026-01-01T00:00:00Z',
};

const bookedSlotFixture = {
  id: 'slot-booked-1',
  employer_id: 'emp-1',
  start_time: '2026-12-02T10:00:00Z',
  end_time: '2026-12-02T10:30:00Z',
  is_booked: true,
};

const baseApplicant = {
  id: 'app-1',
  job_id: 'job-1',
  candidate_id: 'cand-1',
  status: 'Interviewing' as const,
  created_at: '2026-01-02T00:00:00Z',
  match_score: 50,
  job: { id: 'job-1', title: 'Backend Engineer', company_name: 'Acme' },
  candidate: { id: 'cand-1', display_name: 'Alice Tan', skills: ['python'] },
};

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderApplicantsPage() {
  return render(
    <ToastProvider>
      <AuthContext.Provider
        value={{
          user: empUser,
          isLoading: false,
          login: async () => {},
          register: async () => {},
          logout: async () => {},
          previewAs: () => {},
        }}
      >
        <MemoryRouter initialEntries={['/employer/jobs/job-1/applicants']}>
          <Routes>
            <Route path="/employer/jobs/:jobId/applicants" element={<EmployerApplicantsPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </ToastProvider>,
  );
}

async function acceptApplicantViaDialog() {
  fireEvent.change(screen.getByLabelText('Update status'), { target: { value: 'Accepted' } });
  await screen.findByText('Change applicant status?');
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
}

function getInterviewFieldText(): string {
  const interviewLabel = screen.getByText('Interview');
  return interviewLabel.nextElementSibling?.textContent ?? '';
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('EmployerApplicantsPage booking reconciliation (Issue #6)', () => {
  it('displays the booked interview time without a reload when a candidate books while the page is open', async () => {
    let applicantFetches = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/jobs/job-1')) {
          return jsonRes(jobFixture);
        }
        if (url.endsWith('/api/jobs/job-1/applicants')) {
          applicantFetches += 1;
          if (applicantFetches === 1) {
            return jsonRes([{ ...baseApplicant, interview_slot_id: null, interview_slot: null }]);
          }
          return jsonRes([
            {
              ...baseApplicant,
              status: 'Accepted',
              interview_slot_id: bookedSlotFixture.id,
              interview_slot: bookedSlotFixture,
            },
          ]);
        }
        if (url.endsWith('/api/applications/app-1/status') && init?.method === 'PUT') {
          return jsonRes({
            id: 'app-1',
            job_id: 'job-1',
            candidate_id: 'cand-1',
            status: 'Accepted',
            created_at: baseApplicant.created_at,
            interview_slot_id: bookedSlotFixture.id,
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderApplicantsPage();
    await screen.findByText('No interview booked yet');

    await acceptApplicantViaDialog();
    await screen.findByText('Applicant accepted');

    const expectedTime = `${formatDateTime(bookedSlotFixture.start_time)} – ${formatDateTime(bookedSlotFixture.end_time)}`;
    await waitFor(() => {
      expect(applicantFetches).toBe(2);
      expect(getInterviewFieldText()).toBe(expectedTime);
    });
    expect(screen.queryByText('—')).toBeNull();
    expect((screen.getByLabelText('Update status') as HTMLSelectElement).value).toBe('Accepted');
  });

  it('preserves the booked interview time and refreshes applicants after status change when the row already has the booking', async () => {
    let applicantFetches = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/jobs/job-1')) {
          return jsonRes(jobFixture);
        }
        if (url.endsWith('/api/jobs/job-1/applicants')) {
          applicantFetches += 1;
          return jsonRes([
            {
              ...baseApplicant,
              interview_slot_id: bookedSlotFixture.id,
              interview_slot: bookedSlotFixture,
            },
          ]);
        }
        if (url.endsWith('/api/applications/app-1/status') && init?.method === 'PUT') {
          return jsonRes({
            id: 'app-1',
            job_id: 'job-1',
            candidate_id: 'cand-1',
            status: 'Accepted',
            created_at: baseApplicant.created_at,
            interview_slot_id: bookedSlotFixture.id,
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const expectedTime = `${formatDateTime(bookedSlotFixture.start_time)} – ${formatDateTime(bookedSlotFixture.end_time)}`;

    renderApplicantsPage();
    await screen.findByText(expectedTime);

    await acceptApplicantViaDialog();
    await screen.findByText('Applicant accepted');

    await waitFor(() => {
      expect(applicantFetches).toBe(2);
    });
    expect(getInterviewFieldText()).toBe(expectedTime);
    expect(screen.queryByText('—')).toBeNull();
    expect((screen.getByLabelText('Update status') as HTMLSelectElement).value).toBe('Accepted');
  });

  it('displays Booked with the returned slot ID when the follow-up applicants request returns HTTP 503', async () => {
    let applicantFetches = 0;
    const fallbackSlotId = 'slot-booked-503';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/jobs/job-1')) {
          return jsonRes(jobFixture);
        }
        if (url.endsWith('/api/jobs/job-1/applicants')) {
          applicantFetches += 1;
          if (applicantFetches === 1) {
            return jsonRes([{ ...baseApplicant, interview_slot_id: null, interview_slot: null }]);
          }
          return jsonRes(
            { error: { code: 'DB_UNAVAILABLE', message: 'Database unavailable' } },
            503,
          );
        }
        if (url.endsWith('/api/applications/app-1/status') && init?.method === 'PUT') {
          return jsonRes({
            id: 'app-1',
            job_id: 'job-1',
            candidate_id: 'cand-1',
            status: 'Accepted',
            created_at: baseApplicant.created_at,
            interview_slot_id: fallbackSlotId,
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderApplicantsPage();
    await screen.findByText('No interview booked yet');

    await acceptApplicantViaDialog();
    await screen.findByText('Applicant accepted');

    await waitFor(() => {
      const interviewText = getInterviewFieldText();
      expect(interviewText).toContain('Booked');
      expect(interviewText).toContain(fallbackSlotId);
    });
    expect(screen.queryByText('—')).toBeNull();
  });
});
