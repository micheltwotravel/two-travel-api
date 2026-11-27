// Sitio Two Travel 2.0 (staging): implementa las pantallas del diseño de Figma contra la API real.
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (c) => '$' + Math.round(c / 100).toLocaleString('en-US');
const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const api = async (path, opts = {}) => {
  const r = await fetch('/v1' + path, { method: opts.method ?? 'GET', headers: { 'content-type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message ?? 'Error'), { code: j.error?.code, status: r.status });
  return j;
};
const go = (url) => { history.pushState({}, '', url); route(); };
document.addEventListener('click', (e) => { const a = e.target.closest('a[data-link]'); if (a) { e.preventDefault(); go(a.getAttribute('href')); } });
window.addEventListener('popstate', route);
const qs = () => Object.fromEntries(new URLSearchParams(location.search));
const app = $('#app');

const NAV = [['Destinations', '/'], ['Villas', '/villas'], ['Boats', '/boats'], ['Experiences', '/experiences'], ['Services', '/services'], ['Occasions', '/occasions'], ['Journal', '/journal']];
const nav = () => `<nav class="nav"><a class="logo" href="/" data-link>TWO TRAVEL</a><ul>${NAV.map(([n, h]) => `<li><a href="${h ?? '#'}" ${h ? 'data-link' : 'data-soon'}>${n}</a></li>`).join('')}</ul><button class="btn" data-plan>PLAN YOUR TRIP</button></nav>`;
const footer = () => `<footer><div class="cols"><div style="max-width:282px"><div class="logo" style="color:var(--gold);font:600 22px 'Playfair Display',serif;margin-bottom:24px">TWO TRAVEL</div><p>Luxury travel concierge for groups in Colombia and Mexico, since 2016.</p></div>
<div><h4>Destinations</h4><p>Cartagena</p><p>Medellin</p><p>Mexico City</p><p>Tulum</p><p>Cabo San Lucas</p></div><div><h4>Experiences</h4><p>Villas</p><p>Boats</p><p>Weddings</p><p>Events</p></div>
<div><h4>Company</h4><p>About</p><p>Journal</p><p>Reviews</p><p>FAQ</p></div><div><h4>Contact</h4><p>reservations@two.travel</p><p>Instagram @twotravelconcierge</p></div></div><div class="copy">© 2026 Two Travel Concierge. All rights reserved.</div></footer><div id="modal"></div>`;
const shell = (inner, over = false) => { app.innerHTML = nav(over) + inner + footer(); window.scrollTo(0, 0); bindPlan(); };

function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3500);
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-soon]');
  if (a) { e.preventDefault(); toast('Esta sección no está en el staging todavía. Prueba Villas.'); }
  const f = e.target.closest('footer p');
  if (f) toast('Esta sección no está en el staging todavía.');
});
function bindPlan() {
  document.querySelectorAll('[data-plan],[data-luna]').forEach((b) => b.addEventListener('click', () => openLead(b.hasAttribute('data-luna') ? 'luna_chat' : 'plan_your_trip')));
}
function openLead(source) {
  $('#modal').innerHTML = `<div class="modal"><form class="box" id="lead"><h3>${source === 'luna_chat' ? 'Chat with Luna' : 'Plan your trip'}</h3><p class="muted" style="margin:0">Leave your details and a concierge will reach out.</p>
  <div class="fld"><label class="small">Name</label><input name="name" required></div><div class="fld"><label class="small">Email</label><input name="email" type="email" required></div>
  <div class="fld"><label class="small">Dates &amp; group size</label><textarea name="message" rows="2"></textarea></div><input name="website" class="hide" tabindex="-1" autocomplete="off">
  <div style="display:flex;gap:12px"><button class="btn" type="submit">SEND</button><button class="btn out" type="button" id="x">Cancel</button></div><p id="lmsg"></p></form></div>`;
  $('#x').onclick = () => ($('#modal').innerHTML = '');
  $('#lead').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api('/leads', { method: 'POST', body: { source, name: f.name, email: f.email, message: f.message, website: f.website, destination: 'cartagena' } }); $('#lmsg').className = 'ok'; $('#lmsg').textContent = 'Thanks! We will be in touch shortly.'; }
    catch (err) { $('#lmsg').className = 'err'; $('#lmsg').textContent = err.message; }
  };
}

