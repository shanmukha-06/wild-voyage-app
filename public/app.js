/* Wild Voyage frontend. Talks to the Express API under /api. */
const API = '/api';
let user = null;              // signed-in user
let PLACES = [];              // destinations and origin cities from the server
let here = null;              // active location: {lat,lng} from GPS, or {label} typed by the user
let currentTrip = null;       // last estimate returned by the server
let contacts = [];
let checkedState = {};
let estTimer = null;

const CHECK_ITEMS = [
  'Valid ID and booking confirmations',
  'Charger, power bank and offline maps',
  'Medicines and a basic first-aid kit',
  'Weather-appropriate clothes and rain gear',
  'Cash in small notes plus a card or UPI',
  'Emergency numbers saved (see Emergency page)'
];
const FAC = {
  fuel: [['⛽ Petrol / diesel bunk', 'petrol bunk'], ['🔌 EV charging station', 'EV charging station']],
  food: [['🍽️ Restaurants and dhabas', 'restaurant'], ['☕ Cafés', 'cafe'], ['🛣️ Rest stops and highway stops', 'rest stop']],
  services: [['🏧 ATM', 'ATM'], ['🚻 Public restrooms', 'public toilet'], ['🛒 Grocery and convenience store', 'convenience store'], ['🏨 Hotels nearby', 'hotel'], ['🔧 Mechanic or tyre shop', 'car repair']],
  sights: [['🏞️ Viewpoints & scenic spots', 'scenic viewpoints'], ['🏛️ Temples, forts & heritage sites', 'temples forts heritage sites'], ['🥾 Nature trails, waterfalls & parks', 'nature trails waterfalls parks'], ['📸 Popular tourist attractions', 'popular tourist attractions']]
};
const HELP = [['🏥 Hospitals', 'hospitals'], ['⛽ Petrol bunks', 'petrol bunks'], ['💊 Medical shops', 'medical shops'], ['👮 Police stations', 'police stations']];

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '₹' + Math.round(n).toLocaleString('en-IN');

/* ---------- API helper ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('wv_token');
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(API + path, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
  });
  if (res.status === 204) return {};
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && user) { signOut(); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

/* ---------- navigation: only one screen visible ---------- */
const screens = ['login', 'register', 'dashboard', 'plan', 'ontrip', 'emergency'];
function go(name) {
  screens.forEach(s => {
    const el = $(s), on = s === name;
    el.classList.toggle('active', on);
    el.style.display = on ? (s === 'login' ? 'grid' : 'block') : 'none';
  });
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
document.querySelector('#dashboard [data-go="login"]').addEventListener('click', signOut);

/* ---------- toast ---------- */
let toastTimer;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
}

/* ---------- password show / hide ---------- */
function attachToggle(inputId, btnId) {
  $(btnId).addEventListener('click', () => {
    const input = $(inputId), btn = $(btnId);
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.textContent = showing ? 'Show' : 'Hide';
    btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
    input.focus();
  });
}
attachToggle('pass', 'pwToggle');
attachToggle('rPass', 'rPassToggle');
attachToggle('rPass2', 'rPass2Toggle');

/* ---------- login, registration, session ---------- */
async function startSession(u) {
  user = u;
  $('who').textContent = u.name || u.username;
  await loadUserData();
  go('dashboard');
}

function signOut() {
  localStorage.removeItem('wv_token');
  user = null; contacts = []; currentTrip = null; checkedState = {}; here = null;
  $('user').value = ''; $('pass').value = '';
  renderContacts();
  $('planResult').classList.remove('show');
  $('budgetCard').style.display = 'none';
  go('login');
}

$('loginBtn').addEventListener('click', async () => {
  const err = $('loginErr');
  err.style.color = ''; err.textContent = '';
  const identifier = $('user').value.trim(), password = $('pass').value;
  if (!identifier || !password) { err.textContent = 'Please enter your username and password.'; return; }
  try {
    const data = await api('/auth/login', { method: 'POST', body: { identifier, password } });
    localStorage.setItem('wv_token', data.token);
    $('pass').value = '';
    await startSession(data.user);
  } catch (e) { err.textContent = e.message; }
});
$('pass').addEventListener('keydown', e => { if (e.key === 'Enter') $('loginBtn').click(); });

$('regBtn').addEventListener('click', async () => {
  const err = $('regErr');
  err.textContent = '';
  const body = {
    name: $('rName').value.trim(), username: $('rUser').value.trim(),
    email: $('rEmail').value.trim(), password: $('rPass').value
  };
  if (!body.name || !body.username || !body.email || !body.password || !$('rPass2').value) {
    err.textContent = 'Please fill in all fields.'; return;
  }
  if (body.password !== $('rPass2').value) { err.textContent = 'Passwords do not match.'; return; }
  try {
    await api('/auth/register', { method: 'POST', body });
    ['rName', 'rUser', 'rEmail', 'rPass', 'rPass2'].forEach(id => { $(id).value = ''; });
    $('user').value = body.username; $('pass').value = '';
    const le = $('loginErr');
    le.style.color = 'var(--moss)';
    le.textContent = 'Account created. Please sign in.';
    go('login');
  } catch (e) { err.textContent = e.message; }
});

