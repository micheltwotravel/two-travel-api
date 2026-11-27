import { buildApp } from './app.js';
import { expireStaleBookings } from './domain/bookings.js';
import { processOutbox } from './domain/outbox.js';
import { syncAllIcal } from './domain/ical.js';
import { syncLeadsToHubspot } from './domain/hubspot.js';

const { app, ctx, handle } = await buildApp();
await handle.migrate();
if (ctx.cfg.DEMO_SEED === 'true' && ctx.cfg.NODE_ENV !== 'production') { const { seed } = await import('./db/seed.js'); await seed(ctx.db); }

if (ctx.cfg.CATALOG_IMPORT === 'true') {
  const { readFile } = await import('node:fs/promises');
  const { catalogItem } = await import('./domain/catalog.js');
  const { importCatalog } = await import('./domain/catalog.js');
  const { z } = await import('zod');
  const { eq, inArray } = await import('drizzle-orm');
  const { experiences } = await import('./db/schema.js');
  const file = new URL('../data/catalog.json', import.meta.url);
  const items = z.array(catalogItem).parse(JSON.parse(await readFile(file, 'utf8')).items);
  const r = await importCatalog(ctx.db, items, { copPerUsd: ctx.cfg.COP_PER_USD });
  // los 3 productos de ejemplo del seed dejan de mostrarse cuando hay catálogo real
  await ctx.db.update(experiences).set({ status: 'draft' }).where(inArray(experiences.slug, ['rosario-islands-private-boat', 'sunset-sail-bay', 'walled-city-food-walk']));
  void eq; app.log.info({ catalog: r }, 'catálogo importado');
}

const timers = [
  setInterval(() => expireStaleBookings(ctx.db).catch((e) => app.log.error(e)), 60_000),
  setInterval(() => syncLeadsToHubspot(ctx.db, ctx.cfg).catch((e) => app.log.error(e)), 30_000),
  setInterval(() => syncAllIcal(ctx.db).catch((e) => app.log.error(e)), 15 * 60_000),
  setInterval(() => processOutbox(ctx.db, ctx.cfg).catch((e) => app.log.error(e)), 15_000),
];
const shutdown = async () => { timers.forEach(clearInterval); await app.close(); process.exit(0); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);

await app.listen({ port: ctx.cfg.PORT, host: ctx.cfg.HOST });
