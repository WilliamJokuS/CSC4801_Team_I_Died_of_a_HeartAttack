// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #20 (Team 7 / Zzz):
 * A Unicode skill whose raw UTF-16 length is <= 50 but whose lowercased normalized length
 * exceeds 50 (e.g. '\u0130'.repeat(2) + 'a'.repeat(47) -> 49 raw, 51 normalized) must not
 * be shown as 49 / 50 and accepted into the form payload only to fail backend validation
 * with 400 VALIDATION_ERROR.
 *
 * Scope: FP-EMP-2, FP-CAN-1, Contract/API_Contract.md (skills <= 50 chars normalized).
 * Target files: frontend/src/components/SkillsField.tsx, frontend/src/lib/formChange.ts
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import EmployerJobFormPage from '../../../frontend/src/pages/EmployerJobFormPage';
import { skillsSchema } from '../../../backend/src/lib/skills.js';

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

describe('Audit Issue #20: Unicode skill length parity between SkillsField and backend', () => {
  it('(FP-EMP-2): EmployerJobFormPage does not accept an expanding U+0130 skill as valid 49/50 and submit a 51-char normalized skill', async () => {
    const expandingSkill = '\u0130'.repeat(2) + 'a'.repeat(47); // raw length 49, normalized length 51
    const boundarySkill = '\u0130' + 'a'.repeat(48); // raw length 49, normalized length 50 (valid)

    expect(expandingSkill.length).toBe(49);
    expect(expandingSkill.toLowerCase().length).toBe(51);
    expect(boundarySkill.toLowerCase().length).toBe(50);

    const submittedPayloads: Array<{ required_skills: string[] }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/jobs') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { required_skills: string[] };
        submittedPayloads.push(body);
        const parsed = skillsSchema.safeParse(body.required_skills);
        if (!parsed.success) {
          return new Response(
            JSON.stringify({
              error: { code: 'VALIDATION_ERROR', message: 'required_skills.0: each skill must be at most 50 characters' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            id: 'job-created',
            employer_id: empUser.id,
            company_name: 'Acme Analytics',
            company_description: '',
            title: 'Unicode Role',
            description: 'Desc',
            required_skills: parsed.data,
            tags: [],
            created_at: '2026-01-01T00:00:00Z',
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      const { container, getByLabelText, getByRole, getAllByRole } = render(
        <ToastProvider>
          <AuthContext.Provider value={staticAuth}>
            <MemoryRouter initialEntries={['/employer/jobs/new']}>
              <Routes>
                <Route path="/employer/jobs/new" element={<EmployerJobFormPage />} />
                <Route path="/employer" element={<p>Employer Dashboard</p>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>,
      );

      fireEvent.change(getByLabelText(/Job title/i), { target: { value: 'Unicode Role' } });
      fireEvent.change(getByLabelText(/Description/i), { target: { value: 'Testing Unicode skill counter' } });

      const skillInput = getByLabelText(/Required skills/i) as HTMLInputElement;
      fireEvent.change(skillInput, { target: { value: expandingSkill } });

      // The char counter must reflect normalized length (51 / 50), not falsely show 49 / 50.
      expect(container.textContent).not.toContain('49 / 50 chars');

      // Clicking Add and submitting must never send a required_skills payload that fails backend skillsSchema.
      const addButtons = getAllByRole('button', { name: /^Add$/i });
      fireEvent.click(addButtons[0]);
      fireEvent.click(getByRole('button', { name: /Create job/i }));

      await waitFor(() => {
        for (const payload of submittedPayloads) {
          expect(skillsSchema.safeParse(payload.required_skills).success).toBe(true);
        }
      });

      // Sanity check: boundary control (normalized length 50) must be accepted by backend skillsSchema.
      expect(skillsSchema.safeParse([boundarySkill]).success).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
