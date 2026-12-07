// Kharcha frontend. Renders only the visible screen; delegated events keep it light.
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = n => 'रू ' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const monthKey = () => todayISO().slice(0, 7);
const PAY = ['Cash', 'eSewa', 'Khalti', 'Fonepay', 'IME Pay', 'Bank', 'Card', 'Other'];
const CYCLE = { monthly: 'month', quarterly: 'quarter', yearly: 'year' };

async function api(path, o = {}) {
  const r = await fetch('/api' + path, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json' }, body: o.body ? JSON.stringify(o.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), 1800);
}
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

let CATS = [], EVT = [];
const CACHE = new Map();              // expense id -> object, for the edit sheet
let addType = 'expense', addCat = 'food', receipt = null;
let rep = { period: 'daily', date: todayISO() };
let curEv = null, pasteItems = [], searchTimer = null;
const catOf = id => CATS.find(c => c.id === id) || { name: 'Other', icon: '📌' };

// ---------- shared renderers ----------
function txRow(x) {
  CACHE.set(x.id, x);
  const c = catOf(x.category);
  const tags = [x.receipt && '🧾', x.source === 'subscription' && '🔁', x.source === 'sms' && '📩'].filter(Boolean).join(' ');
  return `<div class="row" data-edit="${x.id}"><div class="rl"><div class="ico">${c.icon}</div>
    <div class="min"><div class="t">${esc(x.note || c.name)}</div>
    <div class="m">${c.name} · ${x.date} · ${esc(x.payment)} ${tags}</div></div></div>
    <span class="a">${rs(x.amount)}</span></div>`;
}
function budgetBar(b) {
  return `<div class="cbar"><div class="top"><span>${b.icon} ${esc(b.label)}</span>
    <b class="${b.over ? 'red' : ''}">${rs(b.spent)} / ${rs(b.amount)}</b></div>
    <div class="track"><div style="width:${b.percent}%;${b.over ? 'background:var(--red)' : ''}"></div></div></div>`;
}
function fillSelects() {
  const payOpts = PAY.map(p => `<option>${p}</option>`).join('');
  const catOpts = CATS.map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`).join('');
  $$('[data-pay-select]').forEach(s => s.innerHTML = payOpts);
  $('#ePay').innerHTML = payOpts;
  $$('[data-cat-select]').forEach(s => s.innerHTML = (s.dataset.all ? '<option value="">All categories</option>' : '') + catOpts);
  $('#evType').innerHTML = EVT.map(t => `<option>${t}</option>`).join('');
  $('[data-bud-select]').innerHTML = '<option value="all">💰 All spending</option>' + catOpts;
}

// ---------- navigation ----------
const TITLES = { home: 'Kharcha', add: 'Add entry', reports: 'Reports', plans: 'Plans & bookings', more: 'More', subs: 'Subscriptions', income: 'Income', budgets: 'Budgets', paste: 'Bank messages', search: 'Search', event: 'Plan' };
const MAIN = ['home', 'add', 'reports', 'plans', 'more'];
const S = {};   // screen loaders
function go(name, arg) {
  const el = document.getElementById('s-' + name);
  if (!el) return;
  $$('.screen').forEach(s => s.classList.toggle('active', s === el));
  const navKey = MAIN.includes(name) ? name : (name === 'event' ? 'plans' : 'more');
  $$('.bottom-nav [data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === navKey));
  $('#backBtn').hidden = MAIN.includes(name);
  $('#title').innerHTML = name === 'home' ? 'Kharcha <span>रू</span>' : esc(TITLES[name] || 'Kharcha');
  window.scrollTo(0, 0);
  if (S[name]) S[name](arg);
}
function refreshCurrent() {
  const name = $('.screen.active').id.slice(2);
  if (S[name]) S[name](name === 'event' ? curEv : undefined);
}
$('#backBtn').onclick = () => {
  const cur = $('.screen.active').id.slice(2);
  go(cur === 'event' ? 'plans' : ['subs', 'income', 'budgets', 'paste', 'search'].includes(cur) ? 'more' : 'home');
};
document.addEventListener('click', run(async e => {
  const g = e.target.closest('[data-go]');
  if (g) return go(g.dataset.go, g.dataset.id ?? g.dataset.cat);
  if (e.target.closest('[data-export]')) return exportCsv();
  if (e.target.closest('[data-close]')) return $('#sheet').hidden = true;
  const at = e.target.closest('[data-addtype]');
  if (at) return setAddType(at.dataset.addtype);
  const ch = e.target.closest('[data-chip]');
  if (ch) { addCat = ch.dataset.chip; return renderAddCats(); }
  const ed = e.target.closest('[data-edit]');
  if (ed) return openEdit(ed.dataset.edit);
  const pay = e.target.closest('[data-pay]');
  if (pay) {
    await api(`/subscriptions/${pay.dataset.pay}/pay`, { method: 'POST', body: { count: Number(pay.dataset.count) } });
    toast('Recorded ✓'); return refreshCurrent();
  }
  const dsub = e.target.closest('[data-del-sub]');
  if (dsub && confirm('Delete this subscription? Past payments stay.')) { await api('/subscriptions/' + dsub.dataset.delSub, { method: 'DELETE' }); return S.subs(); }
  const dinc = e.target.closest('[data-del-inc]');
  if (dinc && confirm('Delete this income?')) { await api('/incomes/' + dinc.dataset.delInc, { method: 'DELETE' }); return S.income(); }
  const dbud = e.target.closest('[data-del-bud]');
  if (dbud) { await api('/budgets/' + dbud.dataset.delBud, { method: 'DELETE' }); return S.budgets(); }
  const dadv = e.target.closest('[data-del-adv]');
  if (dadv) { await api(`/events/${curEv}/advances/${dadv.dataset.delAdv}`, { method: 'DELETE' }); return S.event(curEv); }
  const ditem = e.target.closest('[data-del-item]');
  if (ditem) { await api(`/events/${curEv}/items/${ditem.dataset.delItem}`, { method: 'DELETE' }); return S.event(curEv); }
  if (e.target.closest('[data-del-event]') && confirm('Delete this plan and all its records?')) {
    await api(`/events/${curEv}`, { method: 'DELETE' }); return go('plans');
  }
  const pi = e.target.closest('[data-pi-del]');
  if (pi) return; // reserved
}));

// ---------- home ----------
S.home = async () => {
  const m = monthKey();
  const [d, sum, inc, bud, subs] = await Promise.all([
    api('/dashboard'), api(`/summary?period=monthly&date=${m}`), api('/incomes'), api('/budgets'), api('/subscriptions')
  ]);
  const income = inc.incomes.filter(i => i.date.startsWith(m)).reduce((s, i) => s + i.amount, 0);
  $('#hMonth').textContent = rs(sum.total);
  $('#hIncome').textContent = rs(income);
  $('#hBalance').textContent = rs(income - sum.total);
  $('#hToday').textContent = rs(d.today);
  $('#homeBudgets').innerHTML = bud.budgets.length
    ? bud.budgets.slice(0, 3).map(budgetBar).join('')
    : `<div class="empty">No budgets yet. <button class="link" data-go="budgets">Set one</button></div>`;
  const due = subs.subscriptions.filter(s => s.dueCount > 0);
  $('#homeSubs').innerHTML = due.length
    ? due.map(s => `<div class="row" style="cursor:default"><div class="min"><div class="t">🔁 ${esc(s.name)}</div>
        <div class="m">${s.dueCount} period(s) due · ${rs(s.owed)}</div></div>
        <div class="btns"><button class="btn sm" data-pay="${s.id}" data-count="1">Pay 1</button>
        ${s.dueCount > 1 ? `<button class="btn sm ghost" data-pay="${s.id}" data-count="${s.dueCount}">Pay all</button>` : ''}</div></div>`).join('')
    : '<div class="empty">All subscriptions paid ✓</div>';
  $('#catGrid').innerHTML = CATS.map(c => {
    const t = (sum.categories.find(x => x.id === c.id) || {}).total || 0;
    return `<button class="cat" data-go="search" data-cat="${c.id}"><i>${c.icon}</i>${c.name}<b>${t ? rs(t) : '—'}</b></button>`;
  }).join('');
  $('#recent').innerHTML = d.recent.length ? d.recent.map(txRow).join('') : '<div class="empty">No entries yet. Tap + to add.</div>';
};

// ---------- add ----------
function renderAddCats() {
  $('#addCats').innerHTML = CATS.map(c => `<button type="button" class="chip ${c.id === addCat ? 'on' : ''}" data-chip="${c.id}">${c.icon} ${c.name}</button>`).join('');
}
function setAddType(t) {
  addType = t;
  $$('[data-addtype]').forEach(b => b.classList.toggle('on', b.dataset.addtype === t));
  $('#addCatWrap').hidden = t === 'income';
  $('#addPayWrap').hidden = t === 'income';
  $('#addNoteLabel').textContent = t === 'income' ? 'Source (Salary, Freelance…)' : 'Note (optional)';
}
function resetAdd() {
  $('#addForm').reset(); receipt = null;
  $('#receiptPreview').hidden = true; $('#receiptLabel').textContent = '📷 Attach receipt photo';
  $('#aDate').value = todayISO(); addCat = 'food'; renderAddCats(); setAddType('expense');
}
S.add = () => { if (!$('#aDate').value) $('#aDate').value = todayISO(); };
$('#receiptFile').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      // shrink phone photos so uploads stay small and fast
      const s = Math.min(1, 1200 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * s; c.height = img.height * s;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      receipt = c.toDataURL('image/jpeg', 0.8);
      $('#receiptPreview').src = receipt; $('#receiptPreview').hidden = false;
      $('#receiptLabel').textContent = '🧾 Receipt attached (tap to change)';
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(f);
});
$('#addForm').addEventListener('submit', run(async e => {
  e.preventDefault();
  const amount = parseFloat($('#aAmount').value);
  if (!(amount > 0)) return toast('Enter an amount');
  const date = $('#aDate').value || todayISO();
  if (addType === 'income') {
    await api('/incomes', { method: 'POST', body: { amount, date, source: $('#aNote').value.trim() || 'Income' } });
  } else {
    const rc = receipt ? (await api('/receipts', { method: 'POST', body: { dataUrl: receipt } })).url : null;
    await api('/expenses', { method: 'POST', body: { amount, date, category: addCat, payment: $('#aPay').value, note: $('#aNote').value.trim(), receipt: rc } });
  }
  resetAdd(); toast('Saved ✓'); go('home');
}));

// ---------- reports ----------
function range() {
  const d = rep.date;
  if (rep.period === 'daily') return [d, d];
  if (rep.period === 'monthly') { const [y, m] = d.split('-').map(Number); return [`${d}-01`, `${d}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]; }
  return [`${d}-01-01`, `${d}-12-31`];
}
$('#periodSeg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  rep.period = b.dataset.period;
  rep.date = rep.period === 'yearly' ? todayISO().slice(0, 4) : rep.period === 'monthly' ? monthKey() : todayISO();
  $$('#periodSeg button').forEach(x => x.classList.toggle('on', x === b));
  S.reports();
});
function shift(dir) {
  const d = rep.date;
  if (rep.period === 'daily') { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + dir); rep.date = new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  else if (rep.period === 'monthly') { const [y, m] = d.split('-').map(Number); const x = new Date(y, m - 1 + dir, 1); rep.date = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; }
  else rep.date = String(Number(d) + dir);
  S.reports();
}
$('#prev').onclick = () => shift(-1);
$('#next').onclick = () => shift(1);
$('#pickDate').addEventListener('change', e => {
  const v = e.target.value; if (!v) return;
  rep.date = rep.period === 'daily' ? v : rep.period === 'monthly' ? v.slice(0, 7) : v.slice(0, 4);
  S.reports();
});
S.reports = async () => {
  const [from, to] = range();
  const [s, r] = await Promise.all([api(`/summary?period=${rep.period}&date=${rep.date}`), api(`/search?from=${from}&to=${to}`)]);
  $('#periodLabel').textContent = rep.period === 'daily' ? rep.date : rep.period === 'monthly'
    ? new Date(rep.date + '-01T00:00:00').toLocaleString('en', { month: 'long', year: 'numeric' }) : rep.date;
  $('#pickDate').value = rep.period === 'daily' ? rep.date : rep.period === 'monthly' ? rep.date + '-01' : rep.date + '-01-01';
  $('#repLabel').textContent = rep.period === 'daily' ? 'Spent on this day' : rep.period === 'monthly' ? 'Spent this month' : 'Spent this year';
  $('#repTotal').textContent = rs(s.total);
  $('#repMeta').textContent = `${s.count} entries · avg ${rs(s.average)}`;
  const max = Math.max(1, ...s.trend.map(t => t.total));
  $('#trend').innerHTML = `<div class="bars">${s.trend.map(t => `
    <div class="bar-col ${t.key === rep.date || t.key.slice(0, 7) === rep.date.slice(0, 7) && rep.period === 'monthly' ? 'cur' : ''}">
      <div class="v">${t.total ? Math.round(t.total) : ''}</div>
      <div class="b" style="height:${(t.total / max) * 110}px"></div><div style="margin-top:4px">${t.label}</div></div>`).join('')}</div>`;
  $('#repCats').innerHTML = s.categories.length ? s.categories.map(c => {
    const pct = s.total ? (c.total / s.total) * 100 : 0;
    return `<div class="cbar"><div class="top"><span>${c.icon} ${c.name}</span><b>${rs(c.total)} · ${pct.toFixed(0)}%</b></div>
      <div class="track"><div style="width:${pct}%"></div></div></div>`;
  }).join('') : '<div class="empty">Nothing spent in this period</div>';
  $('#repList').innerHTML = r.expenses.length ? r.expenses.map(txRow).join('') : '<div class="empty">No entries</div>';
};

