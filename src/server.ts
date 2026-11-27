import { buildApp } from './app.js';
import { expireStaleBookings } from './domain/bookings.js';
import { processOutbox } from './domain/outbox.js';
import { syncAllIcal } from './domain/ical.js';
import { syncLeadsToHubspot } from './domain/hubspot.js';

const { app, ctx, handle } = await buildApp();
await handle.migrate();
if (ctx.cfg.DEMO_SEED === 'true' && ctx.cfg.NODE_ENV !== 'production') { const { seed } = await import('./db/seed.js'); await seed(ctx.db); }

const timers = [
  setInterval(() => expireStaleBookings(ctx.db).catch((e) => app.log.error(e)), 60_000),
  setInterval(() => syncLeadsToHubspot(ctx.db, ctx.cfg).catch((e) => app.log.error(e)), 30_000),
  setInterval(() => syncAllIcal(ctx.db).catch((e) => app.log.error(e)), 15 * 60_000),
  setInterval(() => processOutbox(ctx.db, ctx.cfg).catch((e) => app.log.error(e)), 15_000),
];
const shutdown = async () => { timers.forEach(clearInterval); await app.close(); process.exit(0); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);

await app.listen({ port: ctx.cfg.PORT, host: ctx.cfg.HOST });
