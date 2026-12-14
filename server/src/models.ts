// Modelos que se ofrecen en la página web: agrupa las unidades por tipo de vehículo
// (Nissan Urvan, Toyota Avanza…) y calcula el precio de cada una según su forma de cobro.
import { BLOCKING } from './common.js';
import { getSetting, pool, type Tx } from './db.js';
import { getSeasons } from './operations.js';
import { billableDays, quote, seasonalQuote, type Pricing } from './pricing.js';

export const DEFAULT_PRICING: Pricing = { daily_cents: 0, weekly_cents: 0, deposit_cents: 0 };

export type PricePolicy = 'general' | 'own' | 'quote';
type Unit = { id: string; code: string; name: string; vehicle_type: string; capacity: number;
  price_policy: PricePolicy; daily_rate_cents: number | null; weekly_rate_cents: number | null };
export type UnitPrice = { total_cents: number; daily_cents: number; weekly_cents: number; seasons: string[]; days: number };

/** Precio de una unidad para un rango, o null si se cotiza por WhatsApp. */
export function unitPrice(u: Unit, startsAt: Date, endsAt: Date, pricing: Pricing, seasons: Awaited<ReturnType<typeof getSeasons>>): UnitPrice | null {
  if (u.price_policy === 'quote') return null;
  if (u.price_policy === 'own' && u.daily_rate_cents != null) {
    const rates = { daily_cents: u.daily_rate_cents, weekly_cents: u.weekly_rate_cents ?? u.daily_rate_cents * 7 };
    const q = quote(billableDays(startsAt, endsAt), rates);
    return { total_cents: q.total_cents, ...rates, seasons: [], days: q.days };
  }
  const q = seasonalQuote(startsAt, endsAt, pricing, seasons);
  return { total_cents: q.total_cents, daily_cents: q.daily_cents, weekly_cents: q.weekly_cents, seasons: q.seasons, days: q.days };
}

/** Tarifa "desde" por día de una unidad (sin temporadas), o null si se cotiza. */
const fromDaily = (u: Unit, p: Pricing) =>
  u.price_policy === 'quote' ? null : u.price_policy === 'own' && u.daily_rate_cents != null ? u.daily_rate_cents : p.daily_cents || null;
const fromWeekly = (u: Unit, p: Pricing) =>
  u.price_policy === 'quote' ? null
    : u.price_policy === 'own' && u.daily_rate_cents != null ? (u.weekly_rate_cents ?? u.daily_rate_cents * 7) : p.weekly_cents || null;
const minOf = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };

const UNIT_SQL = `SELECT v.id, v.code, v.name, v.vehicle_type, v.capacity, v.price_policy, v.daily_rate_cents, v.weekly_rate_cents
  FROM vehicle v WHERE v.active AND v.on_website AND v.deleted_at IS NULL`;

/** Catálogo público: un renglón por modelo, con capacidad y precio "desde". */
export async function listModels() {
  const [{ rows }, pricing] = await Promise.all([pool.query(`${UNIT_SQL} ORDER BY v.code`), getSetting('pricing', DEFAULT_PRICING)]);
  const byType = new Map<string, Unit[]>();
  for (const u of rows as Unit[]) byType.set(u.vehicle_type, [...(byType.get(u.vehicle_type) ?? []), u]);
  return [...byType].map(([type, units]) => ({
    type,
    capacity: Math.max(...units.map(u => u.capacity)),
    units: units.length,
    from_daily_cents: minOf(units.map(u => fromDaily(u, pricing))),
    from_weekly_cents: minOf(units.map(u => fromWeekly(u, pricing))),
  }));
}

/** Tarifas y temporadas vigentes (se leen fuera de una transacción: el pool local tiene 1 conexión). */
export async function pricingContext() {
  return { pricing: await getSetting('pricing', DEFAULT_PRICING), seasons: await getSeasons() };
}

/**
 * Cotización de un modelo para un rango: entre las unidades libres de ese modelo elige la más barata
 * (si todas se cotizan, quote_only). Sin unidades libres cotiza con todas para mostrar el precio igual.
 */
export async function modelQuote(db: Tx | typeof pool, model: string | null, startsAt: string, endsAt: string,
  pricing: Pricing, seasons: Awaited<ReturnType<typeof getSeasons>>) {
  const { rows } = await db.query(
    `${UNIT_SQL} AND ($1::text IS NULL OR v.vehicle_type = $1) ORDER BY v.code`, [model]);
  const units = rows as Unit[];
  const busy = new Set((await db.query(
    `SELECT DISTINCT vehicle_id FROM reservation WHERE vehicle_id = ANY($1::uuid[]) AND status = ANY($2::reservation_status[])
        AND tstzrange(starts_at, ends_at, '[)') && tstzrange($3::timestamptz, $4::timestamptz, '[)')`,
    [units.map(u => u.id), BLOCKING, startsAt, endsAt])).rows.map(r => r.vehicle_id));
  const free = units.filter(u => !busy.has(u.id));
  const s = new Date(startsAt), e = new Date(endsAt);
  const priced = (free.length ? free : units).map(u => ({ unit: u, price: unitPrice(u, s, e, pricing, seasons) }));
  const best = priced.filter(p => p.price).sort((a, b) => a.price!.total_cents - b.price!.total_cents)[0] ?? priced[0] ?? null;
  return {
    exists: units.length > 0,
    free: free.length > 0,
    unit: free.length && best ? best.unit : null,
    price: best?.price ?? null,
    days: billableDays(s, e),
    deposit_cents: pricing.deposit_cents,
  };
}