// ---------- edit sheet ----------
function openEdit(id) {
  const x = CACHE.get(id); if (!x) return;
  curEv = curEv; // no-op: keeps plan context
  $('#sheet').dataset.id = id;
  $('#eAmount').value = x.amount; $('#eDate').value = x.date; $('#ePay').value = x.payment;
  $('#eCat').value = x.category; $('#eNote').value = x.note || '';
  $('#sheet').hidden = false;
}
$('#eForm').addEventListener('submit', run(async e => {
  e.preventDefault();
  await api('/expenses/' + $('#sheet').dataset.id, { method: 'PUT', body: {
    amount: $('#eAmount').value, date: $('#eDate').value, payment: $('#ePay').value, category: $('#eCat').value, note: $('#eNote').value } });
  $('#sheet').hidden = true; toast('Updated ✓'); refreshCurrent();
}));
$('#eDel').onclick = run(async () => {
  if (!confirm('Delete this entry?')) return;
  await api('/expenses/' + $('#sheet').dataset.id, { method: 'DELETE' });
  $('#sheet').hidden = true; toast('Deleted'); refreshCurrent();
});

// ---------- plans ----------
$('#evForm').addEventListener('submit', run(async e => {
  e.preventDefault();
  await api('/events', { method: 'POST', body: { name: $('#evName').value, type: $('#evType').value, date: $('#evDate').value, budget: parseFloat($('#evBudget').value) || 0 } });
  e.target.reset(); toast('Plan created'); S.plans();
}));
S.plans = async () => {
  const { events } = await api('/events');
  $('#eventList').innerHTML = events.length ? events.map(ev => `
    <div class="ev" data-go="event" data-id="${ev.id}">
      <span class="tag">${esc(ev.type)}${ev.date ? ' · ' + ev.date : ''}</span>
      <h4>${esc(ev.name)}</h4>
      <div class="muted">Paid ${rs(ev.paid)} of ${rs(ev.budget)}</div>
      <div class="pbar"><div style="width:${ev.percent}%"></div></div>
      <div class="nums"><span>${ev.percent}% funded</span><span>${rs(ev.remaining)} left</span></div>
    </div>`).join('') : '<div class="card empty">No plans yet. Create one for a wedding, anniversary, trip…</div>';
};
S.event = async id => {
  curEv = id;
  const { events } = await api('/events');
  const ev = events.find(x => x.id === id);
  if (!ev) return go('plans');
  $('#evBody').innerHTML = `
    <div class="card">
      <span class="tag">${esc(ev.type)}${ev.date ? ' · ' + ev.date : ''}</span>
      <div class="big-t">${esc(ev.name)}</div>
      <div class="muted">Budget ${rs(ev.budget)}</div>
      <div class="progress"><div style="width:${ev.percent}%"></div></div>
      <div class="ev-stats">
        <div><span>Paid</span><b>${rs(ev.paid)}</b></div>
        <div><span>Remaining</span><b>${rs(ev.remaining)}</b></div>
        <div><span>Items cost</span><b>${rs(ev.planned)}</b></div>
      </div>
    </div>
    <div class="section-head"><h3>Advance payments</h3></div>
    <form class="card inline" data-form="adv">
      <input type="number" name="amount" placeholder="रू" min="1" required />
      <input type="date" name="date" value="${todayISO()}" />
      <button class="btn">Add</button>
    </form>
    <div class="card list">${ev.advances.length ? ev.advances.map(a => `
      <div class="row" style="cursor:default"><div class="min"><div class="t">${rs(a.amount)}</div>
      <div class="m">${a.date}${a.note ? ' · ' + esc(a.note) : ''}</div></div>
      <button class="x" data-del-adv="${a.id}">✕</button></div>`).join('') : '<div class="empty">No advances yet</div>'}</div>
    <div class="section-head"><h3>Items to book</h3></div>
    <form class="card inline" data-form="item">
      <input name="title" placeholder="e.g. Catering" required />
      <input type="number" name="cost" placeholder="Cost" />
      <button class="btn">Add</button>
    </form>
    <div class="card list">${ev.items.length ? ev.items.map(i => `
      <div class="row" style="cursor:default"><label class="chk"><input type="checkbox" data-item-done="${i.id}" ${i.done ? 'checked' : ''} />
      <div class="min"><div class="t ${i.done ? 'done' : ''}">${esc(i.title)}</div>
      <div class="m">${esc(i.vendor)}${i.cost ? ' · ' + rs(i.cost) : ''}</div></div></label>
      <button class="x" data-del-item="${i.id}">✕</button></div>`).join('') : '<div class="empty">No items yet</div>'}</div>
    <button class="btn danger block" data-del-event>Delete plan</button>`;
};
document.addEventListener('submit', run(async e => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'adv') await api(`/events/${curEv}/advances`, { method: 'POST', body: d });
  else await api(`/events/${curEv}/items`, { method: 'POST', body: d });
  S.event(curEv);
}));
document.addEventListener('change', run(async e => {
  const cb = e.target.closest('[data-item-done]');
  if (cb) { await api(`/events/${curEv}/items/${cb.dataset.itemDone}`, { method: 'PUT', body: { done: cb.checked } }); return S.event(curEv); }
  const endI = e.target.closest('[data-sub-end]');
  if (endI) { await api('/subscriptions/' + endI.dataset.subEnd, { method: 'PUT', body: { end: endI.value || null } }); toast('End date saved'); S.subs(); }
}));

