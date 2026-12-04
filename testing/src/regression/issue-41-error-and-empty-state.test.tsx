// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #41:
 * When the database is unavailable (503 DB_UNAVAILABLE), EmployerAvailabilityPage,
 * CandidateApplicationsPage, and CandidateOverviewPage render both the loadError banner
 * and their empty-state copy ("No availability slots yet", "No applications in this category",
 * "No jobs posted yet" / "No applications yet") simultaneously.
 *
 * Scope: FP-SCHED-1, FP-CAN-2, FP-CAN-3, SPEC.md §5 & §8.
 * Target files:
 *   - frontend/src/pages/EmployerAvailabilityPage.tsx
 *   - frontend/src/pages/CandidateApplicationsPage.tsx
 *   - frontend/src/pages/CandidateOverviewPage.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import EmployerAvailabilityPage from '../../../frontend/src/pages/EmployerAvailabilityPage';
import CandidateApplicationsPage from '../../../frontend/src/pages/CandidateApplicationsPage';
import CandidateOverviewPage from '../../../frontend/src/pages/CandidateOverviewPage';

function stubDbUnavailable() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database temporarily unavailable. Please try again.' } },
        { status: 503 },
      ),
    ),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Audit Issue #41: Load errors must not render empty-state copy alongside the error banner', () => {
  it('(FP-SCHED-1): EmployerAvailabilityPage hides empty-state copy when initial load fails with 503', async () => {
    stubDbUnavailable();
    const view = render(
      <AuthContext.Provider
        value={{
          user: { id: 'emp-1', role: 'Employer', email: 'hr@demo.test', display_name: 'HR', created_at: '' },
          isLoading: false,
          login: async () => {},
          register: async () => {},
          logout: async () => {},
          previewAs: () => {},
        }}
      >
        <ToastProvider>
          <EmployerAvailabilityPage />
        </ToastProvider>
      </AuthContext.Provider>,
    );

    await view.findByRole('button', { name: /Retry/i });
    expect(view.queryByText(/No availability slots yet/i)).toBeNull();
  });

  it('(FP-CAN-3): CandidateApplicationsPage hides empty-state copy when initial load fails with 503', async () => {
    stubDbUnavailable();
    const view = render(
      <AuthContext.Provider
        value={{
          user: { id: 'cand-1', role: 'Candidate', email: 'alice@demo.test', display_name: 'Alice Tan', created_at: '' },
          isLoading: false,
          login: async () => {},
          register: async () => {},
          logout: async () => {},
          previewAs: () => {},
        }}
      >
        <ToastProvider>
          <MemoryRouter initialEntries={['/candidate/applications']}>
            <CandidateApplicationsPage />
          </MemoryRouter>
        </ToastProvider>
      </AuthContext.Provider>,
    );

    await view.findByRole('button', { name: /Retry/i });
    expect(view.queryByText(/No applications in this category/i)).toBeNull();
  });

  it('(FP-CAN-2): CandidateOverviewPage hides empty-state copy when initial load fails with 503', async () => {
    stubDbUnavailable();
    const view = render(
      <AuthContext.Provider
        value={{
          user: { id: 'cand-1', role: 'Candidate', email: 'alice@demo.test', display_name: 'Alice Tan', created_at: '' },
          isLoading: false,
          login: async () => {},
          register: async () => {},
          logout: async () => {},
          previewAs: () => {},
        }}
      >
        <MemoryRouter initialEntries={['/candidate']}>
          <CandidateOverviewPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await view.findByRole('button', { name: /Retry/i });
    expect(view.queryByText(/No jobs posted yet/i)).toBeNull();
    expect(view.queryByText(/No applications yet/i)).toBeNull();
  });
});
