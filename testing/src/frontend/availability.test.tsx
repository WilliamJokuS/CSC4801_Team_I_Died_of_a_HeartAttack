// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../frontend/src/context/auth-context';
import { ToastProvider } from '../../../frontend/src/context/ToastContext';
import { formatDateTime } from '../../../frontend/src/lib/formatDateTime';
import EmployerAvailabilityPage from '../../../frontend/src/pages/EmployerAvailabilityPage';
import type { EmployerSlot } from '../../../frontend/src/types';

function renderAvailability(initialSlots: EmployerSlot[] = []) {
  const writes: { start_time: string; end_time: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') return Response.json(initialSlots);
    const payload = JSON.parse(String(init?.body));
    writes.push(payload);
    return Response.json({ id: 'slot', ...payload, is_booked: false });
  }));

  const view = render(
    <AuthContext.Provider value={{
      user: { id: 'employer-1', role: 'Employer', email: 'hr@demo.test', display_name: 'HR', created_at: '' },
      isLoading: false, login: async () => {}, register: async () => {},
      logout: async () => {}, previewAs: () => {},
    }}>
      <ToastProvider><EmployerAvailabilityPage /></ToastProvider>
    </AuthContext.Provider>,
  );
  return { ...view, writes };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('rejects a nonexistent daylight-saving wall time without silently changing it', async () => {
  vi.stubEnv('TZ', 'America/Los_Angeles');
  vi.setSystemTime(new Date('2027-03-13T12:00:00Z'));
  const view = renderAvailability();
  const start = await view.findByLabelText('Slot start time');
  fireEvent.change(start, { target: { value: '2027-03-14T02:30' } });
  fireEvent.submit(start.closest('form')!);

  await view.findByText(/does not exist in your time zone/i);
  expect(view.writes).toEqual([]);
  expect((start as HTMLInputElement).value).toBe('2027-03-14T02:30');
});

it('distinguishes both offsets of a repeated time and allows the future occurrence', async () => {
  vi.stubEnv('TZ', 'America/Los_Angeles');
  vi.setSystemTime(new Date('2027-11-07T09:10:00Z'));
  const view = renderAvailability();
  const start = await view.findByLabelText('Slot start time');
  fireEvent.change(start, { target: { value: '2027-11-07T01:30' } });
  const select = view.getByLabelText<HTMLSelectElement>(/Time zone offset/i);
  expect(view.getByRole<HTMLOptionElement>('option', { name: /UTC-07:00/ }).disabled).toBe(true);
  const second = view.getByRole<HTMLOptionElement>('option', { name: /UTC-08:00/ });
  expect(second.disabled).toBe(false);
  fireEvent.change(select, { target: { value: second.value } });
  fireEvent.submit(start.closest('form')!);

  await view.findByText('Availability slot added');
  expect(view.writes).toEqual([{ start_time: '2027-11-07T09:30:00.000Z', end_time: '2027-11-07T10:00:00.000Z' }]);
});

it('preserves partial and cleared time inputs while editing', async () => {
  const view = renderAvailability();
  const start = await view.findByLabelText<HTMLInputElement>('Slot start time');
  fireEvent.change(start, { target: { value: '2030-05-05T10:03' } });
  expect(start.value).toBe('2030-05-05T10:03');
  fireEvent.change(start, { target: { value: '' } });
  fireEvent.blur(start);
  expect(start.value).toBe('');
});

it('reports a successful slot save when crypto.randomUUID is unavailable', async () => {
  vi.stubGlobal('crypto', {});
  const view = renderAvailability();
  const start = await view.findByLabelText('Slot start time');
  fireEvent.submit(start.closest('form')!);
  await view.findByText('Availability slot added');
  expect(view.queryByText(/Could not create slot/i)).toBeNull();
  expect(view.writes).toHaveLength(1);
});

it('transitions an unbooked slot out of Upcoming/Available at start and marks it expired at end while preserving booked history', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2027-06-15T09:59:00Z'));

  const unbookedSlot: EmployerSlot = {
    id: 'slot-unbooked',
    employer_id: 'employer-1',
    start_time: '2027-06-15T10:00:00Z',
    end_time: '2027-06-15T10:30:00Z',
    is_booked: false,
    booking: null,
  };
  const bookedSlot: EmployerSlot = {
    id: 'slot-booked',
    employer_id: 'employer-1',
    start_time: '2027-06-15T09:30:00Z',
    end_time: '2027-06-15T10:00:00Z',
    is_booked: true,
    booking: {
      application_id: 'app-1',
      job_id: 'job-1',
      job_title: 'Backend Engineer',
      candidate_id: 'cand-1',
      candidate_display_name: 'Alice Tan',
    },
  };

  const unbookedLabel = `${formatDateTime(unbookedSlot.start_time)} – ${formatDateTime(unbookedSlot.end_time)}`;
  const bookedLabel = `${formatDateTime(bookedSlot.start_time)} – ${formatDateTime(bookedSlot.end_time)}`;

  const view = renderAvailability([bookedSlot, unbookedSlot]);

  // 1. Just before start (09:59Z): unbooked slot is under Upcoming as Available.
  const upcomingBefore = (await view.findByRole('heading', { name: 'Upcoming' })).closest('section')!;
  const unbookedBeforeRow = within(upcomingBefore).getByText(unbookedLabel).closest('li')!;
  expect(within(unbookedBeforeRow).getByText('Available')).toBeTruthy();

  // 2. At start (10:00Z): unbooked slot leaves Upcoming and displays an unavailable status.
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  const upcomingAtStart = view.getByRole('heading', { name: 'Upcoming' }).closest('section')!;
  expect(within(upcomingAtStart).queryByText(unbookedLabel)).toBeNull();
  const unbookedAtStartRow = view.getByText(unbookedLabel).closest('li')!;
  expect(within(unbookedAtStartRow).queryByText(/^Available$/i)).toBeNull();
  expect(unbookedAtStartRow.textContent).toMatch(/unavailable|expired|started|in progress|closed|unbooked/i);

  // 3. At end (10:30Z): unbooked slot stays visible in Past with an expired status,
  //    while the separate booked slot retains its booking details.
  act(() => {
    vi.advanceTimersByTime(30 * 60_000);
  });
  const pastAtEnd = view.getByRole('heading', { name: 'Past' }).closest('section')!;
  const unbookedAtEndRow = within(pastAtEnd).getByText(unbookedLabel).closest('li')!;
  expect(within(unbookedAtEndRow).queryByText(/^Available$/i)).toBeNull();
  expect(unbookedAtEndRow.textContent).toMatch(/expired|unavailable|unbooked|past/i);

  const bookedAtEndRow = within(pastAtEnd).getByText(bookedLabel).closest('li')!;
  expect(within(bookedAtEndRow).getByText('Booked by Alice Tan (Backend Engineer)')).toBeTruthy();
});
