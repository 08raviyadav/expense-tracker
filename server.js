// Kharcha Tracker backend — zero dependencies, runs on Node 18+.
// Start with:  node server.js   then open http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const RECEIPTS = path.join(DATA, 'receipts');
const DB_FILE = path.join(DATA, 'db.json');

fs.mkdirSync(RECEIPTS, { recursive: true });
let db = fs.existsSync(DB_FILE)
  ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
  : {};
db.expenses ||= []; db.events ||= []; db.subscriptions ||= []; db.incomes ||= []; db.budgets ||= []; db.seenMessages ||= [];
// Compact JSON writes are faster; the DB is small so a full write per change is fine.
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db));

const CATEGORIES = [
  { id: 'home', name: 'Home', icon: '🏠' },
  { id: 'personal', name: 'Personal', icon: '👤' },
  { id: 'food', name: 'Food', icon: '🍜' },
  { id: 'transport', name: 'Transport', icon: '🚌' },
  { id: 'bills', name: 'Bills', icon: '💡' },
  { id: 'health', name: 'Health', icon: '💊' },
  { id: 'shopping', name: 'Shopping', icon: '🛍️' },
  { id: 'education', name: 'Education', icon: '📚' },
  { id: 'entertainment', name: 'Entertainment', icon: '🎬' },
  { id: 'other', name: 'Other', icon: '📌' }
];
const EVENT_TYPES = ['Marriage', 'Anniversary', 'Birthday', 'Trip', 'Festival', 'Other'];

// ---------- helpers ----------
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const uid = () => crypto.randomUUID();
const num = v => Math.round((Number(v) || 0) * 100) / 100;

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function readBody(req, limit = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('Payload too large')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

// ---------- summaries ----------
function sumBy(list) { return list.reduce((s, x) => s + x.amount, 0); }

function summary(period, date) {
  const exp = db.expenses;
  let items, trend;
  if (period === 'daily') {
    items = exp.filter(x => x.date === date);
    trend = [];
    const base = new Date(date + 'T00:00:00');
    for (let i = 6; i >= 0; i--) {
      const d = new Date(base); d.setDate(base.getDate() - i);
      const key = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      trend.push({ label: `${d.getDate()}/${d.getMonth() + 1}`, key, total: num(sumBy(exp.filter(x => x.date === key))) });
    }
  } else if (period === 'monthly') {
    items = exp.filter(x => x.date.startsWith(date));
    const [y, m] = date.split('-').map(Number);
    trend = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(y, m - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      trend.push({ label: d.toLocaleString('en', { month: 'short' }), key, total: num(sumBy(exp.filter(x => x.date.startsWith(key)))) });
    }
  } else { // yearly
    items = exp.filter(x => x.date.startsWith(date));
    trend = [];
    for (let m = 1; m <= 12; m++) {
      const key = `${date}-${String(m).padStart(2, '0')}`;
      trend.push({ label: new Date(2000, m - 1, 1).toLocaleString('en', { month: 'short' }), key, total: num(sumBy(exp.filter(x => x.date.startsWith(key)))) });
    }
  }
  const byCategory = {};
  items.forEach(x => byCategory[x.category] = (byCategory[x.category] || 0) + x.amount);
  const categories = CATEGORIES.map(c => ({ ...c, total: num(byCategory[c.id] || 0) }))
    .filter(c => c.total > 0).sort((a, b) => b.total - a.total);
  const total = num(sumBy(items));
  return { period, date, total, count: items.length, average: items.length ? num(total / items.length) : 0, categories, trend };
}

function dashboard() {
  const t = today();
  return {
    today: num(sumBy(db.expenses.filter(x => x.date === t))),
    month: num(sumBy(db.expenses.filter(x => x.date.startsWith(t.slice(0, 7))))),
    year: num(sumBy(db.expenses.filter(x => x.date.startsWith(t.slice(0, 4))))),
    allTime: num(sumBy(db.expenses)),
    recent: [...db.expenses].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 6)
  };
}

