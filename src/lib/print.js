import { app, toast } from './app.js';
import { receiptHtml, kotHtml, escposBill, escposKot, whatsappUrl } from './receipt.js';

function browserPrint(html, paper) {
  const root = document.getElementById('print-root');
  root.className = `paper-${paper}`;
  root.innerHTML = html;
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  // Let the browser lay out the receipt before the dialog opens.
  requestAnimationFrame(() => {
    try {
      window.print();
    } catch {
      toast('Printing is not available in this browser', 'error');
    }
    setTimeout(done, 1500);
  });
}

function rawbt(data) {
  // RawBT (free Android app) accepts raw ESC/POS through an intent URL.
  const b64 = btoa(data);
  window.location.href = `intent:base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}

export function printBill(bill, { kot } = {}) {
  const { settings, device } = app.get();
  const withKot = kot ?? device.kotWithBill;
  if (device.printer === 'rawbt') {
    rawbt(escposBill(bill, settings, device.paper) + (withKot ? escposKot(bill, device.paper) : ''));
  } else {
    browserPrint(receiptHtml(bill, settings) + (withKot ? kotHtml(bill) : ''), device.paper);
  }
}

export function printKot(bill) {
  const { device } = app.get();
  if (device.printer === 'rawbt') rawbt(escposKot(bill, device.paper));
  else browserPrint(kotHtml(bill), device.paper);
}

export function sendWhatsApp(bill, phone) {
  const { settings } = app.get();
  // Must run inside the click handler so the popup is not blocked.
  const url = whatsappUrl(bill, settings, phone);
  const w = window.open(url, '_blank');
  if (w) w.opener = null;
  else window.location.href = url;
}

export function testPrint() {
  const now = new Date().toISOString();
  printBill(
    {
      device: app.get().device.code,
      seq: 0,
      token: 0,
      created_at: now,
      order_type: 'D',
      items: [
        { n: 'Test item', q: 1, p: 100 },
        { n: 'Chicken Burger', q: 2, p: 130, a: 'Cheese slice' },
      ],
      subtotal: 360,
      discount: 0,
      charges: 0,
      tax: 0,
      total: 360,
      pay_mode: 'C',
    },
    { kot: false },
  );
}
