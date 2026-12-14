// Selector de fecha y listas desplegables con el diseño del panel.
// Reemplaza el calendario y las listas básicas del teléfono/navegador sin cambiar los formularios:
// el <input type="date|datetime-local"> o <select> original se queda (oculto) con su nombre y valor,
// así que FormData, form.x.value y los eventos input/change siguen funcionando igual.

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const todayIso = () => isoDay(new Date());
const WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const fmtDay = s => { const d = parseDay(s); return `${WD[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`; };
const fmtTime = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
const TIMES = Array.from({ length: 33 }, (_, i) => `${pad(6 + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`); // 06:00 → 22:00

const SVG = {
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17 19 7"/></svg>',
};

// ───────────────────────── ventana flotante (una a la vez) ─────────────────────────
let current = null;
function closePop(restoreFocus = false) {
  if (!current) return;
  const { pop, anchor, backdrop } = current;
  current = null;
  pop.remove(); backdrop?.remove();
  document.documentElement.classList.remove('pk-lock');
  anchor.setAttribute('aria-expanded', 'false');
  anchor.classList.remove('open');
  if (restoreFocus) anchor.focus();
}

function showPop(anchor, pop) {
  closePop();
  const sheet = innerWidth < 640; // en celular: hoja desde abajo
  pop.classList.add('pk-pop');
  pop.classList.toggle('pk-sheet', sheet);
  let backdrop = null;
  if (sheet) {
    backdrop = document.createElement('div');
    backdrop.className = 'pk-backdrop';
    backdrop.addEventListener('click', () => closePop(true));
    document.body.append(backdrop);
    document.documentElement.classList.add('pk-lock'); // en celular la página de atrás no se desliza
  }
  document.body.append(pop);
  anchor.setAttribute('aria-expanded', 'true');
  anchor.classList.add('open');
  current = { pop, anchor, backdrop, sheet, width: innerWidth };
  place();
}

/** Coloca la ventana junto a su campo (en computadora). Se llama al abrir y al desplazar la página. */
function place() {
  if (!current || current.sheet) return;
  const { pop, anchor } = current;
  const r = anchor.getBoundingClientRect();
  // El campo salió de la vista o desapareció: ahí sí se cierra.
  if (!anchor.isConnected || r.bottom < 0 || r.top > innerHeight) { closePop(); return; }
  const isMenu = pop.classList.contains('pk-menu');
  pop.style.minWidth = isMenu ? `${r.width}px` : '';
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
  const below = r.bottom + 6, above = r.top - h - 6;
  pop.style.left = `${left}px`;
  pop.style.top = `${below + h > innerHeight - 8 && above > 8 ? above : Math.max(8, Math.min(below, innerHeight - h - 8))}px`;
}

/** Hay un calendario o lista abiertos (la actualización automática espera a que se cierren). */
export const pickerOpen = () => Boolean(current);

// Tocar fuera cierra el calendario o la lista. Si ese toque cae en el fondo de una ventana del panel,
// solo se cierra el calendario: la ventana sigue abierta (se descarta ese clic).
let swallowClick = null;
document.addEventListener('pointerdown', e => {
  if (current && !current.pop.contains(e.target) && !current.anchor.contains(e.target) && !current.backdrop) {
    closePop();
    if (e.target.classList?.contains('modal')) swallowClick = e.target;
  }
}, true);
document.addEventListener('click', e => {
  if (swallowClick && e.target === swallowClick) { e.stopPropagation(); e.preventDefault(); }
  swallowClick = null;
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && current) { e.stopPropagation(); closePop(true); } }, true);
// En celular la barra del navegador aparece/desaparece al deslizar y cambia el alto: eso no cierra nada.
// Solo se cierra si cambia el ancho (girar el teléfono, cambiar el tamaño de la ventana).
window.addEventListener('resize', () => { if (!current) return; if (innerWidth !== current.width) closePop(); else place(); });
// Desplazar la página mueve la ventana junto con su campo en lugar de cerrarla.
document.addEventListener('scroll', e => { if (current && !current.pop.contains(e.target)) place(); }, true);

/** El código del panel a veces cambia .value directo: así el botón visible se entera. */
function watchValue(el, onChange) {
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  Object.defineProperty(el, 'value', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) { desc.set.call(this, v); onChange(); },
  });
}