// ---------- subscriptions ----------
$('#subForm').addEventListener('submit', run(async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  await api('/subscriptions', { method: 'POST', body: { ...d, amount: Number(d.amount), end: d.end || null } });
  e.target.reset(); toast('Subscription added'); S.subs();
}));
S.subs = async () => {
  const { subscriptions } = await api('/subscriptions');
  $('#subList').innerHTML = subscriptions.length ? subscriptions.map(s => `
    <div class="card sub">
      <div class="row" style="cursor:default;padding-top:0">
        <div class="min"><div class="t">🔁 ${esc(s.name)}</div>
        <div class="m">${rs(s.amount)} / ${CYCLE[s.cycle]} · ${esc(s.payment)} · from ${s.start}</div></div>
        <button class="x" data-del-sub="${s.id}">✕</button>
      </div>
      <div class="m" style="margin-top:6px">${s.dueCount
        ? `<b class="red">${s.dueCount} due · ${rs(s.owed)}</b>`
        : '<span class="green">Up to date ✓</span>'}${s.nextDue ? ' · next ' + s.nextDue : ' · ended'}</div>
      <div class="btns">${s.dueCount ? `<button class="btn sm" data-pay="${s.id}" data-count="1">Pay 1</button>` : ''}
        ${s.dueCount > 1 ? `<button class="btn sm ghost" data-pay="${s.id}" data-count="${s.dueCount}">Pay all ${s.dueCount}</button>` : ''}</div>
      <label class="endrow">End date <input type="date" data-sub-end="${s.id}" value="${s.end || ''}" /></label>
    </div>`).join('') : '<div class="card empty">No subscriptions yet. Add gym, internet, Netflix…</div>';
};

