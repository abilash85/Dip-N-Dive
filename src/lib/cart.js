import { createStore } from './store.js';
import { load, save } from './local.js';
import { num, round2 } from './format.js';

const empty = () => ({ lines: [], type: 'D', discount: null, customer: '', phone: '' });

// The open order survives a refresh, a crash or the phone dying mid-order.
export const cart = createStore({ ...empty(), ...load('dnd.cart', {}) });
let saveTimer;
cart.subscribe((s) => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save('dnd.cart', s), 150);
});
// Flush immediately if the tab is closed or the phone locks mid-order.
const flush = () => {
  clearTimeout(saveTimer);
  save('dnd.cart', cart.get());
};
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());

const lineKey = (itemId, variant, addons) => `${itemId}|${variant || ''}|${[...addons].sort().join(',')}`;

export function addItem(item, variant) {
  const key = lineKey(item.id, variant?.n, []);
  const { lines } = cart.get();
  const found = lines.find((l) => l.key === key);
  if (found) {
    cart.set({ lines: lines.map((l) => (l === found ? { ...l, q: l.q + 1 } : l)), last: key });
    return;
  }
  cart.set({
    last: key,
    lines: [
      ...lines,
      {
        key,
        i: item.id,
        c: item.category_id,
        name: item.name,
        variant: variant?.n || '',
        base: variant ? num(variant.p) : num(item.price),
        addons: [], // [{ n, p }]
        q: 1,
        df: deliveryFee(item), // charge per unit on Parcel and Delivery orders
      },
    ],
  });
}

export function setQty(key, q) {
  const lines = cart.get().lines;
  cart.set({
    lines: q <= 0 ? lines.filter((l) => l.key !== key) : lines.map((l) => (l.key === key ? { ...l, q } : l)),
  });
}

export function toggleAddon(key, addon) {
  const lines = cart.get().lines;
  const line = lines.find((l) => l.key === key);
  if (!line) return;
  const has = line.addons.some((a) => a.n === addon.n);
  const addons = has ? line.addons.filter((a) => a.n !== addon.n) : [...line.addons, addon];
  const nextKey = lineKey(line.i, line.variant, addons.map((a) => a.n));
  const twin = lines.find((l) => l.key === nextKey);
  if (twin) {
    // Same item with the same add-ons already exists — merge the quantities.
    cart.set({ lines: lines.filter((l) => l !== line).map((l) => (l === twin ? { ...l, q: l.q + line.q } : l)) });
  } else {
    cart.set({ lines: lines.map((l) => (l === line ? { ...l, addons, key: nextKey } : l)) });
  }
}

export const setOrderType = (type) => cart.set({ type });
export const setDiscount = (discount) => cart.set({ discount });
export const clearCart = () => cart.set({ ...empty(), last: null });

/** Delivery charge for one unit of an item: ₹10 unless the item says otherwise. */
export const deliveryFee = (item) => (item?.delivery_fee == null || item.delivery_fee === '' ? 10 : num(item.delivery_fee));
export const lineFee = (l) => (l.df == null ? 10 : num(l.df));

export const lineName = (l) => (l.variant ? `${l.name} (${l.variant})` : l.name);
export const unitPrice = (l) => l.base + l.addons.reduce((s, a) => s + num(a.p), 0);

export function totals(state, settings) {
  const { lines, type, discount } = state;
  const subtotal = round2(lines.reduce((s, l) => s + l.q * unitPrice(l), 0));
  const count = lines.reduce((s, l) => s + l.q, 0);
  let charges = 0;
  let minApplied = false;
  if (lines.length && type !== 'D') {
    // Parcel and Delivery: each item's charge for every unit (₹10, Paanai ₹50…).
    charges = lines.reduce((s, l) => s + l.q * lineFee(l), 0);
    // Delivery has a minimum for the whole order (₹50 by default).
    const min = type === 'H' ? num(settings.delivery_min ?? 50) : 0;
    if (charges < min) {
      charges = min;
      minApplied = true;
    }
    // Optional fixed amount per order from Settings (usually 0).
    charges += num(type === 'P' ? settings.parcel_charge : settings.delivery_charge);
  }
  let disc = 0;
  if (discount && num(discount.value) > 0) {
    disc =
      discount.kind === 'pct'
        ? round2((subtotal * Math.min(num(discount.value), 100)) / 100)
        : Math.min(num(discount.value), subtotal);
  }
  const rate = num(settings.tax_rate);
  const tax = rate > 0 ? round2(((subtotal - disc + charges) * rate) / 100) : 0;
  const raw = subtotal - disc + charges + tax;
  const total = Math.max(0, Math.round(raw));
  return { subtotal, count, charges: round2(charges), minApplied, discount: round2(disc), tax, total, roundOff: round2(total - raw) };
}

// ---- Held orders (park a table's order, start another) ----
export const held = createStore({ list: load('dnd.held', []) });
held.subscribe((s) => save('dnd.held', s.list));

export function holdCart(label) {
  const c = cart.get();
  if (!c.lines.length) return false;
  held.set({ list: [...held.get().list, { ...c, id: Date.now(), label: label || '', at: Date.now() }] });
  clearCart();
  return true;
}

export function resumeHeld(id) {
  const list = held.get().list;
  const h = list.find((x) => x.id === id);
  if (!h) return;
  const current = cart.get();
  const rest = list.filter((x) => x.id !== id);
  // If something is already in the cart, park it in place of the one we resume.
  if (current.lines.length) rest.push({ ...current, id: Date.now(), label: '', at: Date.now() });
  held.set({ list: rest });
  const { id: _i, label: _l, at: _a, ...order } = h;
  cart.set({ ...empty(), ...order });
}

export const dropHeld = (id) => held.set({ list: held.get().list.filter((x) => x.id !== id) });
