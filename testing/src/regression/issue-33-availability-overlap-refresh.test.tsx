// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #33:
 * After a 409 SLOT_OVERLAP on Add slot (e.g. slot already created in another tab),
 * EmployerAvailabilityPage keeps showing "No availability slots yet" and hides the
 * conflicting slot until a manual reload.
 *
 * Scope: FP-SCHED-1.
 * Target file: frontend/src/pages/EmployerAvailabilityPage.tsx
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import EmployerAvailabilityPage from '../../../frontend/src/pages/EmployerAvailabilityPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Audit Issue #33: 409 SLOT_OVERLAP reloads slots so the conflicting slot is shown', () => {
  it('(FP-SCHED-1): after 409 SLOT_OVERLAP on Add slot, page reloads slots and replaces the empty-state message', async () => {
    let getCount = 0;
    const conflictingSlot = {
      id: 'slot-from-tab-2',
      employer_id: 'emp-1',
      start_time: '2029-12-06T02:00:00.000Z',
      end_time: '2029-12-06T02:30:00.000Z',
      is_booked: false,
      booking: null,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          getCount += 1;
          return Response.json(getCount === 1 ? [] : [conflictingSlot]);
        }
        if (init.method === 'POST') {
          return Response.json(
            {
              error: {
                code: 'SLOT_OVERLAP',
                message: 'You already have a slot that overlaps this time',
              },
            },
            { status: 409 },
          );
        }
        throw new Error(`Unexpected method: ${init.method}`);
      }),
    );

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

    await view.findByText(/No availability slots yet/i);

    const startInput = view.getByLabelText('Slot start time') as HTMLInputElement;
    fireEvent.change(startInput, { target: { value: '2029-12-06T10:00' } });
    fireEvent.click(view.getByRole('button', { name: /Add slot/i }));

    await view.findByText(/already have a slot that overlaps/i);

    await waitFor(() => {
      expect(getCount).toBeGreaterThanOrEqual(2);
      expect(view.queryByText(/No availability slots yet/i)).toBeNull();
      expect(view.getByRole('button', { name: /^Delete$/i })).toBeTruthy();
    });
  });
});
