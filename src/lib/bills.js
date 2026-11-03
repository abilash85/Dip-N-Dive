import { app } from './app.js';
import { load, save, uuid } from './local.js';
import { rest, rpc, getSession, errorText } from './api.js';
import { lineName, unitPrice } from './cart.js';
import { dayKey, dayStart, addDays } from './format.js';

const OUTBOX = 'dnd.outbox';
const RECENT = 'dnd.recent';
const RECENT_MAX = 150;

const counterKey = () => `dnd.counter.${app.get().device.code}`;

function nextNumbers() {
  const today = dayKey();
  const c = load(counterKey(), { seq: 0, day: today, token: 0 });
  if (c.day !== today) {
    c.day = today;
    c.token = 0;
  }
  c.seq += 1;
  c.token += 1;
  save(counterKey(), c);
  return { seq: c.seq, token: c.token };
}

/** Peek at the token the next bill will get (for the cart header). */
export function peekToken() {
  const c = load(counterKey(), { day: '', token: 0 });
  return c.day === dayKey() ? c.token + 1 : 1;
}

/**
 * Bring the local counters up to what the server has seen for this device,
 * so a reinstalled app or cleared browser never re-uses bill numbers.
 */
export async function syncCounters() {
  const code = encodeURIComponent(app.get().device.code);
  const from = dayStart(dayKey()).toISOString();
  const [last, todays] = await Promise.all([
    rest(`bills?select=seq&device=eq.${code}&order=seq.desc&limit=1`),
    rest(`bills?select=token&device=eq.${code}&created_at=gte.${from}&order=token.desc&limit=1`),
  ]);
  const today = dayKey();
  const c = load(counterKey(), { seq: 0, day: today, token: 0 });
  if (c.day !== today) {
    c.day = today;
    c.token = 0;
  }
  c.seq = Math.max(c.seq, last?.[0]?.seq || 0);
  c.token = Math.max(c.token, todays?.[0]?.token || 0);
  save(counterKey(), c);
  app.set({ counterRev: (app.get().counterRev || 0) + 1 });
}

/** Creates the bill locally (instant, works offline) and queues it for upload. */
export function createBill(cartState, t, payMode, extra = {}) {
  const { seq, token } = nextNumbers();
  const bill = {
    id: uuid(),
    device: app.get().device.code,
    seq,
    token,
    created_at: new Date().toISOString(),
    order_type: cartState.type,
    items: cartState.lines.map((l) => {
      const row = { i: l.i, c: l.c, n: lineName(l), q: l.q, p: unitPrice(l) };
      if (l.addons.length) row.a = l.addons.map((a) => a.n).join(', ');
      return row;
    }),
    subtotal: t.subtotal,
    discount: t.discount,
    charges: t.charges,
    tax: t.tax,
    total: t.total,
    pay_mode: payMode,
    customer: (cartState.customer || '').trim() || null,
    phone: (cartState.phone || '').replace(/\D/g, '') || null,
    voided: false,
  };
  const box = [...load(OUTBOX, []), bill];
  if (!save(OUTBOX, box)) {
    // Device storage is full: drop the reprint cache (never unsent bills) and retry.
    save(RECENT, null);
    if (!save(OUTBOX, box)) {
      throw new Error('This device has no storage space left, so the bill could not be saved. Free up space or connect to the internet to upload waiting bills.');
    }
  }
  remember({ ...bill, ...extra });
  app.set({ pending: load(OUTBOX, []).length });
  setTimeout(syncNow, 50);
  return { ...bill, ...extra };
}

function remember(bill) {
  const list = load(RECENT, []).filter((b) => b.id !== bill.id);
  list.unshift(bill);
  save(RECENT, list.slice(0, RECENT_MAX));
}

/** Drop this device's copies of bills that the server has already deleted. */
function pruneRecent() {
  const days = Math.max(7, Number(app.get().settings.keep_days) || 7);
  const cutoff = Date.now() - (days + 1) * 86400000;
  const list = load(RECENT, []);
  const kept = list.filter((b) => new Date(b.created_at).getTime() >= cutoff);
  if (kept.length !== list.length) save(RECENT, kept);
}

export const recentBills = () => load(RECENT, []);
export const pendingIds = () => new Set(load(OUTBOX, []).map((b) => b.id));

