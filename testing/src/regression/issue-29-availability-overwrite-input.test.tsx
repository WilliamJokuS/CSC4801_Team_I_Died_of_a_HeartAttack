// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #29:
 * While POST /api/employers/me/availability is in flight, the Slot start time input remains
 * enabled and accepts a new time, then overwrites it with the previous slot's end time when
 * the request completes.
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

describe('Audit Issue #29: Availability slot creation must not overwrite a later entered start time', () => {
  it('(FP-SCHED-1): either disables the start time input while creating or preserves a newer start time entered in flight', async () => {
    let resolveCreate!: (res: Response) => void;
    const createPromise = new Promise<Response>((resolve) => {
      resolveCreate = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          return Response.json([]);
        }
        if (init.method === 'POST') {
          return createPromise;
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

    const startInput = (await view.findByLabelText('Slot start time')) as HTMLInputElement;
    fireEvent.change(startInput, { target: { value: '2029-12-06T10:00' } });
    fireEvent.submit(startInput.closest('form')!);

    await waitFor(() => {
      expect(view.getByRole('button', { name: /Creating/i }).hasAttribute('disabled')).toBe(true);
    });

    const inputDisabledDuringCreate = startInput.disabled;
    if (!inputDisabledDuringCreate) {
      // User enters their next desired slot while the input is still enabled.
      fireEvent.change(startInput, { target: { value: '2029-12-06T14:00' } });
      expect(startInput.value).toBe('2029-12-06T14:00');
    }

    resolveCreate(
      Response.json(
        {
          id: 'slot-1',
          employer_id: 'emp-1',
          start_time: new Date('2029-12-06T10:00').toISOString(),
          end_time: new Date('2029-12-06T10:30').toISOString(),
          is_booked: false,
        },
        { status: 201 },
      ),
    );

    await view.findByText('Availability slot added');

    if (!inputDisabledDuringCreate) {
      // If the input remained editable during creation, the newer value must not be clobbered to 10:30.
      expect(startInput.value).toBe('2029-12-06T14:00');
    }
  });
});