/* ---------- load saved data after sign-in ---------- */
async function loadUserData() {
  const [list, trip] = await Promise.all([api('/contacts'), api('/trip')]);
  contacts = list;
  renderContacts();
  checkedState = trip.checked || {};
  if (trip.route) {
    $('from').value = trip.route.from || '';
    $('to').value = trip.route.to || '';
    $('travellers').value = trip.route.travellers || 2;
    $('days').value = trip.route.days || 3;
    $('budget').value = trip.route.budget || '';
    $('ecoMode').checked = !!trip.route.ecoMode;
    await runPlan(true);
  }
}

/* ---------- places (destinations) from the server ---------- */
async function loadPlaces() {
  PLACES = await api('/places');
  const dl = $('cities');
  dl.innerHTML = PLACES.map(p => `<option value="${esc(p.name)}" label="${esc(p.category)}"></option>`).join('');
}

/* ---------- Plan a trip ---------- */
function tripInputs() {
  return {
    from: $('from').value.trim(),
    to: $('to').value.trim(),
    travellers: parseInt($('travellers').value, 10) || 1,
    days: parseInt($('days').value, 10) || 1,
    budget: parseInt($('budget').value, 10) || 0,
    sustainable: $('ecoMode').checked
  };
}

async function runPlan(silent) {
  const err = $('planErr');
  const input = tripInputs();
  if (!input.from || !input.to) {
    if (!silent) err.textContent = 'Please enter both a starting place and a destination.';
    return;
  }
  try {
    const est = await api('/estimate', { method: 'POST', body: input });
    err.textContent = '';
    currentTrip = est;
    renderPlan(est);
    await api('/trip', {
      method: 'PUT',
      body: { from: input.from, to: input.to, travellers: input.travellers, days: input.days, budget: input.budget, ecoMode: input.sustainable }
    });
  } catch (e) {
    if (!silent) err.textContent = e.message;
    currentTrip = null;
    $('planResult').classList.remove('show');
    $('budgetCard').style.display = 'none';
  }
}

$('planBtn').addEventListener('click', () => runPlan(false));
['travellers', 'days', 'budget'].forEach(id => $(id).addEventListener('input', () => {
  clearTimeout(estTimer);
  estTimer = setTimeout(() => { if (currentTrip) runPlan(true); }, 300);
}));
$('ecoMode').addEventListener('change', () => { if (currentTrip) runPlan(true); });

function renderPlan(est) {
  $('routeTitle').textContent = `${est.from} → ${est.to}`;
  $('distText').textContent = `Approximate road distance: ~${est.km} km`;
  renderEco(est.place);
  $('modes').innerHTML = est.modes.map((m, i) =>
    `<div class="mode"><span class="ic">${m[0]}</span><div><strong>${m[1]}</strong>${i === 0 ? '<span class="tag-sm">Top pick</span>' : ''}<small>${m[2]}</small></div></div>`).join('');
  const q = encodeURIComponent(est.to);
  $('hotelLinks').innerHTML = `
    <li><span>Hotels in ${esc(est.to)}</span><a target="_blank" rel="noopener" href="https://www.google.com/travel/hotels/${q}">Search</a></li>
    <li><span>Homestays and resorts</span><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/homestays+in+${q}">Search</a></li>
    <li><span>Things to see and do</span><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/attractions+in+${q}">Search</a></li>`;
  renderChecklist();
  renderBudget(est);
  $('planResult').classList.add('show');
}

function renderEco(d) {
  const box = $('ecoCard');
  if (!d || !d.season) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = 'block';
  box.innerHTML = `<h2>Eco-travel guide: ${esc(d.name)}</h2>
    <p class="muted" style="margin:0 0 10px">${esc(d.state)}</p>
    <ul class="list">
      <li><strong>Best season to visit</strong><span style="text-align:right">${esc(d.season)}</span></li>
      <li style="display:block"><strong>Entry permit requirements</strong><p style="margin:6px 0 0">${esc(d.permit)}</p></li>
      <li style="display:block"><strong>Eco-rules</strong><ul style="margin:6px 0 0 18px;padding:0">${d.rules.map(r => `<li style="display:list-item;border:0;padding:3px 0">${esc(r)}</li>`).join('')}</ul></li>
      <li style="display:block"><strong>Mobile network</strong><div class="pill warn" style="margin:6px 0 0">⚠️ ${esc(d.net)}</div></li>
    </ul>
    <p class="notes">Permits, seasons and rules change over time. Check the official forest department website before you travel.</p>`;
}