function commit(el, value) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeField(el, kind) {
  el.dataset.pk = '1';
  el.classList.add('pk-native');
  el.tabIndex = -1;
  el.setAttribute('aria-hidden', 'true');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `pk-field pk-${kind}`;
  btn.setAttribute('aria-haspopup', kind === 'select' ? 'listbox' : 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  el.after(btn);
  if (el.parentElement && getComputedStyle(el.parentElement).position === 'static') el.parentElement.style.position = 'relative';
  // Tocar el texto de la etiqueta enfoca el control oculto: se pasa el foco al botón visible.
  el.addEventListener('focus', () => btn.focus());
  el.addEventListener('invalid', () => btn.classList.add('invalid'));
  el.addEventListener('change', () => btn.classList.remove('invalid'));
  return btn;
}

// ───────────────────────── fechas (y fecha con hora) ─────────────────────────
function enhanceDate(input) {
  const withTime = input.type === 'datetime-local';
  const btn = makeField(input, 'date');
  const render = () => {
    const v = input.value;
    btn.disabled = input.disabled;
    btn.classList.toggle('empty', !v);
    btn.innerHTML = `<span class="pk-ic">${SVG.cal}</span><span class="pk-text">${
      v ? (withTime ? `${fmtDay(v)} · ${fmtTime(v.slice(11, 16))}` : fmtDay(v)) : (input.placeholder || 'Elegir fecha')}</span>`;
  };
  watchValue(input, render);
  render();
  const open = () => (current?.anchor === btn ? closePop() : openCalendar(input, btn, withTime));
  btn.addEventListener('click', open);
  btn.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } });
}

function openCalendar(input, btn, withTime) {
  const value = input.value;
  const min = input.min ? input.min.slice(0, 10) : '', max = input.max ? input.max.slice(0, 10) : '';
  let day = value ? value.slice(0, 10) : '';
  let time = withTime ? (value.slice(11, 16) || '09:00') : '';
  const base = parseDay(day || (min && min > todayIso() ? min : todayIso()));
  let view = new Date(base.getFullYear(), base.getMonth(), 1);
  const pop = document.createElement('div');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Elegir fecha');
  pop.className = `pk-cal${withTime ? ' with-time' : ''}`;

  const set = (close) => {
    if (!day) return;
    commit(input, withTime ? `${day}T${time}` : day);
    if (close) closePop(true); else draw();
  };

  function draw() {
    const y = view.getFullYear(), m = view.getMonth();
    const first = (new Date(y, m, 1).getDay() + 6) % 7, count = new Date(y, m + 1, 0).getDate();
    const today = todayIso();
    let cells = '';
    for (let i = 0; i < first; i++) cells += '<span></span>';
    for (let n = 1; n <= count; n++) {
      const d = `${y}-${pad(m + 1)}-${pad(n)}`;
      const off = (min && d < min) || (max && d > max);
      const dow = (first + n - 1) % 7;
      cells += `<button type="button" class="pk-day${d === today ? ' today' : ''}${d === day ? ' sel' : ''}${dow > 4 ? ' wkd' : ''}" data-d="${d}" ${off ? 'disabled' : ''}
        aria-label="${fmtDay(d)}" aria-pressed="${d === day}">${n}</button>`;
    }
    pop.innerHTML = `
      <div class="pk-head">
        <button type="button" class="pk-nav" data-step="-1" aria-label="Mes anterior">${SVG.left}</button>
        <strong>${MONTHS[m][0].toUpperCase()}${MONTHS[m].slice(1)} <span>${y}</span></strong>
        <button type="button" class="pk-nav" data-step="1" aria-label="Mes siguiente">${SVG.right}</button>
      </div>
      <div class="pk-dow">${DOW.map((d, i) => `<span class="${i > 4 ? 'wkd' : ''}">${d}</span>`).join('')}</div>
      <div class="pk-grid">${cells}</div>
      ${withTime ? `<div class="pk-time-head"><span>Hora</span><strong>${fmtTime(time)}</strong></div>
        <div class="pk-times">${TIMES.map(t => `<button type="button" class="pk-t${t === time ? ' sel' : ''}" data-t="${t}">${fmtTime(t).replace(' ', ' ')}</button>`).join('')}</div>` : ''}
      <div class="pk-foot">
        <button type="button" class="pk-link" data-today>Hoy</button>
        ${!input.required && input.value ? '<button type="button" class="pk-link muted" data-clear>Quitar fecha</button>' : ''}
        ${withTime ? `<button type="button" class="pk-done" data-done ${day ? '' : 'disabled'}>Listo</button>` : ''}
      </div>`;
    pop.querySelectorAll('.pk-nav').forEach(b => b.addEventListener('click', () => { view = new Date(y, m + Number(b.dataset.step), 1); draw(); }));
    pop.querySelectorAll('.pk-day').forEach(b => b.addEventListener('click', () => { day = b.dataset.d; set(!withTime); }));
    pop.querySelectorAll('.pk-t').forEach(b => b.addEventListener('click', () => { time = b.dataset.t; if (day) set(false); else draw(); }));
    pop.querySelector('[data-today]').addEventListener('click', () => {
      const t = todayIso();
      if ((min && t < min) || (max && t > max)) { view = new Date(parseDay(t).getFullYear(), parseDay(t).getMonth(), 1); draw(); return; }
      day = t; view = new Date(parseDay(t).getFullYear(), parseDay(t).getMonth(), 1); set(!withTime);
    });
    pop.querySelector('[data-clear]')?.addEventListener('click', () => { commit(input, ''); closePop(true); });
    pop.querySelector('[data-done]')?.addEventListener('click', () => closePop(true));
    showTime();
  }
  // La hora elegida queda a la vista dentro de su lista (sin mover la página).
  function showTime() {
    const list = pop.querySelector('.pk-times'), t = pop.querySelector('.pk-t.sel');
    if (list && t) list.scrollTop = t.offsetTop - list.offsetTop - list.clientHeight / 2 + t.offsetHeight / 2;
  }

  draw();
  showPop(btn, pop);
  showTime();
  (pop.querySelector('.pk-day.sel') || pop.querySelector('.pk-day.today') || pop.querySelector('.pk-day:not(:disabled)'))?.focus({ preventScroll: true });
  // Flechas para moverse entre días con el teclado.
  pop.addEventListener('keydown', e => {
    const b = e.target.closest('.pk-day');
    if (!b) return;
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!move) return;
    e.preventDefault();
    const d = parseDay(b.dataset.d); d.setDate(d.getDate() + move);
    const target = isoDay(d);
    if (d.getMonth() !== view.getMonth()) { view = new Date(d.getFullYear(), d.getMonth(), 1); draw(); }
    pop.querySelector(`.pk-day[data-d="${target}"]`)?.focus();
  });
}

