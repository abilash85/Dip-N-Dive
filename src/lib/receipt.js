// Receipt rendering in three flavours:
//   - HTML  → browser print (laptop / tablet / phone print services)
//   - ESC/POS bytes → RawBT, the free Android app for Bluetooth thermal printers
//   - Plain text → WhatsApp click-to-chat (wa.me), no API keys needed
import { billNo, date, time, plain, money, ORDER_TYPES, PAY_MODES, num, round2 } from './format.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const itemCount = (b) => b.items.reduce((s, l) => s + num(l.q), 0);
const items = (b) => { const n = itemCount(b); return `${n} item${n === 1 ? '' : 's'}`; };

export function roundOff(b) {
  return round2(num(b.total) - (num(b.subtotal) - num(b.discount) + num(b.charges) + num(b.tax)));
}

function chargesLabel(b) {
  return b.order_type === 'H' ? 'Packing & delivery' : 'Parcel charges';
}

// ---------------------------------------------------------------- HTML
export function receiptHtml(b, s) {
  const rows = b.items
    .map(
      (l) => `<tr><td class="n">${esc(l.n)}${l.a ? `<small>+ ${esc(l.a)}</small>` : ''}</td>
      <td class="q">${num(l.q)}</td><td class="a">${plain(num(l.q) * num(l.p))}</td></tr>`,
    )
    .join('');
  const line = (label, value, cls = '') => `<div class="rc-row ${cls}"><span>${label}</span><span>${value}</span></div>`;
  const ro = roundOff(b);
  return `<section class="rc">
  <div class="rc-name">${esc(s.name)}</div>
  ${s.tagline ? `<div class="rc-c">${esc(s.tagline)}</div>` : ''}
  ${s.address ? `<div class="rc-c">${esc(s.address)}</div>` : ''}
  ${s.phone ? `<div class="rc-c">Ph: ${esc(s.phone)}</div>` : ''}
  ${s.gstin ? `<div class="rc-c">GSTIN: ${esc(s.gstin)}</div>` : ''}
  ${b.voided ? '<div class="rc-void">CANCELLED</div>' : ''}
  <div class="rc-hr"></div>
  ${line(`Bill: <b>${esc(billNo(b))}</b>`, esc(ORDER_TYPES[b.order_type] || ''))}
  ${line(date(b.created_at), time(b.created_at))}
  ${b.customer ? line('Customer', esc(b.customer)) : ''}
  <div class="rc-token">TOKEN ${b.token ?? ''}</div>
  <div class="rc-hr"></div>
  <table class="rc-items"><thead><tr><th class="n">Item</th><th class="q">Qty</th><th class="a">Amt</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="rc-hr"></div>
  ${line(`Subtotal (${items(b)})`, plain(b.subtotal))}
  ${num(b.discount) ? line('Discount', '-' + plain(b.discount)) : ''}
  ${num(b.charges) ? line(chargesLabel(b), plain(b.charges)) : ''}
  ${num(b.tax) ? line(`Tax${s.tax_rate ? ` (${num(s.tax_rate)}%)` : ''}`, plain(b.tax)) : ''}
  ${ro ? line('Round off', plain(ro)) : ''}
  <div class="rc-hr"></div>
  ${line('TOTAL', 'Rs ' + plain(b.total), 'rc-total')}
  <div class="rc-hr"></div>
  ${line('Paid by', PAY_MODES[b.pay_mode] || '')}
  ${s.footer ? `<div class="rc-c rc-foot">${esc(s.footer)}</div>` : ''}
  ${s.instagram ? `<div class="rc-c">Instagram ${esc(s.instagram)}</div>` : ''}
</section>`;
}

