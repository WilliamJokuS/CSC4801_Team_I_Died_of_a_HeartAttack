/**
 * Regression test for Audit Issue #32:
 * Global express.json() middleware returns 400 INVALID_JSON before authentication, role,
 * and ownership checks on protected routes (including body-less GET/DELETE routes).
 *
 * Scope: FP-AUTH-3, FP-SEC-1, Contract/API_Contract.md:17, backend/README.md:86.
 * Target file: backend/src/app.ts
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { tokenFor, useApp } from '../support/server.js';

describe('Audit Issue #32: Auth, role, and ownership checks run before JSON body parsing', () => {
  const ctx = useApp();
  let aliceId: string;
  let bobId: string;
  let acmeId: string;
  let harborId: string;
  let acmeJobId: string;
  let aliceAppId: string;

  beforeEach(() => {
    aliceId = ctx.db.addUser({ role: 'Candidate', email: 'alice@example.test' });
    bobId = ctx.db.addUser({ role: 'Candidate', email: 'bob@example.test' });
    acmeId = ctx.db.addUser({ role: 'Employer', email: 'hr@acme.example.test' });
    harborId = ctx.db.addUser({ role: 'Employer', email: 'hr@harbor.example.test' });
    acmeJobId = ctx.db.addJob({ employerId: acmeId, title: 'Data Analyst' });
    aliceAppId = ctx.db.addApplication({ jobId: acmeJobId, candidateId: aliceId, status: 'Interviewing' });
  });

  it('(FP-AUTH-3): unauthenticated request with malformed JSON returns 401 UNAUTHORIZED, not 400 INVALID_JSON', async () => {
    const postRes = await ctx.api.request('POST', '/jobs', { rawBody: '{' });
    expect(postRes.status).toBe(401);
    expect(postRes.body.error.code).toBe('UNAUTHORIZED');

    const getRes = await ctx.api.request('GET', '/candidates/me/profile', { rawBody: '{' });
    expect(getRes.status).toBe(401);
    expect(getRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('(FP-AUTH-3): wrong-role request with malformed JSON returns 403 FORBIDDEN, not 400 INVALID_JSON', async () => {
    const candToken = tokenFor(aliceId, 'Candidate');
    const empToken = tokenFor(acmeId, 'Employer');

    const candPost = await ctx.api.request('POST', '/jobs', { token: candToken, rawBody: '{' });
    expect(candPost.status).toBe(403);
    expect(candPost.body.error.code).toBe('FORBIDDEN');

    const empGet = await ctx.api.request('GET', '/candidates/me/profile', { token: empToken, rawBody: '{' });
    expect(empGet.status).toBe(403);
    expect(empGet.body.error.code).toBe('FORBIDDEN');
  });

  it('(FP-AUTH-3, FP-SEC-1): non-owner request with malformed JSON returns 403 FORBIDDEN, not 400 INVALID_JSON', async () => {
    const harborToken = tokenFor(harborId, 'Employer');
    const bobToken = tokenFor(bobId, 'Candidate');

    const putJob = await ctx.api.request('PUT', `/jobs/${acmeJobId}`, { token: harborToken, rawBody: '{' });
    expect(putJob.status).toBe(403);
    expect(putJob.body.error.code).toBe('FORBIDDEN');

    const deleteJob = await ctx.api.request('DELETE', `/jobs/${acmeJobId}`, { token: harborToken, rawBody: '{' });
    expect(deleteJob.status).toBe(403);
    expect(deleteJob.body.error.code).toBe('FORBIDDEN');

    const bookOther = await ctx.api.request('POST', `/applications/${aliceAppId}/book`, {
      token: bobToken,
      rawBody: '{',
    });
    expect(bookOther.status).toBe(403);
    expect(bookOther.body.error.code).toBe('FORBIDDEN');
  });
});