function renderBudget(est) {
  $('budgetCard').style.display = 'block';
  const cur = est.selected, people = est.travellers;
  const parts = [
    ['Transit / Fuel', cur.transit, '#f2c230'],
    ['Eco-stay / Homestay', cur.stay, '#9dc3a9'],
    ['Forest permits & safari / guide fees', cur.fees, '#c8553d'],
    ['Food', cur.food, '#1c4a37']
  ];
  const sum = cur.total || 1;
  let acc = 0;
  const stops = parts.map(p => { const a = acc; acc += p[1] / sum * 100; return `${p[2]} ${a.toFixed(2)}% ${acc.toFixed(2)}%`; }).join(',');
  const bars = parts.map(p => {
    const pct = Math.round(p[1] / sum * 100);
    return `<div class="bar-row"><div class="bar-head"><span><span class="dot" style="background:${p[2]}"></span>${p[0]}</span><strong>${money(p[1])} · ${pct}%</strong></div><div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${p[2]}"></div></div></div>`;
  }).join('');
  let cmp = '';
  if (est.budget) {
    const diff = est.budget - cur.total;
    const used = Math.min(100, Math.round(cur.total / est.budget * 100));
    cmp = `<div class="bar-head" style="margin-top:6px"><span>Estimated ${money(cur.total)}</span><strong>Your budget ${money(est.budget)}</strong></div>
      <div class="meter"><div style="width:${used}%;background:${diff >= 0 ? '#7ea88a' : '#c8553d'}"></div></div>
      ${diff >= 0 ? `<div class="pill">${money(diff)} under budget</div>` : `<div class="pill warn">${money(-diff)} over budget</div>`}`;
  }
  const modeLine = `<p class="save-note">${est.sustainable
    ? `Sustainable mode saves about ${money(est.savings)} compared with the standard plan.`
    : `Turn on sustainable mode to save about ${money(est.savings)}.`}</p>`;
  const tips = est.tips.map(t => `<li style="display:block">${esc(t)}</li>`).join('');
  $('budgetOut').innerHTML = `
    <p class="muted" style="margin:0 0 14px">${people} traveller${people > 1 ? 's' : ''} · ${est.days} day${est.days > 1 ? 's' : ''} · about ${est.km} km each way</p>
    <div class="bud-top">
      <div class="donut" style="background:conic-gradient(${stops})"><div class="donut-hole"><strong>${money(cur.total)}</strong><span>total</span></div></div>
      <div class="legend">${bars}</div>
    </div>
    ${cmp}${modeLine}
    <h2 style="margin-top:22px;font-size:20px">Ways to cut costs and travel sustainably</h2>
    <ul class="list">${tips}</ul>
    <p class="notes">Estimates are calculated by the server from typical rates. Confirm permit fees, fares and room prices before booking.</p>`;
}

/* ---------- checklist (saved per user) ---------- */
function renderChecklist() {
  $('checklist').innerHTML = CHECK_ITEMS.map(i =>
    `<li><label class="chk"><input type="checkbox" data-k="${esc(i)}"${checkedState[i] ? ' checked' : ''}><span>${esc(i)}</span></label></li>`).join('');
}
$('checklist').addEventListener('change', async e => {
  if (!e.target.matches('input[type=checkbox]')) return;
  const item = e.target.dataset.k, checked = e.target.checked;
  checkedState[item] = checked;
  try { await api('/checklist/' + encodeURIComponent(item), { method: 'PUT', body: { checked } }); }
  catch (err) { showToast(err.message); }
});

/* ---------- emergency contacts (saved on the server) ---------- */
function renderContacts() {
  const ul = $('contactList');
  if (!contacts.length) { ul.innerHTML = '<li class="muted">No personal contacts added yet.</li>'; return; }
  ul.innerHTML = contacts.map(c => `
    <li><span><strong>${esc(c.name)}</strong> <span class="muted">${esc(c.phone)}</span></span>
      <span style="display:flex;gap:8px">
        <a target="_top" href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">Call</a>
        <button class="btn outline small" style="color:var(--forest);border-color:var(--forest)" data-id="${c.id}">Remove</button>
      </span></li>`).join('');
}
$('contactList').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-id]');
  if (!btn) return;
  try {
    await api('/contacts/' + btn.dataset.id, { method: 'DELETE' });
    contacts = contacts.filter(c => String(c.id) !== btn.dataset.id);
    renderContacts();
  } catch (err) { showToast(err.message); }
});
$('addContact').addEventListener('click', async () => {
  const name = $('cName').value.trim(), phone = $('cPhone').value.trim();
  if (!name || !phone) { showToast('Enter a name and a phone number.'); return; }
  try {
    const c = await api('/contacts', { method: 'POST', body: { name, phone } });
    contacts.push(c);
    $('cName').value = ''; $('cPhone').value = '';
    renderContacts();
  } catch (err) { showToast(err.message); }
});

