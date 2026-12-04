// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #44:
 * While PUT /api/jobs/:id is in flight on EmployerJobFormPage, the Description textarea
 * remains enabled and accepts newer working input, then handleSubmit unconditionally
 * navigates to /employer on 200, discarding the newer text.
 *
 * Scope: FP-EMP-2, SPEC.md §5.
 * Target file: frontend/src/pages/EmployerJobFormPage.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import EmployerJobFormPage from '../../../frontend/src/pages/EmployerJobFormPage';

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
  vi.unstubAllGlobals();
});

describe('Audit Issue #44: Saving a job must not discard newer description input accepted in flight', () => {
  it('(FP-EMP-2): either disables Description while saving or retains newer input instead of navigating away', async () => {
    let resolvePut!: (res: Response) => void;
    const putPromise = new Promise<Response>((resolve) => {
      resolvePut = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/jobs/job-1') && (!init?.method || init.method === 'GET')) {
          return Response.json({
            id: 'job-1',
            employer_id: 'emp-1',
            company_name: 'Acme Analytics',
            company_description: '',
            title: 'Data Analyst',
            description: 'Initial description',
            required_skills: ['sql'],
            tags: [],
            created_at: '2026-01-01T00:00:00Z',
          });
        }
        if (url.endsWith('/api/jobs/job-1') && init?.method === 'PUT') {
          return putPromise;
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const view = render(
      <AuthContext.Provider value={staticAuth}>
        <MemoryRouter initialEntries={['/employer/jobs/job-1/edit']}>
          <Routes>
            <Route path="/employer/jobs/:jobId/edit" element={<EmployerJobFormPage />} />
            <Route path="/employer" element={<p>Employer Dashboard</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const descInput = (await view.findByLabelText(/Description/i)) as HTMLTextAreaElement;
    fireEvent.change(descInput, { target: { value: 'First intended saved description' } });
    fireEvent.click(view.getByRole('button', { name: /Save changes/i }));

    await waitFor(() => {
      expect(view.getByRole('button', { name: /Saving/i }).hasAttribute('disabled')).toBe(true);
    });

    const disabledWhileSaving = descInput.disabled || descInput.matches(':disabled');
    if (!disabledWhileSaving) {
      fireEvent.change(descInput, { target: { value: 'Later accepted working description' } });
      expect(descInput.value).toBe('Later accepted working description');
    }

    await act(async () => {
      resolvePut(
        Response.json({
          id: 'job-1',
          employer_id: 'emp-1',
          company_name: 'Acme Analytics',
          company_description: '',
          title: 'Data Analyst',
          description: 'First intended saved description',
          required_skills: ['sql'],
          tags: [],
          created_at: '2026-01-01T00:00:00Z',
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    if (!disabledWhileSaving) {
      // If the textarea accepted newer input while saving, completing the first PUT must not
      // unmount the editor and silently discard the newer text.
      expect(view.queryByText('Employer Dashboard')).toBeNull();
      const currentDesc = view.getByLabelText(/Description/i) as HTMLTextAreaElement;
      expect(currentDesc.value).toBe('Later accepted working description');
    } else {
      await view.findByText('Employer Dashboard');
    }
  });
});