// ───────────────────────── listas desplegables ─────────────────────────
function enhanceSelect(sel) {
  const btn = makeField(sel, 'select');
  const render = () => {
    const opt = sel.selectedOptions[0];
    btn.disabled = sel.disabled;
    btn.innerHTML = `<span class="pk-text">${opt ? escapeHtml(opt.textContent) : 'Elegir…'}</span><span class="pk-chev">${SVG.down}</span>`;
  };
  watchValue(sel, render);
  sel.addEventListener('change', render);
  new MutationObserver(render).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected'] });
  render();
  const open = () => (current?.anchor === btn ? closePop() : openMenu(sel, btn));
  btn.addEventListener('click', open);
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
  });
}

const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function openMenu(sel, btn) {
  const pop = document.createElement('div');
  pop.className = 'pk-menu';
  pop.setAttribute('role', 'listbox');
  const label = sel.closest('label')?.childNodes[0]?.textContent?.trim();
  pop.innerHTML = `${label ? `<div class="pk-menu-title">${escapeHtml(label)}</div>` : ''}${[...sel.options].map((o, i) => `
    <button type="button" role="option" class="pk-opt${o.selected ? ' sel' : ''}" data-i="${i}" aria-selected="${o.selected}" ${o.disabled ? 'disabled' : ''}>
      <span>${escapeHtml(o.textContent)}</span><i>${SVG.check}</i></button>`).join('')}`;
  pop.querySelectorAll('.pk-opt').forEach(b => b.addEventListener('click', () => {
    const o = sel.options[Number(b.dataset.i)];
    closePop(true);
    if (o.value !== sel.value || !o.selected) commit(sel, o.value);
  }));
  pop.addEventListener('keydown', e => {
    const items = [...pop.querySelectorAll('.pk-opt:not(:disabled)')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(0, i - 1)]?.focus(); }
    if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    if (e.key === 'End') { e.preventDefault(); items.at(-1)?.focus(); }
  });
  showPop(btn, pop);
  const selBtn = pop.querySelector('.pk-opt.sel') || pop.querySelector('.pk-opt:not(:disabled)');
  selBtn?.focus({ preventScroll: true });
  if (selBtn) pop.scrollTop = Math.max(0, selBtn.offsetTop - pop.clientHeight / 2 + selBtn.offsetHeight / 2);
}

// ───────────────────────── activación automática ─────────────────────────
const SELECTOR = 'input[type=date]:not([data-pk]), input[type=datetime-local]:not([data-pk]), select:not([data-pk]):not([multiple])';
export function enhancePickers(root = document) {
  root.querySelectorAll(SELECTOR).forEach(el => {
    if (el.tagName === 'SELECT') enhanceSelect(el); else enhanceDate(el);
  });
}

let queued = false;
new MutationObserver(() => {
  if (current && !current.anchor.isConnected) closePop();
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; enhancePickers(); });
}).observe(document.documentElement, { childList: true, subtree: true });

// Lo que ya estaba en la página al cargar este archivo.
enhancePickers();
