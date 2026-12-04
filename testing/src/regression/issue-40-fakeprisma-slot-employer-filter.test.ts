/**
 * Regression test for Audit Issue #40:
 * FakePrisma.$queryRaw ignores the `AND employer_id = ...` filter when locking an
 * availability_slots row for deleteSlot(), so the unit test for deleting another
 * employer's slot never exercises the production 403 branch at
 * backend/src/scheduling/service.ts:150-153.
 *
 * Scope: FP-TEST-1, FP-AUTH-3.
 * Target file: testing/src/support/fakePrisma.ts
 */
import { describe, expect, it } from 'vitest';
import { tokenFor, useApp } from '../support/server.js';

describe('Audit Issue #40: FakePrisma.$queryRaw respects employer_id filter in deleteSlot', () => {
  const ctx = useApp();

  it('(FP-TEST-1, FP-AUTH-3): $queryRaw filters by employer_id and DELETE another employer slot exercises the findUnique 403 branch', async () => {
    const ownerId = ctx.db.addUser({ role: 'Employer', email: 'acme@example.test' });
    const otherId = ctx.db.addUser({ role: 'Employer', email: 'northwind@example.test' });
    const slotId = ctx.db.addSlot({ employerId: ownerId, start: new Date(Date.now() + 3_600_000) });

    // PostgreSQL's WHERE id = $1::uuid AND employer_id = $2::uuid returns [] for a non-owner.
    const rawRows = await ctx.db.client.$queryRaw<{ employer_id: string; is_booked: boolean }[]>`
      SELECT employer_id, is_booked FROM availability_slots
      WHERE id = ${slotId}::uuid AND employer_id = ${otherId}::uuid
      FOR UPDATE
    `;
    expect(rawRows).toEqual([]);

    // Deleting another employer's slot must return 403 via the real !slot -> findUnique branch
    // (backend/src/scheduling/service.ts:150-153), not via an unreachable fallback.
    ctx.db.calls.length = 0;
    const res = await ctx.api.request('DELETE', `/employers/me/availability/${slotId}`, {
      token: tokenFor(otherId, 'Employer'),
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(
      ctx.db.calls.some((c) => c.model === 'availabilitySlot' && c.method === 'findUnique'),
      'Expected deleteSlot to fall through to tx.availabilitySlot.findUnique when $queryRaw filters by employer_id',
    ).toBe(true);
  });
});
