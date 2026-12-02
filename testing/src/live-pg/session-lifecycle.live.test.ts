import { PrismaPg } from '@prisma/adapter-pg';
import inject from 'light-my-request';
import { expect, it } from 'vitest';
import { createApp } from '../../../backend/src/app.js';
import { PrismaClient } from '../../../backend/src/generated/prisma/client.js';
import { TEST_JWT_SECRET } from '../support/server.js';
import { migrate, withTestDatabase } from '../support/postgres.js';

it('persists session logout across independent app and database clients (improvement #16)', async () => {
  await withTestDatabase(async (client, url) => {
    await migrate(client);
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const otherPrisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const deps = { jwtSecret: TEST_JWT_SECRET, jwtExpiresIn: '1h' };
    const first = createApp({ ...deps, prisma });
    const second = createApp({ ...deps, prisma: otherPrisma });
    try {
      const credentials = { email: 'session@example.test', password: 'test-account-password' };
      const registered = await inject(first, {
        method: 'POST', url: '/api/auth/register',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ ...credentials, role: 'Candidate', display_name: 'Session test' }),
      });
      expect(registered.statusCode).toBe(201);
      const loggedIn = await inject(second, {
        method: 'POST', url: '/api/auth/login',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify(credentials),
      });
      expect(loggedIn.statusCode).toBe(200);
      const original = registered.json().token;
      const separateSession = loggedIn.json().token;
      expect(original).not.toBe(separateSession);
      const headers = (token: string) => ({ authorization: `Bearer ${token}` });
      expect((await inject(first, { method: 'POST', url: '/api/auth/logout', headers: headers(original) })).statusCode).toBe(204);
      expect(await otherPrisma.revokedSession.count()).toBe(1);
      expect((await inject(second, { method: 'GET', url: '/api/me', headers: headers(original) })).statusCode).toBe(401);
      expect((await inject(second, { method: 'GET', url: '/api/me', headers: headers(separateSession) })).statusCode).toBe(200);
    } finally {
      await Promise.all([prisma.$disconnect(), otherPrisma.$disconnect()]);
    }
  });
});