// ---------- income ----------
$('#incForm').addEventListener('submit', run(async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  await api('/incomes', { method: 'POST', body: { ...d, amount: Number(d.amount), source: d.source || 'Income' } });
  e.target.reset(); toast('Income added'); S.income();
}));
S.income = async () => {
  const { incomes } = await api('/incomes');
  const m = monthKey();
  const total = incomes.filter(i => i.date.startsWith(m)).reduce((s, i) => s + i.amount, 0);
  $('#incTotal').textContent = rs(total) + ' received this month';
  $('#incList').innerHTML = incomes.length ? incomes.map(i => `
    <div class="row" style="cursor:default"><div class="min"><div class="t">${esc(i.source)}</div>
    <div class="m">${i.date}${i.note ? ' · ' + esc(i.note) : ''}</div></div>
    <div class="btns"><span class="a green">+${rs(i.amount)}</span><button class="x" data-del-inc="${i.id}">✕</button></div></div>`).join('')
    : '<div class="empty">No income recorded</div>';
};

// ---------- budgets ----------
$('#budForm').addEventListener('submit', run(async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  await api('/budgets', { method: 'POST', body: { category: d.category, amount: Number(d.amount) } });
  e.target.reset(); toast('Budget saved'); S.budgets();
}));
S.budgets = async () => {
  const { budgets } = await api('/budgets');
  $('#budList').innerHTML = budgets.length ? budgets.map(b => `
    <div class="card">${budgetBar(b)}<div style="text-align:right"><button class="link red" data-del-bud="${b.id}">Remove</button></div></div>`).join('')
    : '<div class="card empty">Set monthly limits, e.g. Food: रू 10,000</div>';
};

