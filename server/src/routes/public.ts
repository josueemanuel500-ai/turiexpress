import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BLOCKING, BUSINESS_OFFSET, dateSchema, freeVehicles, logEvent, money, phoneSchema, upsertClient } from '../common.js';
import { getSetting, pool, tx } from '../db.js';
import { seasonalQuote, type Pricing } from '../pricing.js';
import { getExtras, getSeasons } from '../operations.js';
import { notifyStaff } from '../push.js';
import { usdRate } from '../fx.js';
import { checkCoupon } from '../growth.js';
import { listModels, modelQuote, pricingContext } from '../models.js';

const modelParam = z.string().trim().min(2).max(60).optional();
const couponParam = z.string().trim().max(20).optional().transform(v => v || undefined);

const DEFAULT_PRICING: Pricing = { daily_cents: 0, weekly_cents: 0, deposit_cents: 0 };

export async function publicRoutes(app: FastifyInstance) {
  app.get('/v1/health', async () => ({ ok: true }));

  /** Cotización para el sitio: incluye temporadas (precios especiales por fecha). */
  app.get('/v1/public/quote', async req => {
    const q = z.object({ start_date: dateSchema, end_date: dateSchema, start_time: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
      coupon: couponParam, model: modelParam }).parse(req.query);
    const startsAt = `${q.start_date}T${q.start_time}:00${BUSINESS_OFFSET}`;
    const endsAt = `${q.end_date}T${q.start_time}:00${BUSINESS_OFFSET}`;
    if (new Date(endsAt) <= new Date(startsAt)) return { days: 0, total_cents: 0, seasons: [], usd_rate: null };
    const { pricing, seasons } = await pricingContext();
    const m = await modelQuote(pool, q.model ?? null, startsAt, endsAt, pricing, seasons);
    // Modelo sin precio publicado: el cliente aparta igual y el precio se confirma por WhatsApp.
    if (!m.price) return { days: m.days, quote_only: true, total_cents: 0, seasons: [], deposit_cents: pricing.deposit_cents, usd_rate: null, available: m.free };
    const r = m.price;
    const c = q.coupon ? await checkCoupon(pool, q.coupon, { days: r.days, total_cents: r.total_cents, channel: 'web' }) : null;
    return {
      days: r.days, subtotal_cents: r.total_cents, total_cents: r.total_cents - (c?.ok ? c.discount_cents : 0),
      discount_cents: c?.ok ? c.discount_cents : 0, coupon: c ? (c.ok ? { ok: true, code: c.coupon.code } : { ok: false, message: c.message }) : null,
      seasons: r.seasons, deposit_cents: pricing.deposit_cents, usd_rate: await usdRate(), available: m.free,
    };
  });

  /** Modelos que se ofrecen en la web, con pasajeros y precio "desde" (null = se cotiza). */
  app.get('/v1/public/models', async () => ({ models: await listModels(), usd_rate: await usdRate() }));

  app.get('/v1/public/pricing', async () => {
    const p = await getSetting('pricing', DEFAULT_PRICING);
    return { daily_cents: p.daily_cents, weekly_cents: p.weekly_cents, deposit_cents: p.deposit_cents, usd_rate: await usdRate() };
  });

  /** Ocupación pública: solo rangos de fechas por unidad, nunca datos del cliente. */
  app.get('/v1/public/availability', async req => {
    const q = z.object({ from: dateSchema, to: dateSchema }).parse(req.query);
    const [vehicles, busy] = await Promise.all([
      pool.query('SELECT id, name, vehicle_type FROM vehicle WHERE active AND on_website AND deleted_at IS NULL ORDER BY code'),
      pool.query(
        `SELECT vehicle_id, starts_at, ends_at FROM reservation
          WHERE vehicle_id IN (SELECT id FROM vehicle WHERE active AND on_website AND deleted_at IS NULL) AND status = ANY($3::reservation_status[])
            AND starts_at < (($2::date + 1)::timestamp AT TIME ZONE 'America/Merida')
            AND ends_at > ($1::date::timestamp AT TIME ZONE 'America/Merida')`,
        [q.from, q.to, BLOCKING],
      ),
    ]);
    return { vehicles: vehicles.rows, busy: busy.rows };
  });

  const request = z.object({
    start_date: dateSchema,
    end_date: dateSchema,
    start_time: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
    client_name: z.string().trim().min(3).max(150),
    client_phone: phoneSchema,
    pickup: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(1000).optional(),
    coupon: couponParam,
    model: modelParam,
    // Campo trampa: los bots lo llenan, las personas no lo ven.
    website: z.string().max(0).optional(),
  });

  app.post('/v1/public/reservations', { config: { rateLimit: { max: 6, timeWindow: '1 hour' } } }, async (req, reply) => {
    const b = request.parse(req.body);
    const startsAt = `${b.start_date}T${b.start_time}:00${BUSINESS_OFFSET}`;
    // La renta termina el último día a la misma hora de entrega (bloques de 24 h).
    const endsAt = `${b.end_date}T${b.start_time}:00${BUSINESS_OFFSET}`;
    if (new Date(startsAt) < new Date(Date.now() - 60 * 60 * 1000)) {
      return reply.code(422).send({ error: { message: 'La fecha de inicio ya pasó' } });
    }
    if (new Date(endsAt) <= new Date(startsAt)) {
      return reply.code(422).send({ error: { message: 'La devolución debe ser al menos un día después de la entrega' } });
    }

    const { pricing, seasons } = await pricingContext();
    const { hold_hours } = await getExtras();
    const model = b.model ?? null;
    // Precio previo para validar el cupón; la unidad y el precio definitivos se eligen dentro de la transacción.
    const pre = await modelQuote(pool, model, startsAt, endsAt, pricing, seasons);
    if (!pre.exists) return reply.code(422).send({ error: { message: 'Ese vehículo ya no está disponible en la página. Escríbenos por WhatsApp.' } });
    const days = pre.days;
    let coupon: { id: string; discount_cents: number } | null = null;
    if (b.coupon && pre.price) {
      const c = await checkCoupon(pool, b.coupon, { days, total_cents: pre.price.total_cents, channel: 'web' });
      if (!c.ok) return reply.code(422).send({ error: { message: c.message } });
      coupon = { id: c.coupon.id, discount_cents: c.discount_cents };
    }
    let total = 0, quoteOnly = false;

    // La solicitud aparta la unidad unas horas (estado "Apartada"): nadie más puede pedir esas fechas
    // mientras la confirmas. Si no se confirma a tiempo, se libera sola (ver reminders.ts).
    const result = await tx(async db => {
      const m = await modelQuote(db, model, startsAt, endsAt, pricing, seasons);
      if (!m.unit) return null;
      const unit = m.unit, q = m.price;
      quoteOnly = !q;
      total = q ? Math.max(0, q.total_cents - (coupon?.discount_cents ?? 0)) : 0;
      const client = await upsertClient(db, { full_name: b.client_name, phone: b.client_phone }, false);
      const { rows } = await db.query(
        `INSERT INTO reservation (service,status,starts_at,ends_at,pickup,passengers,client_name,client_phone,notes,
            client_id,vehicle_id,daily_rate_cents,weekly_rate_cents,quote_cents,guarantee_cents,source,price_mode,hold_until,
            discount_cents,coupon_id)
         VALUES ('rental','hold',$1,$2,$3,1,$4,$5,$6,$7,$8,$9,$10,$11,$12,'website',$16, now() + make_interval(hours => $13::int),$14,$15)
         RETURNING id, folio`,
        [startsAt, endsAt, b.pickup || 'Por confirmar', b.client_name, b.client_phone, b.notes ?? null,
          client.id, unit.id, q?.daily_cents ?? null, q?.weekly_cents ?? null, total, pricing.deposit_cents, hold_hours,
          q ? coupon?.discount_cents ?? 0 : 0, q ? coupon?.id ?? null : null, q ? 'auto' : 'manual'],
      );
      await logEvent(db, rows[0].id, null, 'created_public', { source: 'website', model: unit.vehicle_type });
      return { ...rows[0], vehicle: unit.name, model: unit.vehicle_type, blocked: client.blocked };
    });

    if (!result) {
      return reply.code(409).send({ error: { message: 'No hay unidades libres en esas fechas. Escríbenos por WhatsApp y te buscamos opción.' } });
    }

    notifyStaff({
      title: `Nueva solicitud ${result.folio}`,
      body: `${b.client_name} · ${result.model} · ${b.start_date} → ${b.end_date} (${days} día${days === 1 ? '' : 's'}) · ${quoteOnly ? 'precio por cotizar' : money(total)}${coupon ? ` · cupón ${b.coupon!.toUpperCase()}` : ''}${result.blocked ? ' · ⚠ cliente bloqueado' : ''}`,
      url: `/#/reservas/${result.id}`,
      tag: `reservation-${result.id}`,
      urgent: true,
    }, m => app.log.warn(m)).catch(error => app.log.error(error));

    return reply.code(201).send({
      reservation: { folio: result.folio, days, model: result.model, quote_only: quoteOnly, total_cents: total, discount_cents: coupon?.discount_cents ?? 0, guarantee_cents: pricing.deposit_cents },
    });
  });
}
