/**
 * Regression test for Audit Issue #42:
 * Chrome's <input type="email"> submits IDN domains in Punycode (e.g. xn--bcher-kva.example),
 * while Firefox submits the Unicode domain (e.g. bücher.example). An account registered via
 * Chrome's Punycode spelling must be able to log in using Firefox's Unicode spelling (and vice versa).
 *
 * Scope: FP-AUTH-1, Contract/API_Contract.md:116.
 * Target file: backend/src/auth/service.ts
 */
import { describe, expect, it } from 'vitest';
import { useApp } from '../support/server.js';

describe('Audit Issue #42: IDN email domain canonicalization across register and login', () => {
  const ctx = useApp();

  it.each([
    ['owncase1@xn--bcher-kva.example', 'owncase1@bücher.example'],
    ['owncase2@xn--caf-dma.example', 'owncase2@café.example'],
  ])('(FP-AUTH-1): account registered with Punycode %s can log in with Unicode %s', async (punycodeEmail, unicodeEmail) => {
    const password = 'ValidPassword123!';
    const reg = await ctx.api.request('POST', '/auth/register', {
      body: {
        email: punycodeEmail,
        password,
        display_name: 'IDN Candidate',
        role: 'Candidate',
      },
    });
    expect(reg.status).toBe(201);

    // Firefox submits the Unicode domain spelling the user typed; login must succeed with 200 and same user ID.
    const login = await ctx.api.request('POST', '/auth/login', {
      body: { email: unicodeEmail, password },
    });
    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(reg.body.user.id);
  });
});