function eventView(ev) {
  const paid = num(sumBy(ev.advances));
  const planned = num(sumBy(ev.items.map(i => ({ amount: i.cost }))));
  return { ...ev, paid, planned, remaining: num(Math.max(0, ev.budget - paid)), percent: ev.budget ? Math.min(100, Math.round((paid / ev.budget) * 100)) : 0 };
}

// ---------- router ----------
async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const body = (m === 'POST' || m === 'PUT') ? await readBody(req) : {};

  if (p === '/api/categories' && m === 'GET') return send(res, 200, { categories: CATEGORIES, eventTypes: EVENT_TYPES });
  if (p === '/api/dashboard' && m === 'GET') return send(res, 200, dashboard());
  if (p === '/api/summary' && m === 'GET') {
    const period = url.searchParams.get('period') || 'daily';
    const date = url.searchParams.get('date') || (period === 'yearly' ? today().slice(0, 4) : period === 'monthly' ? today().slice(0, 7) : today());
    return send(res, 200, summary(period, date));
  }

  // expenses
  if (p === '/api/expenses' && m === 'GET') {
    return send(res, 200, { expenses: [...db.expenses].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)) });
  }
  if (p === '/api/expenses' && m === 'POST') {
    const amount = num(body.amount);
    if (!(amount > 0)) return send(res, 400, { error: 'Amount must be greater than 0' });
    const e = {
      id: uid(), amount,
      date: /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : today(),
      category: CATEGORIES.some(c => c.id === body.category) ? body.category : 'other',
      payment: body.payment || 'Cash',
      note: String(body.note || '').slice(0, 200),
      receipt: body.receipt || null,
      createdAt: new Date().toISOString()
    };
    db.expenses.push(e); save();
    return send(res, 201, e);
  }
  const eMatch = p.match(/^\/api\/expenses\/([\w-]+)$/);
  if (eMatch && m === 'DELETE') {
    const e = db.expenses.find(x => x.id === eMatch[1]);
    if (!e) return send(res, 404, { error: 'Not found' });
    if (e.receipt) { const f = path.join(RECEIPTS, path.basename(e.receipt)); fs.rm(f, () => {}); }
    db.expenses = db.expenses.filter(x => x.id !== e.id); save();
    return send(res, 200, { ok: true });
  }

  // receipts (camera photo or gallery image, sent as base64 data URL)
  if (p === '/api/receipts' && m === 'POST') {
    const match = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(body.dataUrl || '');
    if (!match) return send(res, 400, { error: 'Send a PNG, JPEG or WEBP image' });
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const name = `${uid()}.${ext}`;
    fs.writeFileSync(path.join(RECEIPTS, name), Buffer.from(match[2], 'base64'));
    return send(res, 201, { url: `/receipts/${name}` });
  }

  // events / advance bookings (marriage, anniversary, etc.)
  if (p === '/api/events' && m === 'GET') return send(res, 200, { events: db.events.map(eventView) });
  if (p === '/api/events' && m === 'POST') {
    if (!body.name) return send(res, 400, { error: 'Name is required' });
    const ev = {
      id: uid(), name: String(body.name).slice(0, 80),
      type: EVENT_TYPES.includes(body.type) ? body.type : 'Other',
      date: body.date || '', budget: num(body.budget), advances: [], items: [],
      createdAt: new Date().toISOString()
    };
    db.events.push(ev); save();
    return send(res, 201, eventView(ev));
  }
  const evMatch = p.match(/^\/api\/events\/([\w-]+)(?:\/(advances|items)(?:\/([\w-]+))?)?$/);
  if (evMatch) {
    const ev = db.events.find(x => x.id === evMatch[1]);
    if (!ev) return send(res, 404, { error: 'Event not found' });
    const sub = evMatch[2], subId = evMatch[3];
    if (!sub && m === 'DELETE') {
      db.events = db.events.filter(x => x !== ev); save();
      return send(res, 200, { ok: true });
    }
    if (!sub && m === 'PUT') {
      Object.assign(ev, { name: body.name ?? ev.name, budget: body.budget !== undefined ? num(body.budget) : ev.budget, date: body.date ?? ev.date });
      save(); return send(res, 200, eventView(ev));
    }
    if (sub === 'advances' && m === 'POST') {
      const amount = num(body.amount);
      if (!(amount > 0)) return send(res, 400, { error: 'Amount must be greater than 0' });
      ev.advances.push({ id: uid(), amount, date: body.date || today(), note: String(body.note || '').slice(0, 200) });
      save(); return send(res, 201, eventView(ev));
    }
    if (sub === 'advances' && subId && m === 'DELETE') {
      ev.advances = ev.advances.filter(a => a.id !== subId); save(); return send(res, 200, eventView(ev));
    }
    if (sub === 'items' && m === 'POST') {
      if (!body.title) return send(res, 400, { error: 'Item title is required' });
      ev.items.push({ id: uid(), title: String(body.title).slice(0, 120), cost: num(body.cost), vendor: String(body.vendor || '').slice(0, 80), done: false });
      save(); return send(res, 201, eventView(ev));
    }
    if (sub === 'items' && subId && m === 'PUT') {
      const it = ev.items.find(i => i.id === subId);
      if (!it) return send(res, 404, { error: 'Item not found' });
      if (body.done !== undefined) it.done = !!body.done;
      save(); return send(res, 200, eventView(ev));
    }
    if (sub === 'items' && subId && m === 'DELETE') {
      ev.items = ev.items.filter(i => i.id !== subId); save(); return send(res, 200, eventView(ev));
    }
  }
  // ----- expense edit & search -----
  const eEdit = p.match(/^\/api\/expenses\/([\w-]+)$/);
  if (eEdit && m === 'PUT') {
    const e = db.expenses.find(x => x.id === eEdit[1]);
    if (!e) return send(res, 404, { error: 'Not found' });
    if (body.amount !== undefined) e.amount = num(body.amount);
    if (body.date) e.date = body.date;
    if (body.category && CATEGORIES.some(c => c.id === body.category)) e.category = body.category;
    if (body.payment) e.payment = String(body.payment).slice(0, 40);
    if (body.note !== undefined) e.note = String(body.note).slice(0, 200);
    save(); return send(res, 200, e);
  }
  if (p === '/api/search' && m === 'GET') {
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const cat = url.searchParams.get('category') || '';
    const from = url.searchParams.get('from') || '0000-00-00';
    const to = url.searchParams.get('to') || '9999-12-31';
    const list = db.expenses.filter(x =>
      x.date >= from && x.date <= to && (!cat || x.category === cat) &&
      (!q || `${x.note} ${x.payment} ${x.category} ${x.source || ''}`.toLowerCase().includes(q)));
    return send(res, 200, { expenses: list.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)), total: num(sumBy(list)) });
  }

  // ----- SMS / wallet / bank message parser -----
  if (p === '/api/parse' && m === 'POST') {
    return send(res, 200, parseMessage(body.text || ''));
  }

  // ----- income -----
  if (p === '/api/incomes' && m === 'GET') return send(res, 200, { incomes: [...db.incomes].sort((a, b) => b.date.localeCompare(a.date)) });
  if (p === '/api/incomes' && m === 'POST') {
    const amount = num(body.amount);
    if (!(amount > 0)) return send(res, 400, { error: 'Amount must be greater than 0' });
    const i = { id: uid(), amount, date: body.date || today(), source: String(body.source || 'Salary').slice(0, 60), note: String(body.note || '').slice(0, 200) };
    db.incomes.push(i); save(); return send(res, 201, i);
  }
  const incDel = p.match(/^\/api\/incomes\/([\w-]+)$/);
  if (incDel && m === 'DELETE') { db.incomes = db.incomes.filter(x => x.id !== incDel[1]); save(); return send(res, 200, { ok: true }); }

  // ----- budgets (monthly limit per category, or 'all') -----
  if (p === '/api/budgets' && m === 'GET') return send(res, 200, { budgets: budgetStatus(today().slice(0, 7)) });
  if (p === '/api/budgets' && m === 'POST') {
    const amount = num(body.amount);
    const category = body.category || 'all';
    if (!(amount > 0)) return send(res, 400, { error: 'Limit must be greater than 0' });
    const existing = db.budgets.find(b => b.category === category);
    if (existing) existing.amount = amount; else db.budgets.push({ id: uid(), category, amount });
    save(); return send(res, 200, { budgets: budgetStatus(today().slice(0, 7)) });
  }
  const bDel = p.match(/^\/api\/budgets\/([\w-]+)$/);
  if (bDel && m === 'DELETE') { db.budgets = db.budgets.filter(b => b.id !== bDel[1]); save(); return send(res, 200, { budgets: budgetStatus(today().slice(0, 7)) }); }

  // ----- subscriptions (gym, internet, Netflix…) -----
  if (p === '/api/subscriptions' && m === 'GET') return send(res, 200, { subscriptions: db.subscriptions.map(subView) });
  if (p === '/api/subscriptions' && m === 'POST') {
    const amount = num(body.amount);
    if (!body.name || !(amount > 0)) return send(res, 400, { error: 'Name and amount are required' });
    if (!['monthly', 'quarterly', 'yearly'].includes(body.cycle)) return send(res, 400, { error: 'Invalid cycle' });
    const s = {
      id: uid(), name: String(body.name).slice(0, 60), amount,
      cycle: body.cycle, start: body.start || today(), end: body.end || null,
      category: CATEGORIES.some(c => c.id === body.category) ? body.category : 'bills',
      payment: body.payment || 'Bank', paidPeriods: []
    };
    db.subscriptions.push(s); save(); return send(res, 201, subView(s));
  }
  const sMatch = p.match(/^\/api\/subscriptions\/([\w-]+)(\/pay)?$/);
  if (sMatch) {
    const s = db.subscriptions.find(x => x.id === sMatch[1]);
    if (!s) return send(res, 404, { error: 'Subscription not found' });
    if (sMatch[2] && m === 'POST') {
      // Pay the next `count` unpaid billing periods; each becomes a real expense.
      const count = Math.max(1, Math.min(24, parseInt(body.count, 10) || 1));
      const due = duePeriods(s).filter(d => !s.paidPeriods.includes(d.key));
      if (!due.length) return send(res, 400, { error: 'Nothing due' });
      for (const d of due.slice(0, count)) {
        db.expenses.push({ id: uid(), amount: s.amount, date: d.date, category: s.category, payment: s.payment,
          note: `${s.name} (${d.label})`, receipt: null, source: 'subscription', createdAt: new Date().toISOString() });
        s.paidPeriods.push(d.key);
      }
      save(); return send(res, 200, subView(s));
    }
    if (!sMatch[2] && m === 'DELETE') { db.subscriptions = db.subscriptions.filter(x => x !== s); save(); return send(res, 200, { ok: true }); }
    if (!sMatch[2] && m === 'PUT') {
      if (body.end !== undefined) s.end = body.end || null;
      if (body.amount !== undefined) s.amount = num(body.amount);
      save(); return send(res, 200, subView(s));
    }
  }

  send(res, 404, { error: 'Unknown route' });
}