const toRow = ({ id, device, seq, token, created_at, order_type, items, subtotal, discount, charges, tax, total, pay_mode, customer, phone, voided }) => ({
  id, device, seq, token, created_at, order_type, items, subtotal, discount, charges, tax, total, pay_mode, customer, phone, voided,
});

function dropFromOutbox(ids) {
  const set = new Set(ids);
  save(OUTBOX, load(OUTBOX, []).filter((b) => !set.has(b.id)));
}

const post = (rows) =>
  rest('bills?on_conflict=id', {
    method: 'POST',
    body: rows,
    prefer: 'resolution=ignore-duplicates,return=minimal',
  });

let syncing = false;
export async function syncNow() {
  if (syncing || !getSession()) return;
  const box = load(OUTBOX, []);
  if (!box.length) {
    app.set({ pending: 0, syncError: '' });
    return;
  }
  syncing = true;
  let error = '';
  try {
    await post(box.map(toRow));
    dropFromOutbox(box.map((b) => b.id));
  } catch (e) {
    if (e.offline) error = '';
    else if (box.length > 1 && e.status !== 401) {
      // One bad bill must not hold the rest hostage: send them one by one.
      for (const b of box) {
        try {
          await post([toRow(b)]);
          dropFromOutbox([b.id]);
        } catch (e2) {
          if (e2.offline) break;
          error = describeSyncError(e2, b);
        }
      }
    } else error = describeSyncError(e, box[0]);
  } finally {
    syncing = false;
    app.set({ pending: load(OUTBOX, []).length, syncError: error });
  }
}

function describeSyncError(e, bill) {
  if (e.code === '23505') {
    return `Bill ${bill.device}-${bill.seq} clashes with another device using counter code "${bill.device}". Give each device its own code in Settings.`;
  }
  return `Could not upload bill ${bill.device}-${bill.seq}: ${errorText(e)}`;
}

/** Bills for one day: server copy merged with anything still waiting to upload. */
export async function billsForDay(key) {
  const from = dayStart(key).toISOString();
  const to = dayStart(addDays(key, 1)).toISOString();
  const local = [...load(OUTBOX, [])].filter((b) => dayKey(b.created_at) === key);
  let server = [];
  let offline = false;
  try {
    server = await rest(`bills?select=*&created_at=gte.${from}&created_at=lt.${to}&order=created_at.desc&limit=2000`);
  } catch (e) {
    if (!e.offline) throw e;
    offline = true;
    server = recentBills().filter((b) => dayKey(b.created_at) === key);
  }
  const byId = new Map();
  for (const b of server) byId.set(b.id, normalise(b));
  for (const b of local) byId.set(b.id, { ...normalise(b), _pending: true });
  const list = [...byId.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return { list, offline };
}

const NUMS = ['subtotal', 'discount', 'charges', 'tax', 'total'];
function normalise(b) {
  const x = { ...b };
  for (const k of NUMS) x[k] = Number(x[k]) || 0;
  return x;
}

export async function setVoided(bill, voided) {
  const box = load(OUTBOX, []);
  if (box.some((b) => b.id === bill.id)) {
    save(OUTBOX, box.map((b) => (b.id === bill.id ? { ...b, voided } : b)));
  } else {
    await rest(`bills?id=eq.${bill.id}`, { method: 'PATCH', body: { voided }, prefer: 'return=minimal' });
  }
  const recent = load(RECENT, []);
  save(RECENT, recent.map((b) => (b.id === bill.id ? { ...b, voided } : b)));
  setTimeout(syncNow, 50);
}

/** Once a day: fold old bills into daily totals so the database stays small. */
export async function dailyMaintenance() {
  const today = dayKey();
  if (load('dnd.maint') === today) return;
  pruneRecent();
  try {
    await rpc('maintain');
    save('dnd.maint', today);
  } catch {
    /* try again next launch */
  }
}

let loopStarted = false;
export function startSyncLoop() {
  app.set({ pending: load(OUTBOX, []).length });
  syncNow();
  if (loopStarted) return;
  loopStarted = true;
  window.addEventListener('online', () => setTimeout(syncNow, 500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow();
  });
  setInterval(() => {
    if (load(OUTBOX, []).length) syncNow();
  }, 30_000);
}

export const pendingCount = () => load(OUTBOX, []).length;
