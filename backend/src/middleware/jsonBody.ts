import express, { type Request, type Response } from 'express';

/**
 * Route-scoped JSON body parser (100 kB limit).
 * Mounted only on routes that accept a JSON body, after authentication, role,
 * rate-limit, and resource existence/ownership checks so malformed, oversized,
 * or unsupported-charset bodies never mask 401/403/404/429/503 responses
 * (FP-AUTH-3, FP-SEC-1).
 */
export const jsonBody = express.json({ limit: '100kb' });

/**
 * Parses a JSON request body inside an async route handler after resource
 * existence and ownership have been verified.
 */
export function parseJsonBody(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    jsonBody(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
  });
}
