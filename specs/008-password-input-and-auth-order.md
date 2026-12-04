# Spec 008: Password input compatibility and auth-before-body-parse ordering

- **Date:** 2026-12-04
- **Written by:** Backend (William)
- **Affects:** `POST /api/auth/register`, `POST /api/auth/login`, all protected `/api` routes, and `backend/README.md`

## Problem

1. Audit #31: `POST /api/auth/register` accepted passwords containing line breaks (`LF`, `CRLF`, `CR`) and other non-printable control characters. Standard HTML `<input type="password">` controls strip or alter line breaks per the WHATWG HTML value sanitization rules, preventing accounts registered via the API from replaying those credentials in the browser login form.
2. Audit #32: `express.json({ limit: '100kb' })` was mounted globally before the API routers, so malformed, oversized, or unsupported-charset JSON bodies returned `400 INVALID_JSON` / `413 PAYLOAD_TOO_LARGE` / `400 BAD_REQUEST` before authentication (`401`), role (`403`), ownership (`403`), missing-object (`404`), and auth rate/concurrency limit (`429`/`503`) checks — including on body-less `GET`/`DELETE`/`POST` routes and unknown routes.
3. Audit #27: `backend/README.md` still documented `-t BUG-BE` for `testing/src/regression` after commit `fad2679` renamed the regression test titles, causing the documented command to match zero tests and exit 0.

## Changes

- `POST /api/auth/register` rejects passwords containing C0/C1 control characters (`U+0000`–`U+001F`, `U+007F`–`U+009F`, including NUL, LF, CR, TAB), Unicode line/paragraph separators (`U+2028`, `U+2029`), or unpaired UTF-16 surrogates (`U+D800`–`U+DFFF`) with `400 VALIDATION_ERROR`. Printable ASCII (including spaces) and valid Unicode characters within 8–72 UTF-8 bytes continue to be accepted. `POST /api/auth/login` continues to verify credentials in constant time and return `401 INVALID_CREDENTIALS` on mismatch.
- JSON body parsing (`100kb` limit) is now route-scoped (`backend/src/middleware/jsonBody.ts`) and executes only on routes that accept a JSON body, strictly after authentication, role, auth rate/concurrency limits, and resource existence/ownership checks. Body-less routes (`GET`, `DELETE`, `POST /api/auth/logout`, `POST /api/jobs/:id/applications`, `GET /api/health`) and unknown routes do not parse request bodies.
- `backend/README.md` updates the documented regression verification command to run `src/regression` without the obsolete `-t BUG-BE` filter and removes the stale `BUG-BE` reference.

## Verification

- `testing/src/regression/issue-27-bug-be-command.test.ts`
- `testing/src/regression/issue-31-password-linebreak.test.tsx`
- `testing/src/regression/issue-32-malformed-json-before-auth.test.ts`
- Full unit, frontend, regression, and typecheck suites, plus in-container Docker checks.
