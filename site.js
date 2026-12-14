// Código compartido por todas las páginas del sitio público (español e inglés):
// configuración de la API, menú móvil, año del pie y "precio desde" en pesos y dólares.
(() => {
  const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
  const lang = document.body.dataset.lang === 'en' ? 'en' : 'es';
  const locale = lang === 'en' ? 'en-US' : 'es-MX';
  const WHATSAPP = '529995095005';

  const fmtMXN = cents => `$${Math.round(cents / 100).toLocaleString(locale)} MXN`;
  // El dólar es solo referencia: se redondea a dólares enteros.
  const fmtUSD = (cents, rate) => (rate ? `US$${Math.round(cents / 100 / rate).toLocaleString(locale)}` : '');

  let pricingPromise = null, modelsPromise = null;
  const TURI = window.TURI = {
    lang, locale, fmtMXN, fmtUSD,
    API_BASE: LOCAL ? 'http://localhost:3001/v1' : 'https://api.turiexpress.com.mx/v1',
    waLink: text => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text || 'Hola')}`,
    t: (es, en) => (lang === 'en' ? en : es),
    pricing() {
      pricingPromise ??= fetch(`${TURI.API_BASE}/public/pricing`).then(r => (r.ok ? r.json() : null)).catch(() => null);
      return pricingPromise;
    },
    /** Modelos que se ofrecen en línea: { models: [{ type, capacity, from_daily_cents|null, from_weekly_cents }], usd_rate }. */
    models() {
      modelsPromise ??= fetch(`${TURI.API_BASE}/public/models`).then(r => (r.ok ? r.json() : null)).catch(() => null);
      return modelsPromise;
    },
    // Foto de cada modelo (las demás usan la de la Urvan).
    modelPhoto: type => `/auto-${({ 'Nissan Urvan': 'urvan-sencilla', 'Nissan Urvan Equipada': 'urvan-equipada', 'Toyota Avanza': 'toyota-avanza',
      'Toyota Sienna': 'toyota-sienna', 'Kia K3': 'kia-k3' })[type] ?? 'urvan-sencilla'}.webp`,
    // Precio por día sin decimales: "$1,800".
    shortMXN: cents => `$${Math.round(cents / 100).toLocaleString(locale)}`,
  };

  // Menú móvil
  const toggle = document.querySelector('.menu-toggle');
  const mobileNav = document.querySelector('#mobile-nav');
  if (toggle && mobileNav) {
    const setOpen = open => {
      mobileNav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? TURI.t('Cerrar menú', 'Close menu') : TURI.t('Abrir menú', 'Open menu'));
    };
    toggle.addEventListener('click', () => setOpen(!mobileNav.classList.contains('open')));
    mobileNav.addEventListener('click', e => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
    document.addEventListener('click', e => { if (!mobileNav.contains(e.target) && !toggle.contains(e.target)) setOpen(false); });
  }

  document.querySelectorAll('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  // "Desde $X / día": el precio más bajo del modelo (por defecto la Nissan Urvan), con el ahorro de la
  // renta semanal y la referencia en dólares. Los modelos sin precio publicado dicen "Precio a cotizar".
  const boxes = document.querySelectorAll('[data-price-from]');
  const cards = document.querySelectorAll('[data-model-price]');
  if (boxes.length || cards.length) {
    TURI.models().then(res => {
      if (!res) return;
      const find = type => res.models.find(m => m.type === type);
      const perDay = TURI.t('/ día', '/ day');
      const saving = m => {
        if (!m.from_daily_cents || !m.from_weekly_cents) return 0;
        return Math.round((1 - m.from_weekly_cents / 7 / m.from_daily_cents) * 100);
      };
      boxes.forEach(box => {
        const m = find(box.dataset.model || 'Nissan Urvan') ?? res.models.find(x => x.from_daily_cents);
        if (!m?.from_daily_cents) return;
        const usd = fmtUSD(m.from_daily_cents, res.usd_rate);
        const off = saving(m);
        box.querySelector('[data-mxn]').innerHTML = `${TURI.shortMXN(m.from_daily_cents)} <em>MXN ${perDay}</em>`;
        box.querySelector('[data-usd]').innerHTML = [
          off >= 5 ? `<b class="save">${TURI.t(`Por semana ahorras ${off}%`, `Save ${off}% by the week`)}</b>` : '',
          usd ? TURI.t(`≈ ${usd} por día · cobro en pesos`, `≈ ${usd} per day · charged in pesos`) : '',
        ].filter(Boolean).join('<br>');
        box.hidden = false;
      });
      cards.forEach(el => {
        const m = find(el.dataset.modelPrice);
        const card = el.closest('[data-model]');
        // Modelo que hoy no se ofrece en línea: solo WhatsApp.
        if (!m) { card?.querySelector('[data-book]')?.setAttribute('hidden', ''); return; }
        el.innerHTML = m.from_daily_cents
          ? `<small>${TURI.t('Desde', 'From')}</small> <strong>${TURI.shortMXN(m.from_daily_cents)}</strong> <span>MXN ${perDay}</span>`
          : `<strong class="quote">${TURI.t('Precio a cotizar', 'Price on request')}</strong>`;
        el.hidden = false;
      });
    });
  }
})();
