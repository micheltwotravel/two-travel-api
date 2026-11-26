import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { seed } from '../src/db/seed.js';
import { MockProvider } from '../src/providers/payments.js';
import { createHmac } from 'node:crypto';
import { addDays, today } from '../src/lib/dates.js';

export async function testApp(env: Record<string, string> = {}) {
  const cfg = loadConfig({ NODE_ENV: 'test', ADMIN_API_KEY: 'admin-key-for-tests-123', MOCK_PAYMENT_WEBHOOK_SECRET: 'whsec', ...env } as NodeJS.ProcessEnv);
  const built = await buildApp({ cfg, payments: new MockProvider(cfg.MOCK_PAYMENT_WEBHOOK_SECRET) });
  await built.handle.migrate();
  await seed(built.ctx.db);
  const signed = (body: object) => { const raw = JSON.stringify(body); return { raw, sig: createHmac('sha256', cfg.MOCK_PAYMENT_WEBHOOK_SECRET).update(raw).digest('hex') }; };
  return { ...built, signed };
}
export const inDays = (n: number) => addDays(today(), n);
export const admin = { authorization: 'Bearer admin-key-for-tests-123' };