// ---------- subscription + budget + parser helpers ----------
const CYCLE_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1 + n, d));
  return x.toISOString().slice(0, 10);
}
// Billing periods that have started on or before today (and before end date).
function duePeriods(s) {
  const out = [];
  const step = CYCLE_MONTHS[s.cycle] || 1;
  const t = today();
  for (let i = 0; i < 600; i++) {
    const date = addMonths(s.start, i * step);
    if (date > t || (s.end && date > s.end)) break;
    const d = new Date(date + 'T00:00:00Z');
    const label = d.toLocaleString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    out.push({ key: date, date, label });
  }
  return out;
}
function subView(s) {
  const due = duePeriods(s);
  const unpaid = due.filter(d => !s.paidPeriods.includes(d.key));
  const step = CYCLE_MONTHS[s.cycle] || 1;
  const nextDate = addMonths(s.start, due.length * step);
  const active = !s.end || nextDate <= s.end || due.length === 0 || today() <= s.end;
  return { ...s, dueCount: unpaid.length, unpaid, nextDue: (s.end && nextDate > s.end) ? null : nextDate, owed: num(unpaid.length * s.amount), active };
}
function budgetStatus(month) {
  return db.budgets.map(b => {
    const spent = db.expenses.filter(x => x.date.startsWith(month) && (b.category === 'all' || x.category === b.category)).reduce((s, x) => s + x.amount, 0);
    const cat = CATEGORIES.find(c => c.id === b.category);
    return { ...b, label: cat ? cat.name : 'All spending', icon: cat ? cat.icon : '💰', spent: num(spent), percent: Math.min(100, Math.round((spent / b.amount) * 100)), over: spent > b.amount };
  });
}

