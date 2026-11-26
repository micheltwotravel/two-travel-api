import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { villaBlocks } from '../db/schema.js';

/** Bloqueos activos (los holds vencidos no cuentan). Rango [from, to) sobre fechas de noche. */
const activeBlock = (now: Date) => or(isNull(villaBlocks.holdExpiresAt), gt(villaBlocks.holdExpiresAt, now));

export async function isAvailable(db: Pick<Db, 'select'>, villaId: string, checkIn: string, checkOut: string, now = new Date()) {
  const rows = await db.select({ id: villaBlocks.id }).from(villaBlocks).where(and(
    eq(villaBlocks.villaId, villaId), lt(villaBlocks.startDate, checkOut), gt(villaBlocks.endDate, checkIn), activeBlock(now),
  )).limit(1);
  return rows.length === 0;
}

export async function blockedRanges(db: Pick<Db, 'select'>, villaId: string, from: string, to: string, now = new Date()) {
  return db.select({ start: villaBlocks.startDate, end: villaBlocks.endDate, reason: villaBlocks.reason }).from(villaBlocks).where(and(
    eq(villaBlocks.villaId, villaId), lt(villaBlocks.startDate, to), gt(villaBlocks.endDate, from), activeBlock(now),
  ));
}

/** IDs de villas libres para un rango (para el filtro del listado con fechas). */
export async function unavailableVillaIds(db: Pick<Db, 'selectDistinct'>, checkIn: string, checkOut: string, now = new Date()) {
  const rows = await db.selectDistinct({ id: villaBlocks.villaId }).from(villaBlocks).where(and(
    lt(villaBlocks.startDate, checkOut), gt(villaBlocks.endDate, checkIn), activeBlock(now),
  ));
  return new Set(rows.map((r) => r.id));
}

export const lockVilla = (tx: Pick<Db, 'execute'>, villaId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${villaId}))`);
