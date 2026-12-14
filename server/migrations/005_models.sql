-- Modelos en la página web y baja de unidades.

-- Cómo se cobra cada unidad:
--   general: tarifa general con temporadas (la de siempre)
--   own:     tarifa propia de la unidad (daily_rate_cents / weekly_rate_cents)
--   quote:   sin precio publicado; se cotiza por WhatsApp y el personal fija el total
ALTER TABLE vehicle
  ADD COLUMN price_policy text NOT NULL DEFAULT 'general' CHECK (price_policy IN ('general', 'own', 'quote')),
  ADD COLUMN deleted_at timestamptz;
UPDATE vehicle SET price_policy = 'own' WHERE daily_rate_cents IS NOT NULL;
