import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Role } from '../generated/prisma/enums.js';

export interface TokenClaims {
  sub: string; // user id
  role: Role;
}

export interface VerifiedTokenClaims extends TokenClaims {
  sessionKey: string;
  expiresAt: Date;
}

export function signToken(claims: TokenClaims, secret: string, expiresIn: string): string {
  return jwt.sign({ role: claims.role }, secret, {
    subject: claims.sub,
    jwtid: randomUUID(),
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

/** Returns the claims, or null if the token is missing, malformed, tampered, or expired. */
export function verifyToken(token: string, secret: string): VerifiedTokenClaims | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload === 'string' || typeof payload.sub !== 'string') return null;
    if (payload.role !== 'Candidate' && payload.role !== 'Employer') return null;
    if (typeof payload.exp !== 'number' || !Number.isSafeInteger(payload.exp)) return null;
    const expiresAt = new Date(payload.exp * 1000);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) return null;
    // Identify a session from verified claims, not the raw bearer token. Preserve
    // compatibility with tokens issued before unique JWT IDs were introduced.
    if (payload.jti !== undefined && typeof payload.jti !== 'string') return null;
    if (!payload.jti && (typeof payload.iat !== 'number' || !Number.isSafeInteger(payload.iat))) return null;
    const identity = payload.jti
      ? ['jti', payload.sub, payload.jti, payload.exp]
      : ['legacy', payload.sub, payload.role, payload.iat, payload.exp];
    const sessionKey = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    return { sub: payload.sub, role: payload.role, sessionKey, expiresAt };
  } catch {
    return null;
  }
}
