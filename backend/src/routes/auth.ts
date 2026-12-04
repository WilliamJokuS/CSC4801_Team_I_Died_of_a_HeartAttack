import { Router, type RequestHandler } from 'express';
import { limitAuthRequests, type AuthLimits } from '../auth/limits.js';
import { getMe, login, register, revokeSession, type AuthDeps } from '../auth/service.js';
import { requireAuth } from '../middleware/auth.js';
import { jsonBody } from '../middleware/jsonBody.js';

export function authRouter(deps: AuthDeps, limits?: AuthLimits): Router {
  const router = Router();
  const protect = limits ? limitAuthRequests(limits) : (handler: RequestHandler) => [jsonBody, handler];
  const authenticated = requireAuth(deps.jwtSecret, deps.prisma);

  router.post('/auth/register', ...protect(async (req, res) => {
    res.status(201).json(await register(deps, req.body));
  }));

  router.post('/auth/login', ...protect(async (req, res) => {
    res.json(await login(deps, req.body));
  }));

  router.post('/auth/logout', authenticated, async (req, res) => {
    await revokeSession(deps, req.auth!);
    res.status(204).end();
  });

  router.get('/me', authenticated, async (req, res) => {
    res.json(await getMe(deps, req.auth!.sub));
  });

  return router;
}