// ---------- bank / wallet messages ----------
$('#pParse').onclick = run(async () => {
  const lines = $('#pasteText').value.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return toast('Paste at least one message');
  const results = await Promise.all(lines.map(text => api('/parse', { method: 'POST', body: { text } }).then(r => ({ ...r, line: text, keep: r.ok }))));
  pasteItems = results;
  renderPaste();
});
function renderPaste() {
  $('#pasteList').hidden = !pasteItems.length;
  $('#pSave').hidden = !pasteItems.some(p => p.ok);
  $('#pasteList').innerHTML = pasteItems.map((p, i) => p.ok
    ? `<label class="row chk" style="cursor:pointer"><input type="checkbox" data-pi="${i}" ${p.keep ? 'checked' : ''} />
        <div class="min"><div class="t">${p.type === 'income' ? '+' : '−'} ${rs(p.amount)} · ${esc(p.note)}</div>
        <div class="m">${p.type === 'income' ? 'Income' : catOf(p.category).name} · ${p.date} · ${esc(p.source)}</div></div></label>`
    : `<div class="row" style="cursor:default"><div class="min muted">✕ ${esc(p.line)}<div class="m">${esc(p.reason)}</div></div></div>`
  ).join('');
}
$('#pasteList').addEventListener('change', e => {
  const i = e.target.dataset.pi; if (i !== undefined) pasteItems[i].keep = e.target.checked;
});
$('#pSave').onclick = run(async () => {
  const chosen = pasteItems.filter(p => p.ok && p.keep);
  if (!chosen.length) return toast('Nothing selected');
  for (const p of chosen) {
    if (p.type === 'income') await api('/incomes', { method: 'POST', body: { amount: p.amount, date: p.date, source: p.merchant || p.source } });
    else await api('/expenses', { method: 'POST', body: { amount: p.amount, date: p.date, category: p.category, payment: PAY.includes(p.source) ? p.source : 'Other', note: p.note, source: 'sms' } });
  }
  toast(`Saved ${chosen.length} ✓`);
  pasteItems = []; $('#pasteText').value = ''; renderPaste(); go('home');
});

