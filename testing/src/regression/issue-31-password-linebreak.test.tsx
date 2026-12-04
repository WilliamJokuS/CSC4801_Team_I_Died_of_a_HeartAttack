// @vitest-environment jsdom
/**
 * Regression test for Audit Issue #31:
 * POST /api/auth/register accepts passwords containing LF/CRLF line breaks, which the
 * normal HTML <input type="password"> login control strips/alters per WHATWG HTML spec,
 * preventing those registered accounts from logging in through the UI.
 *
 * Scope: FP-AUTH-1, Contract/API_Contract.md:117.
 * Target file: backend/src/auth/service.ts
 */
import { describe, expect, it } from 'vitest';
import { useApp } from '../support/server.js';

describe('Audit Issue #31: Registered passwords must be replayable through the normal login input', () => {
  const ctx = useApp();

  it.each([
    ['LF', 'Business\nDemo2026!'],
    ['CRLF', 'Business\r\nDemo2026!'],
  ])('(FP-AUTH-1): password with %s is either rejected at registration or replayable via <input type="password">', async (label, password) => {
    const email = `linebreak-${label.toLowerCase()}@example.test`;
    const reg = await ctx.api.request('POST', '/auth/register', {
      body: { email, password, display_name: 'Linebreak User', role: 'Candidate' },
    });

    if (reg.status === 400) {
      expect(reg.body.error.code).toBe('VALIDATION_ERROR');
      return;
    }

    // If the API accepted the password, entering that exact string into an HTML password input
    // and submitting it to /api/auth/login must authenticate successfully.
    expect(reg.status).toBe(201);
    const input = document.createElement('input');
    input.type = 'password';
    input.value = password;

    const login = await ctx.api.request('POST', '/auth/login', {
      body: { email, password: input.value },
    });
    expect(login.status).toBe(200);
  });
});