/* ---------- Listado ---------- */
async function listing() {
  const q = qs();
  const st = { checkIn: q.checkIn ?? '', checkOut: q.checkOut ?? '', guests: q.guests ?? '', instantBook: q.instantBook === '1', minBedrooms: q.minBedrooms === '6', pool: q.pool === '1', oceanView: q.oceanView === '1', sort: q.sort ?? 'recommended' };
  const params = () => { const p = new URLSearchParams({ destination: 'cartagena', sort: st.sort, limit: '12' }); for (const k of ['checkIn', 'checkOut', 'guests']) if (st[k]) p.set(k, st[k]); if (st.instantBook) p.set('instantBook', '1'); if (st.minBedrooms) p.set('minBedrooms', '6'); if (st.pool) p.set('pool', '1'); if (st.oceanView) p.set('oceanView', '1'); return p; };
  const sync = () => { const p = params(); p.delete('destination'); p.delete('limit'); history.replaceState({}, '', '/villas?' + p); };
  shell(`<header class="hero"><div class="in"><div class="crumbs"><a href="/" data-link>Home</a> / Villas / Cartagena</div><h1>Private Villas in Cartagena</h1><p>Colonial mansions in the walled city, beach houses and private islands.</p>
  <form class="search" id="srch"><div><label>Destination</label><select><option>Cartagena</option></select></div><div><label>Check-in</label><input type="date" name="checkIn" value="${esc(st.checkIn)}"></div><div><label>Check-out</label><input type="date" name="checkOut" value="${esc(st.checkOut)}"></div><div><label>Guests</label><input type="number" name="guests" min="1" placeholder="How many?" value="${esc(st.guests)}"></div><button>SEARCH</button></form></div></header>
  <section class="blk"><div class="filters" id="flt"></div><div class="head"><div><h2 id="cnt">…</h2><p class="muted" id="sub" style="margin:16px 0 0">Prices shown per night. Add dates to see availability.</p></div><div style="display:flex;gap:16px;align-items:center"><span class="muted">Sort by</span><select id="sort" class="btn out" style="height:52px"><option value="recommended">Recommended</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option></select></div></div>
  <div class="notice" id="ntc"><span>📅</span><span class="muted">Add your dates to see availability and the total price of your stay.</span></div><div class="grid" id="grid"></div><div class="more"><p class="muted" id="showing"></p></div></section>
  <section class="blk soft"><div class="feature"><div class="ph"></div><div style="display:flex;flex-direction:column;gap:16px"><div class="eyebrow">Staying in Cartagena</div><h2 id="gt">Where to stay in Cartagena</h2><p class="muted" id="gb"></p></div></div></section>
  <section class="blk"><h2>Add to your trip in Cartagena</h2><div class="trio"><div class="ph">Boats in Cartagena</div><div class="ph">Experiences in Cartagena</div><div class="ph">Services in Cartagena</div></div></section>
  <section class="blk darkbg"><div class="feature"><div style="display:flex;flex-direction:column;gap:16px"><h2>Can’t find the right home in Cartagena?</h2><p style="color:var(--stone);margin:0">Tell us your dates and group size, and a concierge will put together options for you.</p></div><div style="display:flex;gap:16px;justify-content:center"><button class="btn" data-plan>PLAN YOUR TRIP</button><button class="btn sec" data-luna>CHAT WITH LUNA</button></div></div></section>`, true);
  $('#sort').value = st.sort;
  const chips = [['instantBook', 'Instant book'], ['minBedrooms', '6+ bedrooms'], ['pool', 'Pool'], ['oceanView', 'Ocean view']];
  const drawChips = () => ($('#flt').innerHTML = chips.map(([k, l]) => `<button class="pill ${st[k] ? 'on' : ''}" data-k="${k}">${l}</button>`).join(''));
  const load = async () => {
    sync(); drawChips();
    $('#flt').querySelectorAll('button').forEach((b) => (b.onclick = () => { st[b.dataset.k] = !st[b.dataset.k]; load(); }));
    const dated = st.checkIn && st.checkOut;
    $('#ntc').classList.toggle('hide', !!dated);
    try {
      const r = await api('/villas?' + params());
      $('#cnt').textContent = `${r.total} villa${r.total === 1 ? '' : 's'} in Cartagena`;
      $('#sub').textContent = dated ? 'Showing available villas for your dates, with the total price of the stay.' : 'Prices shown per night. Add dates to see availability.';
      $('#grid').innerHTML = r.items.length ? r.items.map((v) => `<a class="card" href="/villas/${esc(v.slug)}${dated ? `?checkIn=${st.checkIn}&checkOut=${st.checkOut}&guests=${st.guests || 2}` : ''}" data-link><div class="ph">${v.instantBook ? 'Instant book' : ''}</div><div class="eyebrow">${esc(v.eyebrow)}</div><h3>${esc(v.name)}</h3><div class="muted">${v.bedrooms} bedrooms · ${v.bathrooms} baths · Sleeps ${v.sleeps}</div><div>${v.quote ? `${usd(v.quote.totalCents)} total · ${v.quote.nights} nights` : `From ${usd(v.fromNightlyUsd * 100)} / night`}</div></a>`).join('') : '<p class="muted">No villas match those filters or dates. Try different dates.</p>';
      $('#showing').textContent = `Showing ${r.showing} of ${r.total} villas`;
    } catch (e) { $('#grid').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  $('#sort').onchange = (e) => { st.sort = e.target.value; load(); };
  $('#srch').onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); st.checkIn = f.get('checkIn') || ''; st.checkOut = f.get('checkOut') || ''; st.guests = f.get('guests') || ''; if (!st.checkIn || !st.checkOut) toast('Elige fecha de check-in y check-out para ver disponibilidad y precio.'); load(); };
  load();
  api('/pages/where-to-stay-in-cartagena').then((p) => { $('#gt').textContent = p.title; $('#gb').textContent = p.blocks[0]?.data?.markdown ?? ''; }).catch(() => {});
}

