// IRM site script: navigation, explorer tabs, hero particles, thermal-map tooltip, photo inquiry form.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement; root.classList.add('js');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Old one-page links (/?lang=de, /#peek …) keep working.
  const q = new URLSearchParams(location.search), lang = q.get('lang');
  if (location.pathname === '/' && lang && ['de', 'fr', 'it', 'es', 'pt', 'zh', 'ja', 'ko'].includes(lang)) { location.replace('/' + lang + '/' + location.hash); return; }

  const moved = { '#trading': '/trading/', '#faq': '/faq/', '#fibers': '#fibres' }[location.hash];
  if (location.pathname === '/' && moved) { location.replace(moved); if (moved[0] === '/') return; }

  // Navigation
  const nav = $('#nav'), burger = $('.burger');
  const onScroll = () => nav.classList.toggle('solid', scrollY > 30); onScroll(); addEventListener('scroll', onScroll, { passive: true });
  const setMenu = o => { nav.classList.toggle('open', o); burger.setAttribute('aria-expanded', o); };
  burger.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
  $('#menu').addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape') { setMenu(false); $$('.langs[open]').forEach(d => d.open = false); } });
  document.addEventListener('click', e => $$('.langs[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }));

  // Explorer tabs
  $$('[data-explorer]').forEach(x => {
    const tabs = $$('.tab', x), fams = $$('.fam', x);
    tabs.forEach(t => t.addEventListener('click', () => {
      tabs.forEach(o => { const on = o === t; o.classList.toggle('is-on', on); o.setAttribute('aria-pressed', on); });
      let first = true;
      fams.forEach(f => { const show = t.dataset.cat === 'all' || f.dataset.cat === t.dataset.cat; f.hidden = !show; f.open = show && first; if (show) first = false; });
    }));
  });
  // Applications: filter the index by material
  $$('[data-filter]').forEach(x => {
    const tabs = $$('.tab', x);
    tabs.forEach(t => t.addEventListener('click', () => {
      tabs.forEach(o => { const on = o === t; o.classList.toggle('is-on', on); o.setAttribute('aria-pressed', on); });
      $$('[data-group]', x).forEach(g => {
        const rows = $$('.app-r', g); rows.forEach(r => { r.hidden = t.dataset.mat !== 'all' && !r.dataset.mats.split(' ').includes(t.dataset.mat); });
        g.hidden = rows.every(r => r.hidden);
      });
    }));
  });
  const openHash = () => { let el; try { el = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { return; } if (el && el.tagName === 'DETAILS') el.open = true; };
  openHash(); addEventListener('hashchange', openHash);

  // Reveal on scroll
  if (!calm && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px' });
    $$('.head, .card, .fcard, .steps li').forEach(el => { if (el.getBoundingClientRect().top > innerHeight) { el.classList.add('rv'); io.observe(el); } });
  }

  // Hero particles (as on the original site)
  const cv = $('.hero-canvas');
  if (cv && !calm) {
    const c = cv.getContext('2d'), mouse = { x: -999, y: -999 }; let W, H, P = [], run = true;
    const size = () => {
      const d = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; c.setTransform(d, 0, 0, d, 0, 0);
      const n = Math.min(90, Math.round(W * H / 15000)); P = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .28, vy: (Math.random() - .5) * .28, r: Math.random() * 1.4 + .6 }));
    };
    const line = (x1, y1, x2, y2, a) => { c.strokeStyle = 'rgba(74,144,217,' + a + ')'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
    const draw = () => {
      if (!run) return; c.clearRect(0, 0, W, H); c.lineWidth = .6;
      P.forEach((p, i) => {
        p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1;
        c.fillStyle = 'rgba(74,144,217,.5)'; c.beginPath(); c.arc(p.x, p.y, p.r, 0, 6.3); c.fill();
        for (let j = i + 1; j < P.length; j++) { const o = P[j], d = Math.hypot(p.x - o.x, p.y - o.y); if (d < 140) line(p.x, p.y, o.x, o.y, .16 * (1 - d / 140)); }
        const m = Math.hypot(p.x - mouse.x, p.y - mouse.y); if (m < 180) line(p.x, p.y, mouse.x, mouse.y, .3 * (1 - m / 180));
      }); requestAnimationFrame(draw);
    };
    const hero = $('.hero'); let tm;
    hero.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
    hero.addEventListener('pointerleave', () => { mouse.x = mouse.y = -999; });
    addEventListener('resize', () => { clearTimeout(tm); tm = setTimeout(size, 200); });
    if ('IntersectionObserver' in window) new IntersectionObserver(e => { const r = e[0].isIntersecting; if (r && !run) { run = true; draw(); } else run = r; }).observe(hero);
    size(); draw();
  }

  // Thermal map tooltip
  $$('.tmap').forEach(t => {
    const tip = $('.tip', t), key = $$('.tmap-key span', t).map(s => s.textContent);
    const show = (row, x, y) => {
      const [n, g, tg, tm] = row.dataset.tip.split('|'); tip.textContent = ''; const b = document.createElement('b'); b.textContent = n; tip.append(b, g);
      [[key[0], tg], [key[1], tm]].forEach(([k, v]) => { if (v !== '–') tip.append(document.createElement('br'), k + ': ' + v + ' °C'); });
      tip.hidden = false; const r = t.getBoundingClientRect(); tip.style.left = Math.max(0, Math.min(x - r.left + 16, r.width - tip.offsetWidth - 4)) + 'px'; tip.style.top = (y - r.top + 16) + 'px';
    };
    $$('.trow', t).forEach(r => {
      r.addEventListener('pointermove', e => show(r, e.clientX, e.clientY)); r.addEventListener('pointerleave', () => { tip.hidden = true; });
      r.addEventListener('focus', () => { const b = r.getBoundingClientRect(); show(r, b.left + b.width / 2, b.top); }); r.addEventListener('blur', () => { tip.hidden = true; });
    });
  });

  // ── Inquiry form ────────────────────────────────────────────────
  const MAX = 8, MAX_BYTES = 20 * 1024 * 1024;
  $$('form.form').forEach(form => {
    const d = form.dataset, files = [], thumbs = $('[data-thumbs]', form), drop = $('[data-drop]', form), status = $('.status', form), btn = $('button[type=submit]', form);
    const say = (t, err) => { status.textContent = t; status.classList.toggle('err', !!err); };
    if (q.get('m')) form.elements.material.value = q.get('m').slice(0, 120);
    if (['sell', 'buy', 'compound', 'other'].includes(q.get('t'))) form.elements.inquiry_type.value = q.get('t');
    // Someone who asks for material needs other hints than someone who offers scrap.
    const words = () => { const k = ['buy', 'compound'].includes(form.elements.inquiry_type.value) ? 'buy' : 'sell'; $$('[data-sell]', form).forEach(el => { if (el.tagName === 'TEXTAREA') el.placeholder = el.dataset[k]; else el.textContent = el.dataset[k]; }); };
    $('.pills', form).addEventListener('change', words); words();
    document.addEventListener('click', e => { const a = e.target.closest('a[data-topic][href="#inquiry"]'); if (a) { form.elements.inquiry_type.value = a.dataset.topic; words(); } });

    // Phones take 5–12 MB pictures; scaling them down first makes sending fast on a plant's mobile signal.
    const shrink = async f => {
      if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type) || f.size < 400000) return f;
      try {
        const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .84));
        return b && b.size < f.size ? new File([b], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f;
      } catch (e) { return f; }
    };
    const render = () => {
      thumbs.textContent = '';
      files.forEach((f, i) => {
        const li = document.createElement('li');
        const label = () => { const em = document.createElement('em'); em.textContent = f.name; return em; };
        if (/^image\//.test(f.type)) { const img = new Image(); img.alt = f.name; img.onerror = () => img.replaceWith(label()); img.onload = () => URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(f); li.append(img); } else li.append(label());
        const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', d.remove + ': ' + f.name); x.onclick = () => { files.splice(i, 1); render(); };
        li.append(x); thumbs.append(li);
      });
    };
    const total = () => files.reduce((n, f) => n + f.size, 0);
    const add = async list => {
      for (const raw of [...list]) {
        const f = await shrink(raw);
        if (files.length >= MAX || total() + f.size > MAX_BYTES) { say(d.files, true); break; }
        files.push(f); say('');
      } render();
    };
    $$('[data-files]', form).forEach(i => i.addEventListener('change', () => { add(i.files); i.value = ''; }));
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => add(e.dataTransfer.files));
    form.addEventListener('paste', e => { if (e.clipboardData && e.clipboardData.files.length) add(e.clipboardData.files); });
    form.addEventListener('focusin', e => root.classList.toggle('kb', e.target.matches('input:not([type=file]):not([type=radio]),textarea')));
    form.addEventListener('focusout', () => root.classList.remove('kb'));

    const text = () => {
      const v = n => (form.elements[n].value || '').trim(), rows = [];
      $$('.fld', form).forEach(l => { const i = $('input,textarea', l); if (i.value.trim()) rows.push($('span', l).textContent.replace(' *', '') + ': ' + i.value.trim()); });
      const topic = $('.pills input:checked + span', form); if (topic) rows.unshift(topic.textContent);
      return { subject: d.subject + (v('material') ? ' · ' + v('material') : '') + (v('company') ? ' · ' + v('company') : ''), body: rows.join('\n') };
    };
    // If the server cannot take the message, nothing is lost: the text goes into the visitor's own mail program.
    const box = $('[data-mail]', form), fallback = () => {
      const t = text(); $('[data-mailto]', form).href = 'mailto:' + d.email + '?subject=' + encodeURIComponent(t.subject) + '&body=' + encodeURIComponent(t.body);
      const s = $('[data-share]', form), data = { title: t.subject, text: t.subject + '\n' + t.body + '\n\n' + d.email, files };
      if (files.length && navigator.canShare && navigator.canShare({ files })) { s.hidden = false; s.onclick = () => navigator.share(data).catch(() => { }); }
      const cp = $('[data-copy]', form); cp.onclick = async () => { try { await navigator.clipboard.writeText(d.email + '\n' + t.subject + '\n\n' + t.body); say(d.copied); } catch (e) { say(d.email); } };
      box.hidden = false; box.focus(); say('');
    };
    form.addEventListener('submit', async e => {
      e.preventDefault(); box.hidden = true;
      let bad = null;
      ['name', 'email'].forEach(n => { const i = form.elements[n], ok = i.value.trim() && (n !== 'email' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.value.trim())); i.closest('.fld').classList.toggle('bad', !ok); i.setAttribute('aria-invalid', !ok); if (!ok && !bad) bad = i; });
      if (bad) { say(bad.name === 'email' && bad.value.trim() ? d.errEmail : d.required, true); bad.focus(); return; }
      const fd = new FormData(form); fd.delete('files'); files.forEach(f => fd.append('files', f, f.name));
      btn.disabled = true; say(d.sending);
      try {
        const r = await fetch(form.action, { method: 'POST', body: fd, headers: { Accept: 'application/json' } }), j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || r.status);
        form.classList.add('is-done'); const ok = $('[data-done]', form); ok.hidden = false; ok.focus(); ok.scrollIntoView({ block: 'center' });
      } catch (err) { fallback(); } finally { btn.disabled = false; if (status.textContent === d.sending) say(''); }
    });
  });
})();