// ---------- search ----------
function runSearch() {
  const params = new URLSearchParams({ q: $('#sQ').value, category: $('#sCat').value, from: $('#sFrom').value || '', to: $('#sTo').value || '' });
  Object.keys(Object.fromEntries(params)).forEach(k => { if (!params.get(k)) params.delete(k); });
  return api('/search?' + params).then(r => {
    $('#sTotal').textContent = rs(r.total);
    $('#sList').innerHTML = r.expenses.length ? r.expenses.map(txRow).join('') : '<div class="empty">No matches</div>';
  });
}
['sQ', 'sCat', 'sFrom', 'sTo'].forEach(id => $('#' + id).addEventListener('input', () => {
  clearTimeout(searchTimer); searchTimer = setTimeout(run(runSearch), 250);
}));
S.search = arg => { if (arg) $('#sCat').value = arg; return run(runSearch)(); };

// ---------- export ----------
async function exportCsv() {
  const { expenses } = await api('/expenses');
  const rows = [['date', 'amount_npr', 'category', 'payment', 'note'],
    ...expenses.map(x => [x.date, x.amount, x.category, x.payment, `"${(x.note || '').replace(/"/g, '""')}"`])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `kharcha-${todayISO()}.csv`; a.click();
}

// ---------- boot ----------
(async () => {
  const meta = await api('/categories');
  CATS = meta.categories; EVT = meta.eventTypes;
  fillSelects(); renderAddCats(); setAddType('expense'); resetAdd();
  go('home');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
})().catch(e => toast(e.message));