/* ---------- Página de villa ---------- */
async function villa(slug) {
  let v;
  try { v = await api(`/villas/${slug}`); } catch { return shell('<section class="blk"><h2>Villa not found</h2><p><a href="/villas" data-link>Back to villas</a></p></section>'); }
  const q = qs();
  shell(`<div class="wrap one" style="padding-bottom:0"><div class="crumbs muted"><a href="/" data-link>Home</a> / Villas / Cartagena / ${esc(v.name)}</div></div>
  <div class="wrap one" style="padding-top:24px;padding-bottom:24px"><div class="gallery">${[0, 1, 2, 3, 4].map(() => '<div class="ph"></div>').join('')}</div>
  <div><div class="eyebrow">${esc(v.tagline)}</div><h1 style="font-weight:600;font-size:50px">${esc(v.name)}</h1><div class="small" style="color:var(--teal);margin-top:12px">${v.bedrooms} bedrooms | ${v.beds} beds | ${v.bathrooms} bathrooms | Sleeps ${v.sleeps}${v.areaM2 ? ` | ${v.areaM2} m²` : ''}</div></div></div>
  <div class="wrap" style="padding-top:24px"><div class="stack">
   <div><h3>About this home</h3><p class="muted" style="margin:0">${esc(v.description)}</p></div>
   <div><h3>Where you’ll sleep</h3><div class="eyebrow">${v.bedrooms} bedrooms · ${v.beds} beds</div></div>
   <div class="cols2">${v.amenityGroups.map((g) => `<div><div class="small">${esc(g.title)}</div>${g.items.map((i) => `<div class="ck"><span class="muted">${esc(i.label)}</span></div>`).join('')}</div>`).join('')}</div>
   <div class="trust"><h3 style="color:var(--ivory)">Book with confidence</h3><div class="t"><div><b>Verified in person</b><span>Our team visits every home and boat before it goes live.</span></div><div><b>A concierge on WhatsApp</b><span>Real people in Cartagena, before and during your trip.</span></div><div><b>Secure payment</b><span>Pay safely online. Clear policies, no surprises.</span></div></div><div>Travel protection available at checkout</div></div>
   <div><h3>Where you’ll be</h3><div>${esc(v.location.label ?? '')}</div><div class="ph" style="background:var(--cream);height:306px"></div><div class="muted">${esc(v.location.note)}</div></div>
   <div class="cols2" style="border-top:1px solid var(--line);padding-top:32px"><div><div class="small">Cancellation policy</div><ul class="muted">${v.policies.cancellation.map((t, i, a) => `<li>${t.refundPercent === 100 ? 'Full refund' : t.refundPercent + '% refund'} ${i === 0 ? `up to ${t.daysBeforeArrival} days before arrival` : `${t.daysBeforeArrival}–${a[i - 1].daysBeforeArrival} days before`}</li>`).join('')}</ul></div><div><div class="small">House rules</div><ul class="muted">${v.policies.houseRules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><div class="small">Safety &amp; property</div><ul class="muted">${v.policies.safety.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div></div>
  </div>
  <aside class="panel"><div><b style="font:600 26px 'Playfair Display',serif" id="pn">From ${usd(v.fromNightlyUsd * 100)}</b> <span class="muted">/ night</span></div>
   <div><div class="row2"><div class="fld"><label class="small">Check-in</label><input type="date" id="ci" value="${esc(q.checkIn ?? '')}"></div><div class="fld"><label class="small">Check-out</label><input type="date" id="co" value="${esc(q.checkOut ?? '')}"></div></div>
   <div class="fld" style="margin-top:12px"><label class="small">Guests</label><input type="number" id="gu" min="1" max="${v.sleeps}" value="${esc(q.guests ?? 2)}"></div></div>
   <div id="qt" class="muted">Add your dates to see the total price.</div><button class="btn full" id="rsv" disabled>RESERVE</button><div class="muted" style="text-align:center">You won’t be charged until you confirm.</div></aside></div>
  <section class="blk soft"><div class="eyebrow">You might also like</div><h2>More in Cartagena</h2><div class="grid" style="margin-top:44px">${v.more.length ? v.more.map((m) => `<a class="card" href="/villas/${esc(m.slug)}" data-link><div class="ph"></div><div class="eyebrow">${esc(m.eyebrow)}</div><h3>${esc(m.name)}</h3><div>From ${usd(m.fromNightlyUsd * 100)} / night</div></a>`).join('') : '<p class="muted">More villas coming soon.</p>'}</div></section>`);
  const refresh = async () => {
    const ci = $('#ci').value, co = $('#co').value, gu = +$('#gu').value || 1; const box = $('#qt'), btn = $('#rsv'); btn.disabled = true;
    if (!ci || !co) return (box.textContent = 'Add your dates to see the total price.');
    try {
      const r = await api('/quotes', { method: 'POST', body: { villaSlug: slug, checkIn: ci, checkOut: co, guests: gu } }); const l = r.lines;
      box.innerHTML = `<div class="lines"><div><span>${usd(l.avgNightlyCents)} × ${l.nights} nights</span><span>${usd(l.subtotalCents)}</span></div>${l.cleaningFeeCents ? `<div><span>Cleaning fee</span><span>${usd(l.cleaningFeeCents)}</span></div>` : ''}<div><span>Service fee</span><span>${usd(l.serviceFeeCents)}</span></div></div><div class="tot" style="margin-top:12px"><span class="muted">Total</span><b>${usd(l.totalCents)}</b></div>`;
      btn.disabled = false; btn.onclick = () => go(`/checkout?villa=${slug}&checkIn=${ci}&checkOut=${co}&guests=${gu}`);
    } catch (e) { box.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
  };
  ['ci', 'co', 'gu'].forEach((id) => ($('#' + id).onchange = refresh)); refresh();
}

/* ---------- Checkout (6 pasos) ---------- */
async function checkout() {
  const q = qs(); if (!q.villa || !q.checkIn || !q.checkOut) return go('/villas');
  const st = { addOns: new Set(), insurance: false, guests: +q.guests || 2 };
  let exps = []; try { exps = (await api('/experiences?destination=cartagena&kind=boat')).items; } catch {}
  shell(`<div class="wrap" style="padding-top:32px"><div><a href="/villas/${esc(q.villa)}?checkIn=${q.checkIn}&checkOut=${q.checkOut}&guests=${st.guests}" data-link>← Back to villa</a><h1 style="font-weight:600;font-size:50px;margin:16px 0 28px">Confirm and pay</h1><form id="ck">
   <div class="step"><div class="n">Step 1 of 6</div><h3>Your trip</h3><div class="muted">Dates: ${fmtDate(q.checkIn)} – ${fmtDate(q.checkOut)} · Guests: ${st.guests}</div></div>
   <div class="step"><div class="n">Step 2 of 6</div><h3>Add to your stay</h3><p class="muted" style="margin:0">Hand-picked by our Cartagena team.</p>${exps.map((e) => `<label class="opt"><input type="checkbox" data-exp="${esc(e.slug)}"><span><b>${esc(e.name)}</b><br><span class="muted">${esc(e.eyebrow)} · from ${usd(e.fromPriceUsd * 100)} ${e.pricingUnit === 'per_boat' ? 'per boat' : 'per person'}</span></span></label>`).join('') || '<p class="muted">No add-ons available.</p>'}</div>
   <div class="step"><div class="n">Step 3 of 6</div><h3>Travel protection</h3><p class="muted" style="margin:0">Offered with Allianz Travel. Choose whether to cover your group.</p><label class="opt"><input type="radio" name="ins" value="1"><span><b>Yes, protect my group</b><br><span class="muted" id="insp"></span></span></label><label class="opt sel"><input type="radio" name="ins" value="0" checked><span><b>No thanks</b></span></label><p class="muted small" id="disc" style="text-transform:none;letter-spacing:0"></p></div>
   <div class="step hide" id="trv"><div class="n">Step 4 of 6</div><h3>Traveler details</h3><p class="muted" style="margin:0">Allianz needs these details for every traveler to issue the policy.</p><div id="trvl"></div></div>
   <div class="step"><div class="n">Step 5 of 6</div><h3>Payment</h3><div class="fld"><label class="small">Full name</label><input name="name" required value="Ana Pérez"></div><div class="fld"><label class="small">Email</label><input name="email" type="email" required value="ana@example.com"></div><div class="fld"><label class="small">Phone</label><input name="phone" value="+57 300 111 2233"></div><p class="muted" style="margin:0" id="paynote">Staging: payment is simulated, nothing is charged. In production the card form (Stripe) appears here.</p></div>
   <div class="step"><div class="n">Step 6 of 6</div><h3>Review and confirm</h3><div id="canc" class="muted"></div><button class="btn full" id="pay" type="submit">CONFIRM AND PAY</button><p id="msg"></p><div class="muted">You’ll get your confirmation by email and WhatsApp right away.</div></div></form></div>
   <aside class="panel"><div class="eyebrow">Villa · Cartagena</div><h3 id="vn">${esc(q.villa)}</h3><div class="small">Price details</div><div id="sum" class="muted">…</div></aside></div>`);
  const body = () => ({ villaSlug: q.villa, checkIn: q.checkIn, checkOut: q.checkOut, guests: st.guests, addOns: [...st.addOns].map((s) => ({ experienceSlug: s })), insurance: st.insurance });
  const refresh = async () => {
    try {
      const r = await api('/quotes', { method: 'POST', body: body() }); const l = r.lines; $('#vn').textContent = r.villa.name;
      $('#sum').innerHTML = `<div class="lines"><div><span>${usd(l.avgNightlyCents)} × ${l.nights} nights</span><span>${usd(l.subtotalCents)}</span></div>${r.addOns.map((a) => `<div><span>${esc(a.name)}</span><span>${usd(a.totalCents)}</span></div>`).join('')}${l.insuranceCents ? `<div><span>Travel protection</span><span>${usd(l.insuranceCents)}</span></div>` : ''}<div><span>Service fee</span><span>${usd(l.serviceFeeCents)}</span></div></div><div class="tot" style="margin-top:12px"><span>Total (USD)</span><b>${usd(l.totalCents)}</b></div><p class="muted">${esc(r.villa.bookingMode === 'instant' ? 'Your dates are held for 30 minutes while you pay.' : 'This home is confirmed by a concierge before you are charged.')}</p>`;
      $('#canc').innerHTML = r.cancellation.map((c) => `${c.refundPercent === 100 ? 'Full refund' : c.refundPercent + '% refund'} until ${fmtDate(c.until)} (${c.daysBeforeArrival} days before arrival).`).join('<br>') + '<br>After that, no refund.';
      st.mode = r.villa.bookingMode; $('#pay').textContent = st.mode === 'instant' ? 'CONFIRM AND PAY' : 'REQUEST THIS HOME';
    } catch (e) { $('#sum').innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    if (!st.insProbe) { st.insProbe = true; try { const r = await api('/quotes', { method: 'POST', body: { ...body(), insurance: true } }); $('#insp').textContent = `+ ${usd(r.insurance.premiumCents)} for the whole group`; $('#disc').textContent = r.insurance.disclosure; } catch {} }
  };
  const drawTravelers = () => { $('#trv').classList.toggle('hide', !st.insurance); $('#trvl').innerHTML = Array.from({ length: st.guests }, (_, i) => `<div class="cols2" style="gap:12px;margin-bottom:12px"><div class="fld"><label class="small">${i ? 'Traveler ' + (i + 1) : 'Lead traveler'} · first name</label><input data-f="firstName" data-i="${i}" ${st.insurance ? 'required' : ''}></div><div class="fld"><label class="small">Last name</label><input data-f="lastName" data-i="${i}" ${st.insurance ? 'required' : ''}></div></div>`).join(''); };
  document.querySelectorAll('[data-exp]').forEach((c) => (c.onchange = () => { c.checked ? st.addOns.add(c.dataset.exp) : st.addOns.delete(c.dataset.exp); c.closest('.opt').classList.toggle('sel', c.checked); refresh(); }));
  document.querySelectorAll('[name=ins]').forEach((r) => (r.onchange = () => { st.insurance = r.value === '1' && r.checked; document.querySelectorAll('[name=ins]').forEach((x) => x.closest('.opt').classList.toggle('sel', x.checked)); drawTravelers(); refresh(); }));
  drawTravelers(); refresh();
  $('#ck').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const msg = $('#msg'); $('#pay').disabled = true; msg.className = ''; msg.textContent = 'Processing…';
    const b = { ...body(), lead: { name: f.name, email: f.email, phone: f.phone } };
    if (st.insurance) { b.insuranceDisclosureAccepted = true; b.travelers = Array.from({ length: st.guests }, (_, i) => ({ firstName: $(`[data-f=firstName][data-i="${i}"]`).value, lastName: $(`[data-f=lastName][data-i="${i}"]`).value })); }
    try {
      const r = await api('/bookings', { method: 'POST', body: b });
      if (r.requiresPayment) {
        // En producción aquí se confirma el pago con Stripe Elements usando r.paymentClientSecret.
        // En staging (pagos simulados) se dispara el mismo evento que enviaría Stripe.
        try { await api('/dev/simulate-payment', { method: 'POST', body: { code: r.code } }); }
        catch { msg.className = 'err'; msg.textContent = 'Stripe Elements aún no está conectado en este front.'; $('#pay').disabled = false; return; }
      }
      go(`/trip?code=${r.code}&token=${r.accessToken}`);
    } catch (err) { msg.className = 'err'; msg.textContent = err.code === 'unavailable' ? 'Sorry, those dates were just taken. Please pick other dates.' : err.message; $('#pay').disabled = false; }
  };
}

/* ---------- Trip page ---------- */
async function trip() {
  const q = qs();
  try {
    const b = await api(`/bookings/${encodeURIComponent(q.code)}?token=${encodeURIComponent(q.token)}`);
    const conf = b.status === 'confirmed';
    shell(`<section class="blk"><div class="eyebrow">${conf ? 'Booking confirmed' : b.status === 'requested' ? 'Request received' : esc(b.status)}</div><h1 style="font-weight:600;font-size:50px;margin:12px 0">${conf ? 'You’re all set.' : 'Thank you.'}</h1>
    <p class="muted">Reference <b id="bcode">${esc(b.code)}</b>${b.villa ? ` · ${esc(b.villa.name)} · ${fmtDate(b.checkIn)} – ${fmtDate(b.checkOut)} · ${b.guests} guests` : ''}</p>
    <div class="step" style="max-width:560px"><div class="lines"><div><span>Subtotal</span><span>${usd(b.totals.subtotalCents)}</span></div>${b.totals.addOnsCents ? `<div><span>Experiences</span><span>${usd(b.totals.addOnsCents)}</span></div>` : ''}${b.totals.insuranceCents ? `<div><span>Travel protection</span><span>${usd(b.totals.insuranceCents)}</span></div>` : ''}<div><span>Service fee</span><span>${usd(b.totals.serviceFeeCents)}</span></div></div><div class="tot"><span>${conf ? 'Total paid' : 'Estimated total'}</span><b>${!conf && b.totals.totalCents === 0 ? 'To be quoted' : usd(b.totals.totalCents)}</b></div>
    <div class="muted">Payment: ${esc(b.paymentStatus)}${b.villa ? ` · Check-in ${esc(b.villa.checkInTime)} · Check-out ${esc(b.villa.checkOutTime)}` : ''}</div>${conf && b.villa?.exactAddress ? `<div>Address: ${esc(b.villa.exactAddress)}</div>` : ''}
    ${b.items?.length ? `<div><b>Extras</b>${b.items.map((i) => `<div class="muted">${esc(i.name)}${i.date ? ' · ' + fmtDate(i.date) : ''} · ${i.status === 'requested' && b.villa ? 'requested, a concierge will confirm and bill separately' : usd(i.totalCents)}</div>`).join('')}</div>` : ''}
    ${b.villa && ['confirmed', 'requested'].includes(b.status) ? `<form id="ax" class="step" style="margin:0"><b>Add to your trip</b><div class="fld"><label class="small">Boat or experience</label><select name="slug" id="axs"></select></div><div class="row2"><div class="fld"><label class="small">Date</label><input type="date" name="date" min="${b.checkIn}" max="${b.checkOut}" required></div><div class="fld"><label class="small">Guests</label><input type="number" name="guests" min="1" value="${b.guests}" required></div></div><button class="btn out">REQUEST EXTRA</button><p id="axm" class="muted" style="margin:0">Nothing is charged now. A concierge confirms availability first.</p></form>` : ''}
    ${['confirmed', 'requested', 'pending_payment'].includes(b.status) ? '<button class="btn out" id="cx">Cancel booking</button>' : ''}<p id="cm"></p></div><a class="btn" href="/villas" data-link>Back to villas</a></section>`);
    const ax = $('#ax');
    if (ax) {
      api('/experiences?limit=24').then((r) => { $('#axs').innerHTML = r.items.map((e) => `<option value="${esc(e.slug)}">${esc(e.name)} · ${priceOf(e)}</option>`).join(''); }).catch(() => {});
      ax.onsubmit = async (ev) => {
        ev.preventDefault(); const d = new FormData(ax);
        try { const r = await api(`/bookings/${encodeURIComponent(q.code)}/items?token=${encodeURIComponent(q.token)}`, { method: 'POST', body: { experienceSlug: d.get('slug'), date: d.get('date'), guests: Number(d.get('guests')) } }); $('#axm').className = 'ok'; $('#axm').textContent = `Requested. Estimate ${usd(r.estimateCents)}. We will contact you to confirm.`; setTimeout(trip, 1500); } catch (er) { $('#axm').className = 'err'; $('#axm').textContent = er.message; }
      };
    }
    const cx = $('#cx'); if (cx) cx.onclick = async () => { if (!confirm('Cancel this booking?')) return; try { const r = await api(`/bookings/${q.code}/cancel?token=${q.token}`, { method: 'POST' }); $('#cm').className = 'ok'; $('#cm').textContent = `Cancelled. Refund: ${r.refundPercent}% (${usd(r.refundCents)}).`; cx.remove(); } catch (e) { $('#cm').className = 'err'; $('#cm').textContent = e.message; } };
  } catch { shell('<section class="blk"><h2>Booking not found</h2></section>'); }
}

const KIND = { experience: { path: 'experiences', title: 'Experiences', lead: 'Hand-picked ways to spend your days in Cartagena.' }, boat: { path: 'boats', title: 'Boats', lead: 'Private boats and sails on the Caribbean.' }, service: { path: 'services', title: 'Services', lead: 'Chefs, transfers and everything in between.' } };
const unitLabel = { per_person: 'person', per_group: 'group', per_hour: 'hour', per_day: 'day' };
const priceOf = (e) => (e.priceOnRequest ? 'Price on request' : `From ${usd(e.fromPriceUsd * 100)} / ${unitLabel[e.pricingUnit] ?? 'person'}`);
const copOf = (e) => (e.priceCop ? ` · COP ${e.priceCop.toLocaleString('en-US')}` : '');
const prodCard = (e) => `<a class="card" href="/${KIND[e.kind].path}/${esc(e.slug)}" data-link><div class="ph">${esc(e.category)}</div><div class="eyebrow">${esc(e.eyebrow)}</div><h3>${esc(e.name)}</h3><div class="muted">${esc(e.durationLabel)}</div><div>${priceOf(e)}<span class="muted">${copOf(e)}</span></div></a>`;
const villaCardHtml = (v) => `<a class="card" href="/villas/${esc(v.slug)}" data-link><div class="ph">${v.instantBook ? 'Instant book' : ''}</div><div class="eyebrow">${esc(v.eyebrow)}</div><h3>${esc(v.name)}</h3><div class="muted">${v.bedrooms} bedrooms · ${v.bathrooms} baths · Sleeps ${v.sleeps}</div><div>From ${usd(v.fromNightlyUsd * 100)} / night</div></a>`;

async function home() {
  shell(`<header class="hero"><div class="in" style="padding-top:96px;padding-bottom:32px"><div class="eyebrow" style="color:var(--gold)">Luxury travel concierge · since 2016</div><h1>Private villas, boats and experiences in Colombia and Mexico</h1><p>One concierge team for your whole group, from the first message to the last transfer.</p>
  <div style="display:flex;gap:16px;margin-top:16px;flex-wrap:wrap"><a class="btn" href="/villas" data-link>EXPLORE VILLAS</a><button class="btn sec" data-plan>PLAN YOUR TRIP</button></div></div></header>
  <section class="blk"><div class="eyebrow">Stay</div><h2>Villas in Cartagena</h2><div class="grid" id="hv" style="margin-top:32px"></div></section>
  <section class="blk soft"><div class="eyebrow">Do</div><h2>Boats and experiences</h2><div class="grid" id="he" style="margin-top:32px"></div></section>
  <section class="blk darkbg"><div class="feature"><div style="display:flex;flex-direction:column;gap:16px"><h2>Tell us about your trip</h2><p style="color:var(--stone);margin:0">Dates, group size and what you want to celebrate. A concierge will build the plan.</p></div><div style="display:flex;gap:16px;justify-content:center"><button class="btn" data-plan>PLAN YOUR TRIP</button><button class="btn sec" data-luna>CHAT WITH LUNA</button></div></div></section>`, true);
  try {
    const [v, e] = await Promise.all([api('/villas?limit=3'), api('/experiences?limit=3')]);
    $('#hv').innerHTML = v.items.map(villaCardHtml).join('') || '<p class="muted">Villas coming soon.</p>';
    $('#he').innerHTML = e.items.map(prodCard).join('') || '<p class="muted">Experiences coming soon.</p>';
  } catch { $('#hv').innerHTML = '<p class="err">Could not load the catalog.</p>'; }
}

async function products(kind) {
  const k = KIND[kind];
  shell(`<header class="hero"><div class="in"><div class="crumbs"><a href="/" data-link>Home</a> / ${k.title} / Cartagena</div><h1>${k.title} in Cartagena</h1><p>${k.lead}</p></div></header><section class="blk"><div id="pf2" style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:32px"></div><div class="grid" id="pg"><p class="muted">Loading…</p></div><p style="text-align:center;margin-top:32px"><button class="btn out hide" id="more">LOAD MORE</button></p><p class="muted" id="cnt"></p></section>`, true);
  let all = [], total = 0, cat = null;
  const draw = () => {
    const shown = cat ? all.filter((e) => e.category === cat) : all;
    $('#pg').innerHTML = shown.length ? shown.map(prodCard).join('') : `<p class="muted">No ${k.title.toLowerCase()} published yet. <a href="/villas" data-link>See villas</a></p>`;
    const cats = [...new Set(all.map((e) => e.category))];
    $('#pf2').innerHTML = cats.length > 1 ? [null, ...cats].map((c) => `<button class="pill ${c === cat ? 'on' : ''}" data-c="${esc(c ?? '')}">${esc(c ?? 'All')}</button>`).join('') : '';
    $('#pf2').querySelectorAll('button').forEach((b) => (b.onclick = () => { cat = b.dataset.c || null; draw(); }));
    $('#more').classList.toggle('hide', all.length >= total);
    $('#cnt').textContent = total ? `Showing ${all.length} of ${total}` : '';
  };
  const load = async () => {
    try { const r = await api(`/experiences?kind=${kind}&limit=48&offset=${all.length}`); total = r.total; all = all.concat(r.items); draw(); } catch { $('#pg').innerHTML = '<p class="err">Could not load the catalog.</p>'; }
  };
  $('#more').onclick = load;
  await load();
}

async function product(kind, slug) {
  let e;
  try { e = await api(`/experiences/${slug}`); } catch { return shell('<section class="blk"><h2>Not found</h2><p><a href="/" data-link>Back home</a></p></section>'); }
  const k = KIND[e.kind] ?? KIND[kind];
  const list = (a) => (a?.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  shell(`<div class="wrap" style="padding-top:32px"><div><div class="crumbs muted"><a href="/" data-link>Home</a> / <a href="/${k.path}" data-link>${k.title}</a> / ${esc(e.name)}</div>
  <div class="ph" style="height:340px;margin:16px 0">${esc(e.category)}</div><div class="eyebrow">${esc(e.eyebrow)}</div><h1 style="font-weight:600;font-size:46px;margin:8px 0">${esc(e.name)}</h1>
  <p class="muted">${esc(e.durationLabel)} · Up to ${e.maxGroup} guests · ${esc(e.pickup)}</p><p>${esc(e.description)}</p>
  ${e.itinerary?.length ? `<h3>Itinerary</h3>${e.itinerary.map((i) => `<p><b>${esc(i.time)}</b> ${esc(i.text)}</p>`).join('')}` : ''}
  ${e.included?.length ? `<h3>Included</h3>${list(e.included)}` : ''}${e.notIncluded?.length ? `<h3>Not included</h3>${list(e.notIncluded)}` : ''}
  ${e.policies?.cancellation ? `<h3>Cancellation</h3><p>${esc(e.policies.cancellation)}</p>` : ''}
  ${(() => { const d = e.details ?? {}; const rows = [['Schedule', d.schedule], ['Dress code', d.dressCode], ['Deposit', d.deposit], ['Vehicle', d.vehicleType], ['Route', d.routeDetail]].filter(([, v]) => v); const links = [d.mapsUrl && `<a href="${esc(d.mapsUrl)}" target="_blank" rel="noopener">Map</a>`, d.menuUrl && `<a href="${esc(d.menuUrl)}" target="_blank" rel="noopener">Menu</a>`].filter(Boolean); return (rows.length ? `<h3>Good to know</h3>${rows.map(([k, v]) => `<p><b>${k}</b> ${esc(v)}</p>`).join('')}` : '') + (links.length ? `<p>${links.join(' · ')}</p>` : ''); })()}</div>
  <form class="step" id="pf"><div class="eyebrow">${priceOf(e)}${copOf(e)}</div><h3 style="margin:0">Request this ${e.kind === 'boat' ? 'boat' : 'experience'}</h3>
  <div class="fld"><label class="small">Date</label><input type="date" name="date" required></div><div class="fld"><label class="small">Guests</label><input type="number" name="guests" min="1" max="${e.maxGroup}" value="2" required></div>
  ${e.formats?.private && e.formats?.shared ? `<div class="fld"><label class="small">Format</label><select name="format"><option value="private">Private</option><option value="shared">Shared</option></select></div>` : ''}
  <div class="fld"><label class="small">Full name</label><input name="name" required></div><div class="fld"><label class="small">Email</label><input name="email" type="email" required></div><div class="fld"><label class="small">Phone</label><input name="phone" required></div>
  <div class="muted" id="pq">Choose a date to see the estimate.</div><button class="btn full">BOOK NOW</button><p class="muted" style="margin:0">${e.priceOnRequest ? 'This is a request for a quote.' : 'This is a request.'} Nothing is charged until a concierge confirms availability.</p><p id="pm"></p></form></div>`);
  const f = $('#pf');
  const quote = async () => {
    if (e.priceOnRequest) { $('#pq').textContent = 'A concierge will send you a quote for your group.'; return; }
    const d = new FormData(f);
    try { const q = await api(`/experiences/${slug}/quote`, { method: 'POST', body: { guests: Number(d.get('guests')), format: d.get('format') || 'private' } }); $('#pq').innerHTML = `Estimate: <b>${usd(q.totalWithFeeCents)}</b> (incl. ${usd(q.serviceFeeCents)} service fee)`; } catch (er) { $('#pq').innerHTML = `<span class="err">${esc(er.message)}</span>`; }
  };
  f.addEventListener('change', quote); quote();
  f.onsubmit = async (ev) => {
    ev.preventDefault(); const d = new FormData(f); const btn = f.querySelector('button.btn'); btn.disabled = true;
    try {
      const r = await api('/experience-bookings', { method: 'POST', body: { experienceSlug: slug, date: d.get('date'), guests: Number(d.get('guests')), format: d.get('format') || 'private', lead: { name: d.get('name'), email: d.get('email'), phone: d.get('phone') } } });
      go(`/trip?code=${encodeURIComponent(r.code)}&token=${encodeURIComponent(r.accessToken)}`);
    } catch (er) { $('#pm').className = 'err'; $('#pm').textContent = er.message; btn.disabled = false; }
  };
}

const OCCASIONS = [['Weddings', 'Ceremony, dinner and stay for your whole group, planned end to end.'], ['Birthdays', 'A private villa, a chef and a boat day for the milestone.'], ['Bachelor & bachelorette', 'Villa, boat and nights out, with one team handling logistics.'], ['Corporate retreats', 'Meeting space, group activities and transfers for your team.']];
function occasions() {
  shell(`<header class="hero"><div class="in"><div class="crumbs"><a href="/" data-link>Home</a> / Occasions</div><h1>Celebrate in Colombia</h1><p>Tell us what you are celebrating and a concierge will design the trip.</p></div></header>
  <section class="blk"><div class="grid">${OCCASIONS.map(([t, d]) => `<div class="card"><div class="ph">${esc(t)}</div><h3>${esc(t)}</h3><div class="muted">${esc(d)}</div><button class="btn out" data-plan>PLAN YOUR TRIP</button></div>`).join('')}</div></section>`, true);
}
const md = (t) => String(t ?? '').split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join('');
async function journal(slug) {
  if (!slug) {
    shell(`<header class="hero"><div class="in"><div class="crumbs"><a href="/" data-link>Home</a> / Journal</div><h1>Journal</h1><p>Guides and ideas for planning your trip.</p></div></header><section class="blk"><div class="grid" id="jl"><p class="muted">Loading…</p></div></section>`, true);
    try { const r = await api('/pages'); $('#jl').innerHTML = r.items.length ? r.items.map((a) => `<a class="card" href="/journal/${esc(a.slug)}" data-link><div class="ph">Journal</div><h3>${esc(a.title)}</h3><div class="muted">${esc(a.description ?? '')}</div></a>`).join('') : '<p class="muted">No articles yet.</p>'; } catch { $('#jl').innerHTML = '<p class="err">Could not load the journal.</p>'; }
    return;
  }
  try {
    const a = await api(`/pages/${slug}`);
    shell(`<section class="blk" style="max-width:820px"><div class="crumbs muted"><a href="/journal" data-link>Journal</a> / ${esc(a.title)}</div><h1 style="font-weight:600;font-size:46px;margin:12px 0 24px">${esc(a.title)}</h1>${a.blocks.filter((b) => b.type === 'rich_text').map((b) => md(b.data.markdown)).join('')}<p><button class="btn" data-plan>PLAN YOUR TRIP</button></p></section>`);
  } catch { shell('<section class="blk"><h2>Article not found</h2><p><a href="/journal" data-link>Back to the journal</a></p></section>'); }
}

function route() {
  const p = location.pathname;
  if (p === '/') return home();
  if (p === '/villas') return listing();
  if (p === '/occasions') return occasions();
  if (p === '/journal') return journal();
  const jm = p.match(/^\/journal\/([a-z0-9/-]+)$/); if (jm) return journal(jm[1]);
  const pl = p.match(/^\/(experiences|boats|services)$/); if (pl) return products({ experiences: 'experience', boats: 'boat', services: 'service' }[pl[1]]);
  const pd = p.match(/^\/(experiences|boats|services)\/([a-z0-9-]+)$/); if (pd) return product(null, pd[2]);
  const m = p.match(/^\/villas\/([a-z0-9-]+)$/); if (m) return villa(m[1]);
  if (p === '/checkout') return checkout();
  if (p === '/trip') return trip();
  shell('<section class="blk"><h2>Page not found</h2><a href="/villas" data-link>Villas</a></section>');
}
route();
