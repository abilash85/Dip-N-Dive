const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

export const num = (v) => Number(v) || 0;
export const round2 = (v) => Math.round(num(v) * 100) / 100;

/** ₹1,250 or ₹1,250.50 */
export function money(v, { sign = true, fixed = false } = {}) {
  const n = round2(v);
  const s = (fixed || !Number.isInteger(n) ? inr2 : inr).format(Math.abs(n));
  return (n < 0 ? '−' : '') + (sign ? '₹' : '') + s;
}

/** Plain digits for receipts: 1250.00 */
export const plain = (v) => round2(v).toFixed(2);

const pad = (n) => String(n).padStart(2, '0');

/** YYYY-MM-DD in the device's local time zone. */
export function dayKey(d = new Date()) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function dayStart(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = dayStart(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function time(d) {
  const x = new Date(d);
  const h = x.getHours();
  return `${h % 12 || 12}:${pad(x.getMinutes())} ${h < 12 ? 'am' : 'pm'}`;
}

export function date(d, withDay = false) {
  const x = new Date(d);
  return `${withDay ? DAYS[x.getDay()] + ', ' : ''}${pad(x.getDate())} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
}

export const dateTime = (d) => `${date(d)}, ${time(d)}`;

export function shortDay(key) {
  const d = dayStart(key);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function bytes(n) {
  if (!n) return '0 MB';
  return n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`;
}

export const billNo = (b) => `${b.device}-${b.seq}`;

export const ORDER_TYPES = { D: 'Dine-in', P: 'Parcel', H: 'Delivery' };
export const PAY_MODES = { C: 'Cash', U: 'UPI', K: 'Card' };
