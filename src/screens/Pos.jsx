import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { app } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { load, save } from '../lib/local.js';
import {
  cart, held, addItem, setQty, toggleAddon, setOrderType, setDiscount, clearCart,
  totals, unitPrice, holdCart, resumeHeld, dropHeld,
} from '../lib/cart.js';
import { createBill, peekToken } from '../lib/bills.js';
import { printBill, printKot, sendWhatsApp } from '../lib/print.js';
import { money, billNo, num, time, PAY_MODES, ORDER_TYPES } from '../lib/format.js';
import { Icon, Diet } from '../components/Icon.jsx';
import { Modal, Segmented, Empty } from '../components/ui.jsx';
// Bundled (not lazy-loaded) so the QR still works right after a new deploy.
import qrcode from 'qrcode-generator';

// ------------------------------------------------------------------ search
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

function searchItems(items, query) {
  const q = norm(query);
  if (!q) return [];
  const terms = q.split(' ');
  const scored = [];
  for (const it of items) {
    const name = norm(it.name);
    const words = name.split(' ');
    const initials = words.map((w) => w[0]).join('');
    let score = 0;
    if (name.startsWith(q)) score = 100;
    else if (terms.every((t) => words.some((w) => w.startsWith(t)))) score = 80;
    else if (terms.every((t) => name.includes(t))) score = 60;
    else if (q.length >= 2 && !q.includes(' ') && initials.startsWith(q)) score = 50;
    if (score) scored.push([score - name.length / 100, it]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 48).map((x) => x[1]);
}

// ------------------------------------------------------------------ screen
export function Pos() {
  const [sheet, setSheet] = useState(false); // phone: cart open
  const [checkout, setCheckout] = useState(false);
  const c = useStore(cart);
  const settings = useStore(app, (s) => s.settings);
  const t = totals(c, settings);

  useEffect(() => {
    const onKey = (e) => {
      if (checkout) return;
      if (e.key === 'F9' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
        e.preventDefault();
        if (cart.get().lines.length) setCheckout(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [checkout]);

  return (
    <div class={`pos ${sheet ? 'sheet-open' : ''}`}>
      <Catalog disabled={checkout} />
      <CartPanel t={t} onCharge={() => setCheckout(true)} onClose={() => setSheet(false)} />
      {c.lines.length > 0 && (
        <button class="cartbar" onClick={() => setSheet(true)}>
          <span class="cartbar-count">{t.count}</span>
          <span class="cartbar-label">View order</span>
          <strong class="cartbar-total">{money(t.total)}</strong>
          <Icon name="right" />
        </button>
      )}
      {checkout && (
        <Checkout
          t={t}
          onClose={(done) => {
            setCheckout(false);
            if (done) setSheet(false);
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ catalog
function Catalog({ disabled }) {
  const { categories, items } = useStore(app, (s) => ({ categories: s.categories, items: s.items }));
  const lines = useStore(cart, (s) => s.lines);
  const cats = useMemo(() => categories.filter((c) => c.active), [categories]);
  const [cat, setCat] = useState(() => load('dnd.lastCat'));
  const [q, setQ] = useState('');
  const searchRef = useRef();

  const activeCat = cats.some((c) => c.id === cat) ? cat : cats[0]?.id;
  const sellable = useMemo(() => {
    const ok = new Set(cats.map((c) => c.id));
    return items.filter((i) => ok.has(i.category_id));
  }, [items, cats]);
  const shown = useMemo(
    () => (q.trim() ? searchItems(sellable, q) : sellable.filter((i) => i.category_id === activeCat)),
    [q, sellable, activeCat],
  );
  const counts = useMemo(() => {
    const m = new Map();
    for (const l of lines) {
      m.set(l.i, (m.get(l.i) || 0) + l.q);
      m.set(`${l.i}|${l.variant}`, (m.get(`${l.i}|${l.variant}`) || 0) + l.q);
    }
    return m;
  }, [lines]);

  const pickCat = (id) => {
    setCat(id);
    setQ('');
    save('dnd.lastCat', id);
  };

  // Type anywhere to search (laptop keyboards).
  useEffect(() => {
    const onKey = (e) => {
      if (disabled || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('.overlay')) return;
      if (e.key === '/' || (e.key.length === 1 && /[a-z0-9]/i.test(e.key))) {
        if (e.key === '/') e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [disabled]);

  const onSearchKey = (e) => {
    if (e.key === 'Escape') {
      setQ('');
      e.currentTarget.blur();
    } else if (e.key === 'Enter') {
      const first = shown.find((i) => i.available);
      if (first) {
        addItem(first, first.variants?.[0]);
        setQ('');
      }
    }
  };

  return (
    <section class="catalog">
      <div class="catalog-head">
        <div class="search">
          <Icon name="search" size={18} />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search items  ( / )"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            onKeyDown={onSearchKey}
            enterKeyHint="done"
            autocomplete="off"
            aria-label="Search menu"
          />
          {q && (
            <button class="icon-btn" onClick={() => setQ('')} aria-label="Clear search">
              <Icon name="x" size={16} />
            </button>
          )}
        </div>
      </div>
      <nav class="cats" aria-label="Categories">
        {cats.map((c) => (
          <button key={c.id} class={!q && c.id === activeCat ? 'on' : ''} onClick={() => pickCat(c.id)}>
            {c.name}
          </button>
        ))}
      </nav>
      <div class="grid-wrap">
        {q && <p class="grid-note">{shown.length ? `${shown.length} match${shown.length === 1 ? '' : 'es'} · Enter adds the first` : 'No items match'}</p>}
        {!cats.length && <Empty title="No menu yet">Run the menu seed in Supabase, or add items under Menu.</Empty>}
        <div class="grid">
          {shown.map((it) => (
            <Tile key={it.id} item={it} counts={counts} />
          ))}
        </div>
      </div>
    </section>
  );
}

function Tile({ item, counts }) {
  const n = counts.get(item.id) || 0;
  const off = !item.available;
  if (item.variants?.length) {
    return (
      <div class={`tile tile-var ${off ? 'off' : ''} ${n ? 'has' : ''}`}>
        <div class="tile-name">
          <Diet d={item.diet} />
          <span>{item.name}</span>
          {off && <em class="soldout">Sold out</em>}
        </div>
        <div class="tile-vars">
          {item.variants.map((v) => {
            const vn = counts.get(`${item.id}|${v.n}`) || 0;
            return (
              <button key={v.n} disabled={off} onClick={() => addItem(item, v)}>
                <span>{v.n}</span>
                <b>{money(v.p)}</b>
                {vn > 0 && <i class="badge">{vn}</i>}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <button class={`tile ${off ? 'off' : ''} ${n ? 'has' : ''}`} disabled={off} onClick={() => addItem(item)}>
      <span class="tile-name">
        <Diet d={item.diet} />
        <span>{item.name}</span>
      </span>
      <span class="tile-foot">
        <b>{money(item.price)}</b>
        {off && <em class="soldout">Sold out</em>}
      </span>
      {n > 0 && <i class="badge">{n}</i>}
    </button>
  );
}

// ------------------------------------------------------------------ cart
function CartPanel({ t, onCharge, onClose }) {
  const c = useStore(cart);
  const heldList = useStore(held, (s) => s.list);
  const { categories, items } = useStore(app, (s) => ({ categories: s.categories, items: s.items }));
  const [showHeld, setShowHeld] = useState(false);
  const pendingCount = useStore(app, (s) => s.pending);
  const counterRev = useStore(app, (s) => s.counterRev);
  const code = useStore(app, (s) => s.device.code);
  const token = useMemo(() => peekToken(), [c.lines.length === 0, pendingCount, counterRev, code]);
  const addonsByCat = useMemo(() => new Map(categories.map((x) => [x.id, x.addons || []])), [categories]);
  const dietById = useMemo(() => new Map(items.map((x) => [x.id, x.diet])), [items]);
  const listRef = useRef();

  // Keep the newest line in view.
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-key="${CSS.escape(c.last || '')}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [c.last, c.lines.length]);

  return (
    <aside class="cart" aria-label="Current order">
      <div class="cart-head">
        <button class="icon-btn cart-close" onClick={onClose} aria-label="Back to menu">
          <Icon name="left" size={22} />
        </button>
        <div class="cart-token">
          <span>Token</span>
          <strong>{token}</strong>
        </div>
        <div class="cart-actions">
          <button
            class="btn btn-quiet btn-sm"
            onClick={() => setShowHeld(true)}
            disabled={!heldList.length && !c.lines.length}
            title="Hold this order and start another"
          >
            <Icon name="pause" size={16} />
            Hold{heldList.length ? <i class="pill">{heldList.length}</i> : null}
          </button>
          <button
            class="icon-btn"
            disabled={!c.lines.length}
            onClick={() => confirm('Clear this order?') && clearCart()}
            aria-label="Clear order"
            title="Clear order"
          >
            <Icon name="trash" size={18} />
          </button>
        </div>
      </div>
      <Segmented
        class="cart-type"
        value={c.type}
        onChange={setOrderType}
        options={[['D', 'Dine-in'], ['P', 'Parcel'], ['H', 'Delivery']]}
      />

      <div class="cart-lines" ref={listRef}>
        {!c.lines.length && (
          <div class="cart-empty">
            <Icon name="cart" size={28} stroke={1.4} />
            <p>Tap items to start an order.</p>
            <p class="kbd-hint">
              Keyboard: type to search, <kbd>Enter</kbd> adds, <kbd>F9</kbd> charges.
            </p>
          </div>
        )}
        {c.lines.map((l) => (
          <CartLine key={l.key} line={l} addons={addonsByCat.get(l.c) || []} diet={dietById.get(l.i)} fresh={c.last === l.key} />
        ))}
      </div>

      <div class="cart-foot">
        <dl class="sums">
          <div>
            <dt>Subtotal · {t.count} item{t.count === 1 ? '' : 's'}</dt>
            <dd>{money(t.subtotal)}</dd>
          </div>
          {t.charges > 0 && (
            <div>
              <dt>{c.type === 'H' ? 'Packing & delivery' : 'Parcel charges'}</dt>
              <dd>{money(t.charges)}</dd>
            </div>
          )}
          <DiscountRow discount={c.discount} amount={t.discount} disabled={!c.lines.length} />
          {t.tax > 0 && (
            <div>
              <dt>Tax</dt>
              <dd>{money(t.tax)}</dd>
            </div>
          )}
          {t.roundOff !== 0 && (
            <div class="muted">
              <dt>Round off</dt>
              <dd>{money(t.roundOff)}</dd>
            </div>
          )}
        </dl>
        <button class="btn btn-primary btn-charge" disabled={!c.lines.length} onClick={onCharge}>
          <span>Charge</span>
          <strong>{money(t.total)}</strong>
        </button>
      </div>
      {showHeld && <HeldOrders onClose={() => setShowHeld(false)} />}
    </aside>
  );
}

function CartLine({ line, addons, diet, fresh }) {
  const unit = unitPrice(line);
  return (
    <div class={`line ${fresh ? 'fresh' : ''}`} data-key={line.key}>
      <div class="line-main">
        <div class="line-name">
          <Diet d={diet} />
          <span>
            {line.name}
            {line.variant && <em> · {line.variant}</em>}
          </span>
        </div>
        <div class="line-sub">
          <span class="line-each">{money(unit)}</span>
          {addons.map((a) => {
            const on = line.addons.some((x) => x.n === a.n);
            return (
              <button key={a.n} class={`chip ${on ? 'on' : ''}`} onClick={() => toggleAddon(line.key, a)}>
                {on ? <Icon name="check" size={12} stroke={2.4} /> : '+'} {a.n} {money(a.p)}
              </button>
            );
          })}
        </div>
      </div>
      <div class="stepper">
        <button onClick={() => setQty(line.key, line.q - 1)} aria-label={`One less ${line.name}`}>
          <Icon name={line.q === 1 ? 'trash' : 'minus'} size={16} />
        </button>
        <input
          inputMode="numeric"
          value={line.q}
          aria-label="Quantity"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const v = parseInt(e.currentTarget.value, 10);
            if (Number.isFinite(v) && v >= 0 && v < 1000) setQty(line.key, v);
            else e.currentTarget.value = line.q;
          }}
        />
        <button onClick={() => setQty(line.key, line.q + 1)} aria-label={`One more ${line.name}`}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      <div class="line-amt">{money(unit * line.q)}</div>
    </div>
  );
}

function DiscountRow({ discount, amount, disabled }) {
  const [open, setOpen] = useState(false);
  if (!open && !discount) {
    return (
      <div>
        <dt>
          <button class="link" disabled={disabled} onClick={() => setOpen(true)}>
            + Discount
          </button>
        </dt>
        <dd />
      </div>
    );
  }
  const d = discount || { kind: 'amt', value: '' };
  return (
    <div class="disc">
      <dt>
        <span>Discount</span>
        <Segmented
          size="xs"
          value={d.kind}
          onChange={(kind) => setDiscount({ ...d, kind })}
          options={[['amt', '₹'], ['pct', '%']]}
        />
        <input
          class="disc-input"
          inputMode="decimal"
          value={d.value}
          placeholder="0"
          ref={(el) => open && !discount && el?.focus()}
          onInput={(e) => setDiscount({ ...d, value: e.currentTarget.value.replace(/[^\d.]/g, '') })}
          aria-label="Discount value"
        />
        <button
          class="icon-btn"
          aria-label="Remove discount"
          onClick={() => {
            setDiscount(null);
            setOpen(false);
          }}
        >
          <Icon name="x" size={14} />
        </button>
      </dt>
      <dd>{amount ? '−' + money(amount) : money(0)}</dd>
    </div>
  );
}

function HeldOrders({ onClose }) {
  const list = useStore(held, (s) => s.list);
  const c = useStore(cart);
  const settings = useStore(app, (s) => s.settings);
  const [label, setLabel] = useState('');
  return (
    <Modal title="Held orders" onClose={onClose}>
      {c.lines.length > 0 && (
        <form
          class="hold-form"
          onSubmit={(e) => {
            e.preventDefault();
            holdCart(label.trim());
            onClose();
          }}
        >
          <input
            data-autofocus
            placeholder="Name or table (optional)"
            value={label}
            onInput={(e) => setLabel(e.currentTarget.value)}
          />
          <button class="btn btn-primary">Hold current order</button>
        </form>
      )}
      {!list.length && <Empty title="Nothing on hold">Held orders stay on this device until you resume them.</Empty>}
      <ul class="held">
        {list.map((h) => {
          const tt = totals(h, settings);
          return (
            <li key={h.id}>
              <div>
                <strong>{h.label || `Order from ${time(h.at)}`}</strong>
                <span class="muted">
                  {tt.count} item{tt.count === 1 ? '' : 's'} · {ORDER_TYPES[h.type]} · {time(h.at)}
                </span>
              </div>
              <b>{money(tt.total)}</b>
              <button
                class="btn btn-sm"
                onClick={() => {
                  resumeHeld(h.id);
                  onClose();
                }}
              >
                Resume
              </button>
              <button class="icon-btn" aria-label="Discard" onClick={() => confirm('Discard this held order?') && dropHeld(h.id)}>
                <Icon name="trash" size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

// ------------------------------------------------------------------ checkout
function cashSuggestions(total) {
  const s = new Set([total]);
  for (const step of [50, 100, 500]) s.add(Math.ceil(total / step) * step);
  if (total < 2000) s.add(2000);
  return [...s].filter((v) => v >= total).sort((a, b) => a - b).slice(0, 5);
}

function Checkout({ t, onClose }) {
  const c = useStore(cart);
  const settings = useStore(app, (s) => s.settings);
  const [mode, setMode] = useState(() => load('dnd.lastPay', 'C'));
  const [received, setReceived] = useState('');
  const [bill, setBill] = useState(null);
  const [phone, setPhone] = useState(c.phone || '');
  const [customer, setCustomer] = useState(c.customer || '');
  const saving = useRef(false);

  const change = mode === 'C' && num(received) >= t.total ? num(received) - t.total : 0;

  const finish = (action) => {
    // A double tap must never create two bills.
    if (saving.current || !cart.get().lines.length) return;
    saving.current = true;
    save('dnd.lastPay', mode);
    const order = { ...cart.get(), phone, customer };
    let b;
    try {
      b = createBill(order, t, mode, { _received: mode === 'C' ? num(received) : 0 });
    } catch (e) {
      saving.current = false;
      alert(e.message);
      return;
    }
    clearCart();
    setBill(b);
    if (action === 'print') printBill(b);
    if (action === 'whatsapp') sendWhatsApp(b, phone);
  };

  if (bill) return <Done bill={bill} phone={phone} setPhone={setPhone} onClose={() => onClose(true)} />;

  return (
    <Modal title="Payment" onClose={() => onClose(false)} class="checkout">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          finish('print');
        }}
      >
        <div class="pay-total">
          <span>{ORDER_TYPES[c.type]} · {t.count} item{t.count === 1 ? '' : 's'}</span>
          <strong>{money(t.total)}</strong>
        </div>

        <Segmented
          size="lg"
          value={mode}
          onChange={setMode}
          options={[['C', 'Cash'], ['U', 'UPI'], ['K', 'Card']]}
        />

        {mode === 'C' && (
          <div class="cash">
            <label class="field">
              <span class="field-label">Cash received</span>
              <input
                inputMode="numeric"
                placeholder={String(t.total)}
                value={received}
                onInput={(e) => setReceived(e.currentTarget.value.replace(/[^\d.]/g, ''))}
              />
            </label>
            <div class="quick">
              {cashSuggestions(t.total).map((v) => (
                <button type="button" key={v} class={num(received) === v ? 'on' : ''} onClick={() => setReceived(String(v))}>
                  {v === t.total ? 'Exact' : money(v)}
                </button>
              ))}
            </div>
            <div class={`change ${change ? 'show' : ''}`}>
              <span>Return change</span>
              <strong>{money(change)}</strong>
            </div>
          </div>
        )}

        {mode === 'U' && <UpiBox amount={t.total} settings={settings} />}

        <div class="cust">
          <label class="field phone-field">
            <span class="field-label">Customer WhatsApp</span>
            <div class="phone-input">
              <span>+{settings.country_code || '91'}</span>
              <input
                type="tel"
                inputMode="tel"
                autocomplete="off"
                placeholder="10-digit mobile"
                value={phone}
                maxLength={14}
                onInput={(e) => setPhone(e.currentTarget.value.replace(/[^\d]/g, ''))}
              />
            </div>
          </label>
          <label class="field">
            <span class="field-label">Name (optional)</span>
            <input value={customer} onInput={(e) => setCustomer(e.currentTarget.value)} autocomplete="off" />
          </label>
        </div>

        <div class="pay-actions">
          <button class="btn btn-primary btn-lg" type="submit" data-autofocus>
            <Icon name="print" />
            Save &amp; print
          </button>
          <button class="btn btn-wa btn-lg" type="button" onClick={() => finish('whatsapp')}>
            <Icon name="chat" />
            Save &amp; WhatsApp
          </button>
          <button class="btn btn-ghost" type="button" onClick={() => finish('none')}>
            Save without printing
          </button>
        </div>
      </form>
    </Modal>
  );
}

function UpiBox({ amount, settings }) {
  const [svg, setSvg] = useState('');
  const upi = (settings.upi_id || '').trim();
  const url = upi
    ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(settings.name || '')}&am=${amount}&cu=INR`
    : '';
  useEffect(() => {
    if (!url) return;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    setSvg(qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }));
  }, [url]);
  if (!upi) {
    return <p class="note">Add the shop's UPI ID in Settings to show a scan-to-pay QR with the amount filled in.</p>;
  }
  return (
    <div class="upi">
      <div class="qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <div>
        <p class="upi-amt">{money(amount)}</p>
        <p class="muted">Ask the customer to scan with any UPI app.</p>
        <p class="upi-id">{upi}</p>
      </div>
    </div>
  );
}

function Done({ bill, phone, setPhone, onClose }) {
  const settings = useStore(app, (s) => s.settings);
  const received = bill._received || 0;
  return (
    <Modal onClose={onClose} class="done">
      <div class="done-head">
        <div class="done-check">
          <Icon name="check" size={26} stroke={2.6} />
        </div>
        <div>
          <p class="muted">Bill {billNo(bill)} saved · {PAY_MODES[bill.pay_mode]}</p>
          <p class="done-total">{money(bill.total)}</p>
        </div>
        <div class="done-token">
          <span>Token</span>
          <strong>{bill.token}</strong>
        </div>
      </div>
      {received > bill.total && (
        <div class="change show">
          <span>Return change</span>
          <strong>{money(received - bill.total)}</strong>
        </div>
      )}
      <div class="done-grid">
        <button class="btn btn-lg" onClick={() => printBill(bill, { kot: false })}>
          <Icon name="print" /> Print bill
        </button>
        <button class="btn btn-lg" onClick={() => printKot(bill)}>
          <Icon name="kot" /> Kitchen ticket
        </button>
      </div>
      <div class="wa-row">
        <div class="phone-input">
          <span>+{settings.country_code || '91'}</span>
          <input
            type="tel"
            inputMode="tel"
            placeholder="Customer mobile"
            value={phone}
            onInput={(e) => setPhone(e.currentTarget.value.replace(/[^\d]/g, ''))}
          />
        </div>
        <button class="btn btn-wa btn-lg" onClick={() => sendWhatsApp(bill, phone)}>
          <Icon name="chat" /> WhatsApp
        </button>
      </div>
      <button class="btn btn-primary btn-lg btn-block" onClick={onClose} data-autofocus>
        New order
      </button>
    </Modal>
  );
}
