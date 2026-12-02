// Edición avanzada: fuente de OBS del cronómetro con splits (overlay.html?part=timer).
// La carga overlay.js, que aplica el tema del perfil (letra, colores, fondo) y llama a TimerView.render en cada lectura.
// Los tiempos se piden a api/timer cada POLL_MS; entre lecturas, el reloj corre aquí para verse fluido.
(() => {
  const POLL_MS = 250;
  const DRAW_MS = 50;
  // Segmentos ya hechos que se ven por encima del actual cuando no caben todos.
  const PAST_ROWS = 2;
  // ?rows=N en la dirección: filas de esta fuente (p. ej. una vertical más baja); sin él, las del perfil.
  const URL_ROWS = Math.max(0, Math.min(40, parseInt(new URLSearchParams(location.search).get('rows'), 10) || 0));
  // ?pb=0: sin la columna de tiempos antiguos (para Live Studio, que no admite CSS propio).
  const NO_PB = new URLSearchParams(location.search).get('pb') === '0';
  // ?font=Nombre: letra propia del cronómetro (sin tocar la del perfil, que usan el tracker y los logros).
  const FONT = (new URLSearchParams(location.search).get('font') || '').replace(/["\;{}]/g, '').slice(0, 60);
  let data = null, got = 0, host = null, rowsKey = '', lastDraw = 0;
  let clockEl = null, segEl = null, rowEls = [], footEl = null;

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // 1:02:03 o 2:03 (sin horas si no hay).
  function clockParts(sec) {
    const s = Math.max(0, sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
    const main = h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
    return [main, '.' + Math.floor((s * 10) % 10)];
  }
  const fmtTime = sec => (sec === null || sec === undefined ? '-' : clockParts(sec)[0]);
  // Diferencia con el PB: +12.3 por debajo del minuto; si no, +1:23 o +1:02:03.
  function fmtDelta(d) {
    if (d === null || d === undefined) return '';
    const sign = d < 0 ? '−' : '+', a = Math.abs(d);
    if (a < 60) return sign + a.toFixed(1);
    return sign + clockParts(a)[0];
  }
  const deltaClass = (d, gold) => (gold ? 'gold' : d === null ? '' : d < 0 ? 'ahead' : d > 0 ? 'behind' : '');

  // Etiqueta del tiempo del segmento, en el idioma de la vista (overlay.js lo pone en <html lang>).
  const segLabel = () => (document.documentElement.lang === 'es' ? 'Segmento' : document.documentElement.lang === 'pt' ? 'Segmento' : 'Segment');

  // Marca de vista desplazada (¿se ha movido la lista con la rueda o los atajos?).
  const scrollLabel = up => {
    const l = document.documentElement.lang;
    if (l === 'es') return up ? '▲ Viendo splits anteriores' : '▼ Viendo splits siguientes';
    if (l === 'pt') return up ? '▲ Vendo splits anteriores' : '▼ Vendo splits seguintes';
    return up ? '▲ Viewing earlier splits' : '▼ Viewing later splits';
  };

  const now = () => (data ? data.time + (data.running ? (performance.now() - got) / 1000 : 0) : 0);

  // Qué segmentos se ven: los últimos hechos, el actual y los siguientes, con el último siempre al final.
  function visible(rows, index, max) {
    const n = rows.length;
    if (n <= max) return rows.map((_, i) => i);
    const room = max - 1;
    const start = Math.max(0, Math.min((index < 0 ? 0 : index) - PAST_ROWS, n - 1 - room));
    const list = [];
    for (let i = start; i < start + room; i++) list.push(i);
    if (list[list.length - 1] !== n - 1) list.push(n - 1);
    else list.unshift(start - 1);
    return list.filter(i => i >= 0);
  }

  // Ajuste al tamaño de la fuente (OBS, TikTok LIVE Studio): se aprovecha todo el alto con tantos splits como quepan
  // y, si un nombre no cabe en ancho, se reduce la letra (hasta MIN_FIT) para verlo entero.
  const MIN_FIT = 0.25;
  let fit = 1;

  function layout() {
    const d = data, n = d.rows.length;
    fit = 1;
    // Sin límite fijo: arranca con las filas del perfil y se ajusta a lo que quepa.
    let limit = Math.max(3, URL_ROWS || d.visible || 10), box = null;
    for (let iter = 0; iter < 8; iter++) {
      box = render(Math.min(limit, n));
      const bar = box.closest('#bar');
      const cs = bar ? getComputedStyle(bar) : null;
      const availH = window.innerHeight - (cs ? parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) : 0) - 1;
      // El tamaño se pone en línea con !important para que gane al CSS propio de la fuente (p. ej. la vertical).
      box.style.setProperty('--tv-fit', 1);
      const base = parseFloat(getComputedStyle(box).fontSize);
      const apply = () => { box.style.setProperty('--tv-fit', fit); if (fit < 1) box.style.setProperty('font-size', base * fit + 'px', 'important'); };
      apply();
      // Ancho: nombres cortados → letra menor.
      const names = [...box.querySelectorAll('.tv-name')];
      for (const nm of names) nm.style.textOverflow = 'clip';
      for (let k = 0; k < 6; k++) {
        let cut = 0;
        // Ancho real del texto (con decimales): scrollWidth redondea y un desborde de media décima aún pinta «…».
        for (const nm of names) {
          const r = document.createRange();
          r.selectNodeContents(nm);
          cut = Math.max(cut, nm.scrollWidth - nm.clientWidth, r.getBoundingClientRect().width - nm.getBoundingClientRect().width + 0.5);
        }
        if (cut <= 0 || fit <= MIN_FIT) break;
        fit = Math.max(MIN_FIT, fit * box.clientWidth / (box.clientWidth + cut) * 0.99);
        apply();
      }
      for (const nm of names) nm.style.textOverflow = '';
      // Alto: cuántas filas caben con este tamaño.
      const list = box.querySelector('.tv-rows'), shown = box.querySelectorAll('.tv-row').length;
      if (!list || !shown) break;
      const rowH = list.offsetHeight / shown, fixed = box.offsetHeight - list.offsetHeight;
      let fitN = Math.max(1, Math.floor((availH - fixed) / rowH));
      if (fitN >= n) fitN = n;
      if (fitN === Math.min(limit, n) && box.offsetHeight <= availH) break;
      if (fitN === limit && box.offsetHeight > availH) fitN = limit - 1;
      limit = Math.max(1, fitN);
    }
    // Sin filas que quitar y aún sin caber: la letra baja lo que haga falta.
    if (box && box.offsetHeight > window.innerHeight && fit > MIN_FIT) {
      const base = parseFloat(getComputedStyle(box).fontSize) / fit;
      fit = Math.max(MIN_FIT, fit * window.innerHeight / box.offsetHeight * 0.98);
      box.style.setProperty('--tv-fit', fit); box.style.setProperty('font-size', base * fit + 'px', 'important');
    }
  }

  // Dibuja la vista con como mucho «limit» segmentos y la devuelve.
  function render(limit) {
    const d = data;
    const box = el('div', 'tv');
    if (FONT) box.style.fontFamily = `"${FONT}", system-ui, sans-serif`;
    // Tamaños del panel del cronómetro, en % sobre la letra del tema.
    box.style.setProperty('--tv-text', (d.textSize || 100) / 100);
    box.style.setProperty('--tv-clock', (d.clockSize || 100) / 100);
    if (d.title) box.append(el('div', 'tv-title', d.title));
    // Con tiempos antiguos (PB), van en su columna, a la izquierda y separados del tiempo de este intento.
    const hasPb = !NO_PB && d.rows.some(r => r.pb !== null);
    const scroll = d.scroll || 0;
    if (scroll) box.append(el('div', 'tv-scroll', scrollLabel(scroll < 0)));
    const list = el('ol', 'tv-rows' + (hasPb ? ' with-pb' : ''));
    rowEls = [];
    for (const i of visible(d.rows, d.index + (d.scroll || 0), limit)) {
      const r = d.rows[i];
      const li = el('li', 'tv-row');
      if (i < d.index) li.classList.add(r.skipped ? 'skipped' : 'done');
      if (i === d.index && d.phase !== 'NotRunning' && d.phase !== 'Ended') li.classList.add('current');
      const delta = el('span', 'tv-delta ' + deltaClass(r.delta, r.gold), fmtDelta(r.delta));
      // Tiempo de este intento: vacío si aún no se ha llegado, «-» si se saltó.
      const time = el('span', 'tv-time', r.time !== null || r.skipped ? fmtTime(r.time) : '');
      li.append(el('span', 'tv-name', r.name || '…'), delta);
      if (hasPb) li.append(el('span', 'tv-old', r.pb !== null ? fmtTime(r.pb) : ''));
      li.append(time);
      li.dataset.i = i;
      list.append(li);
      rowEls.push({ i, li, delta });
    }
    // Separador antes del último segmento si no va justo después de los demás.
    const items = [...list.children];
    for (let k = 1; k < items.length; k++) if (+items[k].dataset.i !== +items[k - 1].dataset.i + 1) items[k].classList.add('gap');
    if (d.rows.length) box.append(list);
    clockEl = el('div', 'tv-clock');
    box.append(clockEl);
    segEl = d.showSegment !== false && d.rows.length ? el('div', 'tv-seg') : null;
    if (segEl) box.append(segEl);
    footEl = el('div', 'tv-foot');
    if (d.showPb && d.pb !== null) footEl.append(el('span', '', 'PB ' + fmtTime(d.pb)));
    if (d.showSob && d.sumOfBest !== null) footEl.append(el('span', '', 'SoB ' + fmtTime(d.sumOfBest)));
    if (footEl.childNodes.length) box.append(footEl);
    host.replaceChildren(box);
    tick();
    return box;
  }
  const build = layout;
  // La letra elegida (p. ej. Consolas) puede cargar después del primer dibujo: se reajusta cuando esté lista.
  const refit = () => { if (data && host) build(); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
  window.addEventListener('load', () => setTimeout(refit, 500));

  // Al cambiar el tamaño de la fuente (OBS, TikTok LIVE Studio) se vuelve a calcular desde cero.
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (data && host) build(); }, 150);
  });

  // El reloj y la diferencia del segmento actual cambian a cada momento; el resto, solo con datos nuevos.
  function tick() {
    if (!data || !clockEl) return;
    const t = now(), d = data, cur = d.rows[d.index];
    const [main, tenth] = clockParts(t);
    clockEl.replaceChildren(main, el('small', '', tenth));
    let state = '';
    const live = cur && cur.pb !== null && d.phase !== 'NotRunning' && d.phase !== 'Ended' ? t - cur.pb : null;
    if (live !== null && live > 0) state = 'behind';
    else {
      // La última diferencia conocida dice si se va por delante o por detrás del PB.
      for (let i = Math.min(d.index, d.rows.length) - 1; i >= 0; i--) if (d.rows[i] && d.rows[i].delta !== null) { state = d.rows[i].delta < 0 ? 'ahead' : 'behind'; break; }
    }
    clockEl.className = 'tv-clock ' + state + (d.phase === 'Paused' ? ' paused' : '') + (d.phase === 'Ended' ? ' ended' : '') + (d.phase === 'NotRunning' ? ' idle' : '');
    // Tiempo del segmento actual: desde el último split con tiempo (los saltados no cuentan como inicio).
    if (segEl) {
      let from = 0;
      for (let i = Math.min(d.index, d.rows.length) - 1; i >= 0; i--) if (d.rows[i] && d.rows[i].time !== null) { from = d.rows[i].time; break; }
      const seg = d.phase === 'NotRunning' ? 0 : d.phase === 'Ended' ? (d.rows.length ? d.rows[d.rows.length - 1].segment : null) : t - from;
      const [sm, st] = clockParts(seg === null || seg === undefined ? 0 : seg);
      segEl.replaceChildren(el('span', 'tv-seg-label', segLabel()), el('span', '', sm), el('small', '', st));
      segEl.classList.toggle('idle', d.phase === 'NotRunning' || d.phase === 'Paused');
    }
    // Por detrás del PB en el segmento actual: la diferencia se ve mientras corre, como en LiveSplit.
    const row = rowEls.find(r => r.i === d.index);
    if (row && cur && cur.time === null) {
      row.delta.textContent = live !== null && live > 0 ? fmtDelta(live) : '';
      row.delta.className = 'tv-delta' + (live > 0 ? ' behind' : '');
    }
  }

  function loop() {
    const t = performance.now();
    if (t - lastDraw >= DRAW_MS) { lastDraw = t; tick(); }
    requestAnimationFrame(loop);
  }

  async function poll() {
    try {
      const r = await fetch('api/timer');
      if (r.ok) {
        data = await r.json();
        got = performance.now();
        // Se redibuja la lista solo si cambia algo más que el reloj.
        const key = JSON.stringify([data.rows, data.index, data.phase, data.title, data.visible, data.pb, data.sumOfBest, data.showPb, data.showSob, data.showSegment, data.scroll, data.textSize, data.clockSize]);
        if (key !== rowsKey && host) { rowsKey = key; build(); }
        tick();
      }
    } catch { /* servidor parado: se reintenta */ }
    setTimeout(poll, POLL_MS);
  }

  window.TimerView = {
    // overlay.js llama a esto con cada lectura del estado (el tema ya está aplicado).
    render(view) {
      if (host !== view) { host = view; rowsKey = ''; }
      view.className = 'timer';
      if (data && !view.querySelector('.tv')) build();
    },
  };
  poll();
  requestAnimationFrame(loop);
})();
