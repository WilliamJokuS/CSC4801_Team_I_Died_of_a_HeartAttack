// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #38:
 * After creating a slot locally, if that slot is deleted externally and a later Add slot
 * fails with 409 SLOT_OVERLAP, EmployerAvailabilityPage's mergeLocal refresh resurrects
 * the externally deleted slot as a zombie Available row.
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

describe('Audit Issue #38: 409 SLOT_OVERLAP refresh must not resurrect externally deleted slots', () => {
  it('(FP-SCHED-1): rendered slot list equals the server list after 409 SLOT_OVERLAP when a locally created slot was deleted externally', async () => {
    const slot1 = {
      id: 'slot-1-deleted-externally',
      employer_id: 'emp-1',
      start_time: '2029-12-06T02:00:00.000Z',
      end_time: '2029-12-06T02:30:00.000Z',
      is_booked: false,
      booking: null,
    };
    const slot2 = {
      id: 'slot-2-on-server',
      employer_id: 'emp-1',
      start_time: '2029-12-06T04:00:00.000Z',
      end_time: '2029-12-06T04:30:00.000Z',
      is_booked: false,
      booking: null,
    };

    let getCount = 0;
    let postCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          getCount += 1;
          // Initial load: empty. Refresh after 409: slot1 was deleted externally, only slot2 exists.
          return Response.json(getCount === 1 ? [] : [slot2]);
        }
        if (init.method === 'POST') {
          postCount += 1;
          if (postCount === 1) {
            return Response.json(slot1, { status: 201 });
          }
          return Response.json(
            { error: { code: 'SLOT_OVERLAP', message: 'You already have a slot that overlaps this time' } },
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

    // Step 1: Create slot1 locally (recorded in locallyCreatedIds).
    const startInput = view.getByLabelText('Slot start time') as HTMLInputElement;
    fireEvent.change(startInput, { target: { value: '2029-12-06T10:00' } });
    fireEvent.click(view.getByRole('button', { name: /Add slot/i }));
    await view.findByText('Availability slot added');
    expect(view.getAllByRole('button', { name: /^Delete$/i })).toHaveLength(1);

    // Step 2: Externally slot1 is deleted and slot2 exists; user tries to add an overlapping slot -> 409.
    fireEvent.change(startInput, { target: { value: '2029-12-06T12:00' } });
    fireEvent.click(view.getByRole('button', { name: /Add slot/i }));
    await view.findByText(/already have a slot that overlaps/i);

    // After refresh, server has exactly 1 slot (slot2); deleted slot1 must NOT reappear as a 2nd row.
    await waitFor(() => {
      expect(getCount).toBeGreaterThanOrEqual(2);
      expect(view.getAllByRole('button', { name: /^Delete$/i })).toHaveLength(1);
    });
  });
});