export function kotHtml(b) {
  const rows = b.items
    .map((l) => `<tr><td class="q">${num(l.q)} x</td><td class="n">${esc(l.n)}${l.a ? `<small>+ ${esc(l.a)}</small>` : ''}</td></tr>`)
    .join('');
  return `<section class="rc kot">
  <div class="rc-c">KITCHEN ORDER</div>
  <div class="rc-token">TOKEN ${b.token ?? ''}</div>
  <div class="rc-row"><span><b>${esc(ORDER_TYPES[b.order_type] || '')}</b></span><span>${time(b.created_at)}</span></div>
  <div class="rc-row"><span>Bill ${esc(billNo(b))}</span><span>${items(b)}</span></div>
  ${b.customer ? `<div class="rc-row"><span>${esc(b.customer)}</span><span></span></div>` : ''}
  <div class="rc-hr"></div>
  <table class="rc-items">${rows}</table>
  <div class="rc-hr"></div>
</section>`;
}

// ---------------------------------------------------------------- Plain text helpers
const ascii = (s) =>
  String(s ?? '')
    .replace(/₹/g, 'Rs')
    .replace(/[·•]/g, '-')
    .replace(/[×]/g, 'x')
    .replace(/[−–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\n]/g, '');

function wrap(text, width) {
  const words = ascii(text).split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w.slice(0, width);
    else if (cur.length + 1 + w.length <= width) cur += ' ' + w;
    else {
      out.push(cur);
      cur = w.slice(0, width);
    }
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

const center = (s, w) => {
  const t = ascii(s).slice(0, w);
  return ' '.repeat(Math.max(0, Math.floor((w - t.length) / 2))) + t;
};
const lr = (l, r, w) => {
  l = ascii(l);
  r = ascii(r);
  const gap = w - l.length - r.length;
  return gap >= 1 ? l + ' '.repeat(gap) + r : l.slice(0, Math.max(0, w - r.length - 1)) + ' ' + r;
};

// ---------------------------------------------------------------- ESC/POS (RawBT)
const ESC = '\x1b';
const GS = '\x1d';
const INIT = ESC + '@';
const CENTER = ESC + 'a\x01';
const LEFT = ESC + 'a\x00';
const BOLD = ESC + 'E\x01';
const UNBOLD = ESC + 'E\x00';
const BIG = GS + '!\x11';
const NORMAL = GS + '!\x00';
const FEED_CUT = '\n\n\n' + GS + 'V\x41\x03';

export function escposBill(b, s, paper = '58') {
  const W = paper === '80' ? 48 : 32;
  const hr = '-'.repeat(W);
  const qW = 4;
  const aW = paper === '80' ? 11 : 9;
  const nW = W - qW - aW;
  let o = INIT + CENTER + BOLD + BIG + ascii(s.name).slice(0, W / 2) + '\n' + NORMAL + UNBOLD;
  for (const t of [s.tagline, s.address, s.phone && `Ph: ${s.phone}`, s.gstin && `GSTIN: ${s.gstin}`]) {
    if (t) o += ascii(t).slice(0, W) + '\n';
  }
  if (b.voided) o += BOLD + '*** CANCELLED ***\n' + UNBOLD;
  o += LEFT + hr + '\n';
  o += lr(`Bill: ${billNo(b)}`, ORDER_TYPES[b.order_type] || '', W) + '\n';
  o += lr(date(b.created_at), time(b.created_at), W) + '\n';
  if (b.customer) o += lr('Customer', b.customer, W) + '\n';
  o += CENTER + BOLD + BIG + `TOKEN ${b.token ?? ''}` + '\n' + NORMAL + UNBOLD + LEFT;
  o += hr + '\n';
  o += 'Item'.padEnd(nW) + 'Qty'.padStart(qW) + 'Amt'.padStart(aW) + '\n';
  for (const l of b.items) {
    const lines = wrap(l.n, nW - 1);
    o += lines[0].padEnd(nW) + String(num(l.q)).padStart(qW) + plain(num(l.q) * num(l.p)).padStart(aW) + '\n';
    for (const extra of lines.slice(1)) o += extra + '\n';
    if (l.a) for (const a of wrap(`+ ${l.a}`, nW - 1)) o += ' ' + a + '\n';
  }
  o += hr + '\n';
  o += lr(`Subtotal (${items(b)})`, plain(b.subtotal), W) + '\n';
  if (num(b.discount)) o += lr('Discount', '-' + plain(b.discount), W) + '\n';
  if (num(b.charges)) o += lr(chargesLabel(b), plain(b.charges), W) + '\n';
  if (num(b.tax)) o += lr('Tax', plain(b.tax), W) + '\n';
  const ro = roundOff(b);
  if (ro) o += lr('Round off', plain(ro), W) + '\n';
  o += hr + '\n';
  o += BOLD + GS + '!\x01' + lr('TOTAL', 'Rs ' + plain(b.total), W) + '\n' + NORMAL + UNBOLD;
  o += hr + '\n';
  o += lr('Paid by', PAY_MODES[b.pay_mode] || '', W) + '\n';
  o += CENTER;
  if (s.footer) o += '\n' + wrap(s.footer, W).join('\n') + '\n';
  if (s.instagram) o += ascii(`Instagram ${s.instagram}`).slice(0, W) + '\n';
  return o + LEFT + FEED_CUT;
}

export function escposKot(b, paper = '58') {
  const W = paper === '80' ? 48 : 32;
  let o = INIT + CENTER + 'KITCHEN ORDER\n' + BOLD + BIG + `TOKEN ${b.token ?? ''}\n` + NORMAL + UNBOLD + LEFT;
  o += lr(ORDER_TYPES[b.order_type] || '', time(b.created_at), W) + '\n';
  o += lr(`Bill ${billNo(b)}`, `${items(b)}`, W) + '\n';
  if (b.customer) o += ascii(b.customer).slice(0, W) + '\n';
  o += '-'.repeat(W) + '\n' + BOLD;
  for (const l of b.items) {
    const lines = wrap(l.n, W - 5);
    o += (String(num(l.q)) + ' x').padEnd(5) + lines[0] + '\n';
    for (const extra of lines.slice(1)) o += '     ' + extra + '\n';
    if (l.a) o += '     + ' + ascii(l.a).slice(0, W - 7) + '\n';
  }
  return o + UNBOLD + '-'.repeat(W) + '\n' + FEED_CUT;
}

// ---------------------------------------------------------------- WhatsApp text
export function whatsappText(b, s) {
  const L = [];
  L.push(`*${s.name}*${s.address ? ` · ${s.address}` : ''}`);
  L.push(`Bill *${billNo(b)}* · Token *${b.token ?? ''}*`);
  L.push(`${date(b.created_at)}, ${time(b.created_at)} · ${ORDER_TYPES[b.order_type] || ''}`);
  if (b.voided) L.push('_This bill was cancelled._');
  L.push('');
  for (const l of b.items) {
    L.push(`${num(l.q)} x ${l.n}${l.a ? ` (+ ${l.a})` : ''} — ${money(num(l.q) * num(l.p))}`);
  }
  L.push('');
  L.push(`Subtotal: ${money(b.subtotal)}`);
  if (num(b.discount)) L.push(`Discount: −${money(b.discount)}`);
  if (num(b.charges)) L.push(`${chargesLabel(b)}: ${money(b.charges)}`);
  if (num(b.tax)) L.push(`Tax: ${money(b.tax)}`);
  const ro = roundOff(b);
  if (ro) L.push(`Round off: ${money(ro)}`);
  L.push(`*Total: ${money(b.total)}* (${PAY_MODES[b.pay_mode] || ''})`);
  L.push('');
  if (s.footer) L.push(s.footer);
  if (s.instagram) L.push(`Follow us on Instagram: ${s.instagram}`);
  if (s.phone) L.push(`Order: ${s.phone}`);
  return L.join('\n');
}

/** Normalises an Indian mobile number to wa.me format (country code + number, digits only). */
export function waNumber(phone, cc = '91') {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = cc + d;
  return d;
}

export function whatsappUrl(b, s, phone) {
  const n = waNumber(phone ?? b.phone, s.country_code || '91');
  return `https://wa.me/${n}?text=${encodeURIComponent(whatsappText(b, s))}`;
}
