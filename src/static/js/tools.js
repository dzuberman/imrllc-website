// IRM material tools: scrap identification and compound density.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), data = JSON.parse($('#mat').textContent);
  const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  // distance from a value or range, 0 when inside
  const off = (v, ref) => Array.isArray(ref) ? Math.max(0, ref[0] - v, v - ref[1]) : Math.abs(v - ref);
  const id = $('[data-identify]'), out = $('[data-identify-out]');
  const run = () => {
    const f = id.elements, tm = num(f.tm.value), tg = num(f.tg.value), d = num(f.d.value), am = f.am.checked; out.textContent = '';
    if (tm === null && tg === null && d === null && !am) return;
    const hits = [];
    data.forEach(m => {
      if (am && m.tm !== null) return; if (!am && tm !== null && m.tm === null) return;
      let s = 0, n = 0;
      for (const [v, ref, tol] of [[am ? null : tm, m.tm, 8], [tg, m.tg, 8], [d, m.d, .03]]) {
        if (v === null) continue; if (ref === null) continue; const x = off(v, ref); if (x > tol) return; s += x / tol; n++;
      }
      if (n || (am && tg === null && d === null)) hits.push([s / Math.max(n, 1) - n, m]);
    });
    hits.sort((a, b) => a[0] - b[0]);
    if (!hits.length) { const p = document.createElement('p'); p.textContent = 'No match among the reference grades. Fillers change density, blends show several peaks, and thermosets show none. Send us the curve and a photo: we identify material every day.'; out.append(p); return; }
    const ol = document.createElement('ol');
    hits.slice(0, 8).forEach(([, m]) => {
      const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span'), a = document.createElement('a');
      b.textContent = m.p; s.textContent = [m.x[1] && 'Tm ' + m.x[1] + ' °C', m.x[0] && 'Tg ' + m.x[0] + ' °C', m.x[2] && m.x[2] + ' g/cm³', m.g].filter(Boolean).join(' · ');
      a.href = m.u; a.className = 'go'; a.textContent = 'Open page'; li.append(b, s, a); ol.append(li);
    }); out.append(ol);
  };
  id.addEventListener('input', run); id.addEventListener('submit', e => { e.preventDefault(); run(); });

  const c = $('[data-compound]'), o = k => $('[data-o=' + k + ']');
  const calc = () => {
    const f = c.elements, rm = +f.m.value, rf = +f.f.value, w = +f.w.value / 100, p = +f.p.value / 100, m = 1 - w - p;
    const vol = m / rm + w / rf + p / 2.17, rho = 1 / vol;
    $('[data-w]').textContent = f.w.value + '%'; $('[data-p]').textContent = f.p.value + '%';
    o('d').textContent = rho.toFixed(2) + ' g/cm³'; o('v').textContent = (w / rf / vol * 100).toFixed(1) + '%'; o('r').textContent = Math.round(m * 100) + '%'; o('s').textContent = rho.toFixed(2) + ' kg';
  };
  c.addEventListener('input', calc); c.addEventListener('submit', e => e.preventDefault()); calc();
})();
