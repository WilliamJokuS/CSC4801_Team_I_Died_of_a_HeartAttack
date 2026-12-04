// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #34:
 * A 200-character unbroken job title (allowed by API_Contract.md:125) stretches the
 * Recommended roles grid item and pushes every job's match score and View link off-screen
 * because the grid section lacks min-w-0 and the job title lacks truncation/wrapping.
 *
 * Scope: FP-CAN-2, Contract/API_Contract.md:125.
 * Target file: frontend/src/pages/CandidateOverviewPage.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import CandidateOverviewPage from '../../../frontend/src/pages/CandidateOverviewPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Audit Issue #34: Long unbroken job title must not overflow the Recommended roles card', () => {
  it('(FP-CAN-2): Recommended roles grid section and 200-char job title constrain horizontal overflow', async () => {
    const longTitle = 'A'.repeat(200);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/jobs')) {
          return Response.json([
            {
              id: 'job-long',
              employer_id: 'emp-1',
              company_name: 'Acme Analytics',
              company_description: '',
              title: longTitle,
              description: 'Long title job',
              required_skills: ['python', 'sql'],
              tags: [],
              created_at: '2026-01-01T00:00:00Z',
              match_score: 100,
              has_applied: false,
            },
            {
              id: 'job-normal',
              employer_id: 'emp-1',
              company_name: 'Acme Analytics',
              company_description: '',
              title: 'Data Analyst',
              description: 'Normal job',
              required_skills: ['python'],
              tags: [],
              created_at: '2026-01-01T00:00:00Z',
              match_score: 100,
              has_applied: false,
            },
          ]);
        }
        if (url.endsWith('/api/applications/mine')) {
          return Response.json([]);
        }
        if (url.endsWith('/api/candidates/me/profile')) {
          return Response.json({
            user_id: 'cand-1',
            display_name: 'Alice Tan',
            skills: ['python', 'sql'],
            resume_text: '',
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const view = render(
      <AuthContext.Provider
        value={{
          user: {
            id: 'cand-1',
            role: 'Candidate',
            email: 'alice@demo.test',
            display_name: 'Alice Tan',
            created_at: '',
          },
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

    const titleEl = await view.findByText(longTitle);
    const titleClasses = titleEl.className.split(/\s+/);
    const section = titleEl.closest('section');
    const sectionClasses = (section?.className ?? '').split(/\s+/);

    // Without min-w-0 / overflow-hidden on the CSS grid item, an unbroken 200-char word
    // expands the grid track to min-content (~2400px), pushing all match badges and View links off-screen.
    expect(
      sectionClasses.some((c) => c === 'min-w-0' || c === 'overflow-hidden' || c === 'overflow-x-hidden'),
      `Expected Recommended roles <section> to constrain grid min-content width (min-w-0 / overflow-hidden), got: "${section?.className}"`,
    ).toBe(true);

    expect(
      titleClasses.some((c) => c === 'truncate' || c === 'break-words' || c === 'break-all' || c === 'wrap-anywhere'),
      `Expected job title to wrap or truncate long unbroken text, got: "${titleEl.className}"`,
    ).toBe(true);
  });
});