/* ---------- location (shared by On a Trip and Emergency) ---------- */
function locationText() {
  if (!here) return null;
  return here.label ? `Location set to ${here.label}` : `Location found: ${here.lat.toFixed(4)}, ${here.lng.toFixed(4)}`;
}
function refreshLocationUI() {
  const t = locationText();
  if (t) ['locStatus', 'locStatus2'].forEach(id => { $(id).textContent = t; });
  renderFacilities(); renderHelp();
}
function getLocation(statusEl, cb, onFail) {
  let done = false;
  const fail = () => {
    if (done) return; done = true;
    statusEl.textContent = 'Automatic location unavailable — enter your city or highway below';
    if (onFail) onFail();
    cb(null);
  };
  if (!navigator.geolocation) { fail(); return; }
  statusEl.textContent = 'Finding your location…';
  const guard = setTimeout(fail, 6000);
  navigator.geolocation.getCurrentPosition(
    p => {
      if (done) return; done = true; clearTimeout(guard);
      here = { lat: p.coords.latitude, lng: p.coords.longitude };
      cb(here);
    },
    () => { clearTimeout(guard); fail(); },
    { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
  );
}
function mapLink(term, loc) {
  const base = 'https://www.google.com/maps/search/?api=1&query=';
  if (loc && loc.label) return base + encodeURIComponent(term + ' near ' + loc.label);
  if (loc && loc.lat !== undefined) return base + encodeURIComponent(term + ' near ' + loc.lat.toFixed(5) + ',' + loc.lng.toFixed(5));
  return base + encodeURIComponent(term);
}
function setManualLocation(inputId) {
  const v = $(inputId).value.trim();
  if (!v) { $(inputId === 'manualLoc' ? 'locStatus' : 'locStatus2').textContent = 'Please enter a city or highway.'; return; }
  here = { label: v };
  refreshLocationUI();
}
function renderFacilities() {
  const type = $('facilityType').value;
  const groups = type === 'all' ? Object.values(FAC).flat() : FAC[type];
  $('facilityList').innerHTML = groups.map(([label, term]) =>
    `<li><span>${label}</span><a target="_blank" rel="noopener" href="${mapLink(term, here)}">Show on map</a></li>`).join('');
}
function renderHelp() {
  $('helpList').innerHTML = HELP.map(([label, term]) =>
    `<li><span>${label}</span><a target="_blank" rel="noopener" href="${mapLink(term, here)}">Open map</a></li>`).join('');
}

// On a Trip
const manualBox = $('manualBox');
const showManual = () => { manualBox.style.display = 'block'; $('manualLoc').focus(); };
$('locateBtn').addEventListener('click', () => getLocation($('locStatus'), refreshLocationUI, showManual));
$('manualToggle').addEventListener('click', () => {
  if (manualBox.style.display === 'block') manualBox.style.display = 'none'; else showManual();
});
$('setLocBtn').addEventListener('click', () => setManualLocation('manualLoc'));
$('manualLoc').addEventListener('keydown', e => { if (e.key === 'Enter') setManualLocation('manualLoc'); });
$('facilityType').addEventListener('change', renderFacilities);

// Emergency
const manualBox2 = $('manualBox2');
const showManual2 = () => { manualBox2.style.display = 'block'; $('manualLoc2').focus(); };
$('locateBtn2').addEventListener('click', () => getLocation($('locStatus2'), refreshLocationUI, showManual2));
$('manualToggle2').addEventListener('click', () => {
  if (manualBox2.style.display === 'block') manualBox2.style.display = 'none'; else showManual2();
});
$('setLocBtn2').addEventListener('click', () => setManualLocation('manualLoc2'));
$('manualLoc2').addEventListener('keydown', e => { if (e.key === 'Enter') setManualLocation('manualLoc2'); });

/* ---------- call links: open the dialer, copy the number as a fallback ---------- */
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (e) { return false; }
}
document.addEventListener('click', async e => {
  const a = e.target.closest && e.target.closest('a[href^="tel:"]');
  if (!a) return;                       // no preventDefault: the dialer still opens on phones
  const num = decodeURIComponent(a.getAttribute('href').slice(4));
  const ok = await copyText(num);
  showToast(ok
    ? `Copied ${num} — dial on your phone if calling isn't supported on this device`
    : `Dial ${num} on your phone to call.`);
});

/* ---------- start ---------- */
loadPlaces().catch(() => showToast('Could not load destinations. Is the server running?'));
renderFacilities();
renderHelp();
go('login');