// Parses bank / wallet SMS or notification text (eSewa, Khalti, Fonepay, IME Pay, bank SMS, …).
const WALLETS = ['eSewa', 'Khalti', 'Fonepay', 'IME Pay', 'ConnectIPS', 'NIC Asia', 'Nabil', 'NMB', 'Everest', 'Global IME', 'Himalayan', 'Prabhu', 'Siddhartha', 'Nepal Investment', 'Standard Chartered', 'Laxmi', 'Sanima', 'Machhapuchchhre', 'Kumari', 'Sunrise'];
const CAT_WORDS = [
  [/fuel|petrol|taxi|pathao|tootle|bus|ride|parking/i, 'transport'],
  [/grocer|bhatbhateni|mart|restaurant|cafe|momo|food|pizza|bakery|kfc|domino/i, 'food'],
  [/electric|nea|water|internet|wifi|ntc|ncell|telecom|tv|cable|gas/i, 'bills'],
  [/pharmacy|hospital|clinic|medic|health|dental/i, 'health'],
  [/daraz|mall|shop|store|fashion|clothes/i, 'shopping'],
  [/school|college|course|book|tuition|exam/i, 'education'],
  [/netflix|spotify|cinema|game|movie|youtube/i, 'entertainment'],
  [/rent|landlord|house|furniture/i, 'home']
];
function parseMessage(raw) {
  const text = String(raw).replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'Empty message' };
  const amt = text.match(/(?:rs\.?|npr|रू|रु)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i) || text.match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:rs|npr)\b/i);
  if (!amt) return { ok: false, reason: 'No amount found' };
  const amount = num(Number(amt[1].replace(/,/g, '')));
  const low = text.toLowerCase();
  const income = /\b(credited|received|deposit|cashback|refund|salary)\b|\bcr\b/.test(low) && !/\b(debited|paid|sent|payment|purchase|spent|withdrawn|transferred to)\b/.test(low);
  const expense = /\b(debited|paid|sent|payment|purchase|spent|withdrawn|transferred to|dr\b|txn|merchant)\b/.test(low);
  if (!income && !expense) return { ok: false, reason: 'Not a payment message' };
  const source = WALLETS.find(w => low.includes(w.toLowerCase())) || (low.includes('bank') ? 'Bank' : 'Other');
  const mm = text.match(/(?:to|at|merchant|paid to|sent to)\s+([A-Za-z0-9 &'.\-]{2,40}?)(?=\s+(?:on|via|ref|txn|avl|bal|from|at|rs|npr|\d{2}[\/-])|[.,]|$)/i);
  let merchant = mm ? mm[1].trim() : '';
  merchant = merchant.replace(/\s+(successful|success|completed|done|ok|approved)$/i, '');
  if (/^(your )?(account|a\/c|ac|wallet|bank)\b/i.test(merchant)) merchant = '';
  const cat = (CAT_WORDS.find(([re]) => re.test(text)) || [, 'other'])[1];
  const dm = text.match(/(\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/);
  return { ok: true, type: income ? 'income' : 'expense', amount, source, merchant, category: cat, date: dm && /^\d{4}/.test(dm[1]) ? dm[1] : today(), note: merchant ? `${source} · ${merchant}` : source };
}

// ---------- static files ----------
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/receipts/')) {
      const f = path.join(RECEIPTS, path.basename(url.pathname));
      return serveFile(res, f);
    }
    let file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    serveFile(res, file);
  } catch (err) {
    send(res, 500, { error: err.message || 'Server error' });
  }
}).listen(PORT, () => {
  console.log(`Kharcha Tracker running at http://localhost:${PORT}`);
  console.log('On Android (same Wi-Fi): open http://<your-PC-IP>:' + PORT + ' in Chrome and tap "Add to Home screen".');
});
