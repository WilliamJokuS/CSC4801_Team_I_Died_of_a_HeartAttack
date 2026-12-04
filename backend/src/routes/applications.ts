import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseJsonBody } from '../middleware/jsonBody.js';
import { parseId } from '../lib/params.js';
import {
  listMyApplications,
  loadEmployerOwnedApplication,
  setStatus,
  type ApplicationDeps,
} from '../applications/service.js';
import { bookSlot, listAvailableSlots, loadOwnedApplication } from '../scheduling/service.js';

export function applicationsRouter(deps: ApplicationDeps & { jwtSecret: string }): Router {
  const router = Router();
  const authenticated = requireAuth(deps.jwtSecret, deps.prisma);
  const candidate = [authenticated, requireRole('Candidate')];
  const employer = [authenticated, requireRole('Employer')];

  router.get('/applications/mine', ...candidate, async (req, res) => {
    res.json(await listMyApplications(deps, req.auth!.sub));
  });

  router.put('/applications/:id/status', ...employer, async (req, res) => {
    const applicationId = parseId(req.params.id, 'Application');
    await loadEmployerOwnedApplication(deps, req.auth!.sub, applicationId);
    await parseJsonBody(req, res);
    res.json(await setStatus(deps, req.auth!.sub, applicationId, req.body, { ownershipVerified: true }));
  });

  router.get('/applications/:id/available-slots', ...candidate, async (req, res) => {
    res.json(await listAvailableSlots(deps, req.auth!.sub, parseId(req.params.id, 'Application')));
  });

  router.post('/applications/:id/book', ...candidate, async (req, res) => {
    const applicationId = parseId(req.params.id, 'Application');
    await loadOwnedApplication(deps.prisma, req.auth!.sub, applicationId);
    await parseJsonBody(req, res);
    res.json(await bookSlot(deps, req.auth!.sub, applicationId, req.body, { ownershipVerified: true }));
  });

  return router;
}
