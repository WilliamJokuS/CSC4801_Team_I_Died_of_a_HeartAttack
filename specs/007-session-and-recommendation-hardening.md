# Spec 007: Session and recommendation hardening

- **Date:** 2026-12-02
- **Written by:** Backend (William)
- **Affects:** `POST /api/auth/logout`, authentication middleware, `GET /api/jobs`, and the internal `revoked_sessions` table.

## Motivation

These are voluntary robustness and security improvements based on audit issues #16 and #21. Neither is a repair-point claim.

## Changes

- Successful logout invalidates only the current bearer session on the server and returns the existing `204` response. Authenticated operations reject revoked sessions with the existing `401` response. Registration and login continue to return the same response shape, with a unique signed JWT session ID. Previously issued tokens with valid expiry and issue time still work until logout or expiration. A derived session identifier and expiry are stored in the database; raw tokens and signing secrets are not stored. Expired revocation records are removed during logout.
- Recommendation reads gather the candidate profile, active jobs and application flags within a single repeatable-read database transaction. The scoring formula, ordering and API response shape remain unchanged.

## Compatibility

The frontend request and response shapes remain unchanged. Apply the additive Prisma migration before starting the updated backend. A previously issued token is not forcibly invalidated simply by upgrading.

## Verification

Verify ordinary session lifecycle and independent sessions, persistence of revocation across app instances, the existing match-score behavior, and consistent recommendation reads.
