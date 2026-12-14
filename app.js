// Calendario público y solicitud de renta (español e inglés). Requiere site.js (window.TURI).
// La ocupación viene de la API propia y solo trae rangos de fechas por unidad, nunca datos de clientes.
(() => {
  const { API_BASE, waLink, t, locale, fmtMXN, fmtUSD, lang, modelPhoto, shortMXN } = window.TURI;
  if (!document.querySelector('#booking-form')) return;

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const humanDate = d => (d ? d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : t('Elige una fecha', 'Pick a date'));
  // Fecha local de Mérida (UTC-6) de un instante ISO.
  const meridaDate = s => new Date(new Date(s).getTime() - 6 * 3600e3).toISOString().slice(0, 10);
  const plural = (n, es, esP, en, enP) => `${n} ${n === 1 ? t(es, en) : t(esP, enP)}`;

  const state = {
    month: new Date(today.getFullYear(), today.getMonth(), 1),
    start: null, end: null,
    units: [{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }],
    allUnits: null,    // todas las unidades de la web, con su modelo (vehicle_type)
    models: [],        // modelos que se ofrecen en línea
    model: null,       // modelo elegido; null = cualquiera (sin conexión con el sistema)
    busy: [],          // { unit, from, to } en fechas locales AAAA-MM-DD
    pricing: null,     // { daily_cents, weekly_cents, deposit_cents, usd_rate }
    coupon: '',        // código aplicado (se valida en el servidor con cada cotización)
  };
  const $ = s => document.querySelector(s);

  const unitBusyOn = (unitId, d) => state.busy.some(b => b.unit === unitId && d >= b.from && d <= b.to);
  const freeUnitsOn = d => state.units.filter(u => !unitBusyOn(u.id, d)).length;
  const rangeHasFreeUnit = (s, e) => state.units.some(u => !state.busy.some(b => b.unit === u.id && b.from <= e && b.to >= s));

  async function loadAvailability() {
    const from = iso(new Date(state.month.getFullYear(), state.month.getMonth(), 1));
    const to = iso(new Date(state.month.getFullYear(), state.month.getMonth() + 2, 0));
    try {
      const res = await fetch(`${API_BASE}/public/availability?from=${from}&to=${to}`);
      if (!res.ok) throw new Error('availability');
      const { vehicles, busy } = await res.json();
      state.allUnits = vehicles;
      filterUnits();
      state.busy = busy.map(b => ({ unit: b.vehicle_id, from: meridaDate(b.starts_at), to: meridaDate(b.ends_at) }));
    } catch {
      // Sin conexión con el sistema: se deja elegir fechas y se confirma por WhatsApp.
      state.busy = [];
    }
    render();
  }

  const currentModel = () => state.models.find(m => m.type === state.model) ?? null;
  const modelName = () => state.model ?? 'Nissan Urvan';

  /** Solo cuentan las unidades del modelo elegido: un día está ocupado si no queda ninguna libre de ese modelo. */
  function filterUnits() {
    if (!state.allUnits) return;
    const mine = state.model ? state.allUnits.filter(u => u.vehicle_type === state.model) : state.allUnits;
    state.units = mine.length ? mine : state.allUnits.length ? [] : state.units;
  }

  function renderModels() {
    const box = $('#model-picker');
    if (!box || state.models.length < 2) { if (box) box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = state.models.map(m => `<button type="button" class="model-option" role="radio" aria-checked="${m.type === state.model}" data-model="${m.type}">
      <img src="${modelPhoto(m.type)}" alt="" width="96" height="60" loading="lazy">
      <span><strong>${m.type}</strong><small>${plural(m.capacity, 'pasajero', 'pasajeros', 'passenger', 'passengers')}</small>
      <em>${m.from_daily_cents ? `${t('Desde', 'From')} ${shortMXN(m.from_daily_cents)}${t('/día', '/day')}` : t('Precio a cotizar', 'Price on request')}</em></span></button>`).join('');
    box.querySelectorAll('.model-option').forEach(b => b.addEventListener('click', () => chooseModel(b.dataset.model)));
  }

  function chooseModel(type, fromUser = true) {
    if (type === state.model) return;
    state.model = type;
    // Cambiar de modelo conserva las fechas solo si ese modelo tiene una unidad libre en todo el rango.
    filterUnits();
    if (state.start && state.end && !rangeHasFreeUnit(iso(state.start), iso(state.end))) {
      state.end = null;
      $('#form-message').textContent = t('Ese modelo no está libre en todas esas fechas: elige el regreso de nuevo.', 'That model is not free for all those dates: pick your return again.');
    }
    const title = $('#booking-title');
    if (title) title.textContent = t(`Solicita tu ${modelName()}`, `Request your ${modelName()}`);
    const coupon = $('#coupon-box');
    if (coupon) coupon.hidden = !currentModel()?.from_daily_cents;
    if (fromUser) try { history.replaceState(null, '', `${location.pathname}?modelo=${encodeURIComponent(type)}${location.hash}`); } catch { /* sin historial */ }
    renderModels();
    render();
  }

  function render() {
    const y = state.month.getFullYear(), m = state.month.getMonth();
    const title = state.month.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    $('#calendar-title').textContent = title.charAt(0).toUpperCase() + title.slice(1);
    const grid = $('#calendar-days');
    grid.innerHTML = '';
    // Los días aparecen con una entrada suave solo al cambiar de mes, no en cada clic.
    const monthKey = `${y}-${m}`;
    grid.classList.toggle('enter', grid.dataset.month !== monthKey);
    grid.dataset.month = monthKey;
    const first = (new Date(y, m, 1).getDay() + 6) % 7, count = new Date(y, m + 1, 0).getDate();
    for (let i = 0; i < first; i++) grid.append(Object.assign(document.createElement('span'), { className: 'day blank' }));
    for (let n = 1; n <= count; n++) {
      const date = new Date(y, m, n), d = iso(date);
      const full = freeUnitsOn(d) === 0;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'day'; b.textContent = n;
      b.disabled = date < today || full;
      b.title = date < today ? t('Fecha pasada', 'Past date') : full ? t('Sin unidades disponibles', 'No vans available') : t('Disponible', 'Available');
      if ((state.start && d === iso(state.start)) || (state.end && d === iso(state.end))) b.classList.add('selected');
      if (state.start && state.end && date > state.start && date < state.end) b.classList.add('in-range');
      if (full) b.classList.add('full');
      if (d === iso(today)) b.classList.add('today');
      b.dataset.d = d;
      b.style.setProperty('--i', n);
      b.addEventListener('click', () => select(date));
      b.addEventListener('mouseenter', () => preview(date));
      grid.append(b);
    }
    renderHint();
    $('#previous-month').disabled = state.month <= new Date(today.getFullYear(), today.getMonth(), 1);
    $('#start-display').textContent = humanDate(state.start);
    $('#end-display').textContent = humanDate(state.end);
    renderEstimate();
    updateSubmit();
  }

  // Frase corta arriba del calendario que acompaña cada paso sin sonar a instrucciones.
  function renderHint() {
    const hint = $('#calendar-hint'), days = rentalDays();
    const short = d => d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
    hint.dataset.step = !state.start ? 'start' : !state.end ? 'end' : 'done';
    hint.querySelector('span').textContent = !state.start ? t('¿Qué día sale tu grupo?', 'When does your group set off?')
      : !state.end ? t(`Salida el ${short(state.start)} · ¿y el regreso?`, `Leaving ${short(state.start)} · and coming back?`)
        : t(`${short(state.start)} – ${short(state.end)} · ${plural(days, 'día', 'días', 'day', 'days')} de viaje`, `${short(state.start)} – ${short(state.end)} · ${days}-day trip`);
  }

  // Al pasar el cursor después de elegir la salida, se ilumina el rango que quedaría.
  function preview(date) {
    const on = state.start && !state.end && date > state.start;
    const s = state.start && iso(state.start), e = iso(date);
    document.querySelectorAll('#calendar-days .day[data-d]').forEach(el => el.classList.toggle('preview', !!on && el.dataset.d > s && el.dataset.d < e));
  }

  const rentalDays = () => (state.start && state.end ? Math.max(1, Math.round((state.end - state.start) / 86400e3)) : 0);
  function localQuote(days) {
    const p = state.pricing;
    if (!p || !p.daily_cents) return null;
    return Math.floor(days / 7) * p.weekly_cents + Math.min((days % 7) * p.daily_cents, p.weekly_cents);
  }

  // Estimado inmediato con la tarifa "desde" del modelo; el exacto (temporadas) llega del servidor.
  function localModelQuote(days, m) {
    if (!m.from_daily_cents) return null;
    const weekly = m.from_weekly_cents ?? m.from_daily_cents * 7;
    return Math.floor(days / 7) * weekly + Math.min((days % 7) * m.from_daily_cents, weekly);
  }

  let ticket = 0;
  function renderEstimate() {
    const box = $('#price-estimate');
    const days = rentalDays();
    const m = currentModel();
    // Modelo sin precio publicado: se aparta igual y el precio llega por WhatsApp.
    if (days && m && !m.from_daily_cents) {
      box.hidden = false;
      box.innerHTML = `<strong>${plural(days, 'día', 'días', 'day', 'days')} · ${t('precio a cotizar', 'price on request')}</strong>
        <small>${t(`Aparta tus fechas y te enviamos el precio del ${m.type} por WhatsApp, sin compromiso.`, `Hold your dates and we will send you the ${m.type} price on WhatsApp, no strings attached.`)}</small>`;
      return;
    }
    const local = days ? (m ? localModelQuote(days, m) : localQuote(days)) : null;
    if (!days || local === null) { box.hidden = true; return; }
    const paint = (total, seasons = [], rate = state.pricing?.usd_rate, discount = 0) => {
      const usd = fmtUSD(total, rate);
      const deposit = state.pricing?.deposit_cents;
      box.hidden = false;
      box.innerHTML = `<strong>${plural(days, 'día', 'días', 'day', 'days')} · ${t('estimado', 'estimate')} ${fmtMXN(total)}</strong>
        ${discount ? `<span class="discount">${t(`Cupón ${state.coupon}: −${fmtMXN(discount)}`, `Coupon ${state.coupon}: −${fmtMXN(discount)}`)}</span>` : ''}
        ${usd ? `<span class="usd">≈ ${usd} ${t('(referencia en dólares)', '(US dollar reference)')}</span>` : ''}
        <small>${seasons.length ? t(`Incluye tarifa de temporada (${seasons.join(', ')}). `, `Includes seasonal rate (${seasons.join(', ')}). `) : ''}${deposit ? t(`Más depósito reembolsable de ${fmtMXN(deposit)}. `, `Plus a refundable deposit of ${fmtMXN(deposit)}. `) : ''}${t('El cobro es en pesos; el precio final se confirma por WhatsApp.', 'Charged in Mexican pesos; final price confirmed on WhatsApp.')}</small>`;
    };
    if (!state.coupon) paint(local);
    // Precio exacto del servidor (considera temporadas: Navidad, Semana Santa, verano… y el cupón).
    const mine = ++ticket;
    const coupon = state.coupon ? `&coupon=${encodeURIComponent(state.coupon)}` : '';
    const model = state.model ? `&model=${encodeURIComponent(state.model)}` : '';
    fetch(`${API_BASE}/public/quote?start_date=${iso(state.start)}&end_date=${iso(state.end)}${coupon}${model}`)
      .then(r => (r.ok ? r.json() : null))
      .then(q => {
        if (!q || mine !== ticket || !q.days || q.quote_only) return;
        // Un cupón inválido no se envía con la solicitud: el cliente puede apartar igual sin descuento.
        if (q.coupon && !q.coupon.ok) { state.coupon = ''; couponMessage(lang === 'es' ? q.coupon.message : 'That coupon is not valid for these dates.', true); }
        if (q.coupon?.ok) couponMessage(t(`Cupón ${q.coupon.code} aplicado.`, `Coupon ${q.coupon.code} applied.`));
        paint(q.total_cents, q.seasons, q.usd_rate, q.discount_cents);
      })
      .catch(() => { if (state.coupon) paint(local); });
  }

  function couponMessage(text, bad = false) {
    const el = $('#coupon-message');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('bad', bad);
  }

  function applyCoupon() {
    const input = $('#coupon');
    state.coupon = input.value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    input.value = state.coupon;
    if (!state.coupon) { couponMessage(''); renderEstimate(); return; }
    if (!state.start || !state.end) { couponMessage(t('Elige tus fechas y el descuento aparecerá en el estimado.', 'Pick your dates and the discount will show in the estimate.')); return; }
    couponMessage(t('Revisando cupón…', 'Checking coupon…'));
    renderEstimate();
  }

  function select(date) {
    const msg = $('#form-message');
    if (!state.start || state.end || date <= state.start) { state.start = date; state.end = null; msg.textContent = ''; }
    else {
      if (!rangeHasFreeUnit(iso(state.start), iso(date))) {
        msg.textContent = t('No hay una unidad libre en todo ese rango. Prueba otras fechas o escríbenos por WhatsApp.', 'No single van is free for that whole range. Try other dates or message us on WhatsApp.');
        return;
      }
      msg.textContent = '';
      state.end = date;
    }
    render();
  }

  function updateSubmit() {
    const hasDates = !!(state.start && state.end);
    const hasInfo = $('#name').value.trim().length >= 3 && $('#phone').value.replace(/\D/g, '').length >= 10;
    $('#submit-request').disabled = !(hasDates && hasInfo);
    $('#submit-hint').textContent = hasDates && hasInfo
      ? t('Tu apartado queda registrado y se confirma por WhatsApp.', 'Your hold is registered and confirmed on WhatsApp.')
      : !hasDates && !hasInfo ? t('Elige tus fechas y escribe tu nombre y teléfono.', 'Pick your dates and enter your name and phone.')
        : !hasDates ? t('Elige tu fecha de entrega y de devolución en el calendario.', 'Pick your pick-up and return dates on the calendar.')
          : t('Escribe tu nombre y teléfono para continuar.', 'Enter your name and phone to continue.');
  }

  $('#previous-month').onclick = () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1); loadAvailability(); };
  $('#next-month').onclick = () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1); loadAvailability(); };
  $('#calendar-days').addEventListener('mouseleave', () => document.querySelectorAll('#calendar-days .preview').forEach(el => el.classList.remove('preview')));
  $('#clear-dates').onclick = () => { state.start = null; state.end = null; $('#form-message').textContent = ''; render(); };
  $('#apply-coupon')?.addEventListener('click', applyCoupon);
  $('#coupon')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } });
  $('#name').addEventListener('input', updateSubmit);
  $('#phone').addEventListener('input', updateSubmit);

  $('#booking-form').addEventListener('submit', async event => {
    event.preventDefault();
    const name = $('#name').value.trim(), phone = $('#phone').value.trim();
    const msg = $('#form-message'), btn = $('#submit-request');
    if (!state.start || !state.end) { msg.textContent = t('Selecciona la fecha de entrega y la de devolución.', 'Select your pick-up and return dates.'); return; }
    if (phone.replace(/\D/g, '').length < 10) { msg.textContent = t('Escribe un teléfono válido (al menos 10 dígitos).', 'Enter a valid phone number (at least 10 digits).'); return; }

    // La pestaña se abre en el mismo clic: los navegadores bloquean window.open después de esperar al servidor.
    const tab = window.open('', '_blank');
    btn.disabled = true;
    msg.textContent = t('Registrando tu apartado…', 'Registering your hold…');
    let res = null, data = null;
    try {
      res = await fetch(`${API_BASE}/public/reservations`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ start_date: iso(state.start), end_date: iso(state.end), client_name: name, client_phone: phone, website: $('#website')?.value || '',
          coupon: state.coupon || undefined, model: state.model || undefined }),
      });
      data = await res.json().catch(() => null);
    } catch { res = null; }
    btn.disabled = false;

    const days = rentalDays();
    const range = `${humanDate(state.start)} – ${humanDate(state.end)} (${plural(days, 'día', 'días', 'day', 'days')})`;
    // El mensaje de WhatsApp va en el idioma del cliente; el personal ve el folio en el panel.
    const base = t(`Hola, soy ${name}. Quiero rentar un ${modelName()}: ${range}.`, `Hi, I'm ${name}. I'd like to rent a ${modelName()}: ${range}.`);
    let text;
    if (res && res.ok && data?.reservation) {
      const r = data.reservation;
      const est = r.quote_only ? t(' ¿Me pasan el precio?', ' Could you send me the price?')
        : r.total_cents ? t(` y el estimado es ${fmtMXN(r.total_cents)}`, ` and the estimate is ${fmtMXN(r.total_cents)}`) : '';
      text = `${base} ${t(`Mi folio es ${r.folio}${est}. ¿Me confirman?`, `My booking number is ${r.folio}${est}. Can you confirm?`)}`;
      msg.textContent = t(`¡Listo! Tu folio es ${r.folio} y te apartamos la unidad unas horas. Escríbenos por WhatsApp para confirmarla.`,
        `Done! Your booking number is ${r.folio} and we are holding the vehicle for a few hours. Message us on WhatsApp to confirm.`);
    } else if (res && res.status === 409) {
      tab?.close();
      msg.textContent = t('Esas fechas se acaban de ocupar. Elige otras.', 'Those dates were just booked. Please choose others.');
      await loadAvailability();
      return;
    } else if (res && res.status >= 400 && res.status < 500) {
      tab?.close();
      msg.textContent = lang === 'es' && data?.error?.message ? data.error.message : t('Revisa tus datos e intenta de nuevo.', 'Please check your details and try again.');
      return;
    } else {
      // El sistema no respondió: la solicitud sigue por WhatsApp para no perder al cliente.
      text = `${base} ${t(`Mi teléfono es ${phone}. ¿Tienen disponibilidad?`, `My phone is ${phone}. Is it available?`)}`;
      msg.textContent = t('Te llevamos a WhatsApp para terminar tu solicitud.', 'Taking you to WhatsApp to finish your request.');
    }
    const url = waLink(text);
    if (tab) tab.location = url; else window.location.href = url;
    state.start = null; state.end = null; state.coupon = ''; couponMessage('');
    $('#booking-form').reset();
    await loadAvailability();
  });

  render();
  // Modelos en línea: el de la URL (?modelo=…), la Nissan Urvan o el primero.
  window.TURI.models().then(res => {
    if (!res?.models?.length) return;
    state.models = res.models;
    const wanted = new URLSearchParams(location.search).get('modelo');
    const pick = res.models.find(m => m.type === wanted) ?? res.models.find(m => m.type === 'Nissan Urvan') ?? res.models[0];
    state.model = null;
    chooseModel(pick.type, false);
  });
  loadAvailability();
  window.TURI.pricing().then(p => { state.pricing = p; renderEstimate(); });
})();
