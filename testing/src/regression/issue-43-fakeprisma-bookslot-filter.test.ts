/**
 * Regression test for Audit Issue #43:
 * FakePrisma.$queryRaw at testing/src/support/fakePrisma.ts:279-280 ignores the
 * `AND employer_id = ...` and `AND candidate_id = ...` predicates used by bookSlot()
 * in backend/src/scheduling/service.ts:244-258.
 *
 * Scope: FP-TEST-1, FP-SCHED-2.
 * Target file: testing/src/support/fakePrisma.ts
 */
import { describe, expect, it } from 'vitest';
import { useApp } from '../support/server.js';

describe('Audit Issue #43: FakePrisma.$queryRaw enforces second WHERE predicate for bookSlot locking queries', () => {
  const ctx = useApp();

  it('(FP-TEST-1, FP-SCHED-2): SELECT id FROM availability_slots filters by employer_id and SELECT id FROM applications filters by candidate_id', async () => {
    const ownerEmp = ctx.db.addUser({ role: 'Employer', email: 'owner@example.test' });
    const otherEmp = ctx.db.addUser({ role: 'Employer', email: 'other@example.test' });
    const ownerCand = ctx.db.addUser({ role: 'Candidate', email: 'alice@example.test' });
    const otherCand = ctx.db.addUser({ role: 'Candidate', email: 'bob@example.test' });
    const jobId = ctx.db.addJob({ employerId: ownerEmp, title: 'Analyst' });
    const appId = ctx.db.addApplication({ jobId, candidateId: ownerCand, status: 'Interviewing' });
    const slotId = ctx.db.addSlot({ employerId: ownerEmp, start: new Date(Date.now() + 3_600_000) });

    // bookSlot locks the slot with WHERE id = $1::uuid AND employer_id = $2::uuid
    const wrongEmployerSlot = await ctx.db.client.$queryRaw<{ id: string }[]>`
      SELECT id FROM availability_slots
      WHERE id = ${slotId}::uuid AND employer_id = ${otherEmp}::uuid
      FOR UPDATE
    `;
    expect(wrongEmployerSlot).toEqual([]);

    const rightEmployerSlot = await ctx.db.client.$queryRaw<{ id: string }[]>`
      SELECT id FROM availability_slots
      WHERE id = ${slotId}::uuid AND employer_id = ${ownerEmp}::uuid
      FOR UPDATE
    `;
    expect(rightEmployerSlot).toEqual([{ id: slotId }]);

    // bookSlot locks the application with WHERE id = $1::uuid AND candidate_id = $2::uuid
    const wrongCandidateApp = await ctx.db.client.$queryRaw<{ id: string }[]>`
      SELECT id FROM applications
      WHERE id = ${appId}::uuid AND candidate_id = ${otherCand}::uuid
      FOR UPDATE
    `;
    expect(wrongCandidateApp).toEqual([]);

    const rightCandidateApp = await ctx.db.client.$queryRaw<{ id: string }[]>`
      SELECT id FROM applications
      WHERE id = ${appId}::uuid AND candidate_id = ${ownerCand}::uuid
      FOR UPDATE
    `;
    expect(rightCandidateApp).toEqual([{ id: appId }]);
  });
});
