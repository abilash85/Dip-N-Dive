import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { flyToCart, glide, reduced, useIndicator, useTween } from '../lib/motion.js';
import { useBackLayer } from '../lib/back.js';
import { app } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { load, save } from '../lib/local.js';
import {
  cart, held, addItem, setQty, toggleAddon, setOrderType, setDiscount, clearCart,
  totals, unitPrice, lineFee, holdCart, resumeHeld, dropHeld,
} from '../lib/cart.js';
import { createBill, peekToken } from '../lib/bills.js';
import { printBill, sendWhatsApp } from '../lib/print.js';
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
  const [sheetClosing, setSheetClosing] = useState(false);
  const closeSheet = () => {
    if (!sheet || sheetClosing) return;
    if (reduced()) return setSheet(false);
    setSheetClosing(true);
    setTimeout(() => {
      setSheet(false);
      setSheetClosing(false);
    }, 240);
  };
  const [checkout, setCheckout] = useState(false);
  const c = useStore(cart);
  const settings = useStore(app, (s) => s.settings);
  const t = totals(c, settings);

  // Phone back button closes the order sheet instead of the app.
  useBackLayer(sheet && !sheetClosing, closeSheet);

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
    <div class={`pos ${sheet ? 'sheet-open' : ''} ${sheetClosing ? 'sheet-closing' : ''}`}>
      <Catalog disabled={checkout} />
      <CartPanel t={t} onCharge={() => setCheckout(true)} onClose={closeSheet} />
      {c.lines.length > 0 && <CartBar t={t} onOpen={() => setSheet(true)} />}
      {checkout && (
        <Checkout
          t={t}
          onClose={(done) => {
            setCheckout(false);
            if (done) closeSheet();
          }}
        />
      )}
    </div>
  );
}

function CartBar({ t, onOpen }) {
  const total = useTween(t.total);
  return (
    <button class="cartbar" onClick={onOpen}>
      <span class="cartbar-count" key={t.count}>
        {t.count}
      </span>
      <span class="cartbar-label">View order</span>
      <strong class="cartbar-total">{money(Math.round(total))}</strong>
      <Icon name="right" />
    </button>
  );
}

// ------------------------------------------------------------------ catalog
// One continuous list of every category. Scrolling moves the highlighted
// category along with you; tapping a category glides the list to it.
function Catalog({ disabled }) {
  const { categories, items } = useStore(app, (s) => ({ categories: s.categories, items: s.items }));
  const lines = useStore(cart, (s) => s.lines);
  const [q, setQ] = useState('');
  const searchRef = useRef();
  const wrapRef = useRef();
  const navRef = useRef();
  const searching = q.trim() !== '';

  const groups = useMemo(() => {
    const byCat = new Map();
    for (const it of items) {
      if (!byCat.has(it.category_id)) byCat.set(it.category_id, []);
      byCat.get(it.category_id).push(it);
    }
    return categories.filter((c) => c.active && byCat.has(c.id)).map((c) => ({ cat: c, items: byCat.get(c.id) }));
  }, [categories, items]);
  const sellable = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const shown = useMemo(() => (searching ? searchItems(sellable, q) : []), [searching, q, sellable]);

  const [spy, setSpy] = useState(() => load('dnd.lastCat'));
  const activeCat = groups.some((g) => g.cat.id === spy) ? spy : groups[0]?.cat.id;

  const counts = useMemo(() => {
    const m = new Map();
    for (const l of lines) {
      m.set(l.i, (m.get(l.i) || 0) + l.q);
      m.set(`${l.i}|${l.variant}`, (m.get(`${l.i}|${l.variant}`) || 0) + l.q);
    }
    return m;
  }, [lines]);

  // While a tap-to-category glide runs, the scroll position must not fight the tap.
  const lock = useRef(false);
  const stopGlide = useRef(() => {});

  const sectionTop = (id) => {
    const sec = wrapRef.current?.querySelector(`[data-cat="${id}"]`);
    return sec ? sec.offsetTop - 2 : null;
  };

  const goTo = (id, instant = false) => {
    const wrap = wrapRef.current;
    const top = sectionTop(id);
    if (!wrap || top == null) return;
    stopGlide.current();
    if (instant) {
      wrap.scrollTop = top;
      return;
    }
    lock.current = true;
    stopGlide.current = glide(wrap, top, { done: () => (lock.current = false) });
  };

  const pickCat = (id) => {
    setSpy(id);
    save('dnd.lastCat', id);
    if (searching) {
      setQ('');
      pendingJump.current = id; // jump once the full list is back
    } else goTo(id);
  };

  // Work out which category is under the top third of the list.
  const onScroll = () => {
    if (lock.current || searching) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    let id = groups[0]?.cat.id;
    if (wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 4) {
      id = groups[groups.length - 1]?.cat.id;
    } else {
      const line = wrap.scrollTop + wrap.clientHeight / 3;
      for (const sec of wrap.querySelectorAll('[data-cat]')) {
        if (sec.offsetTop <= line) id = Number(sec.dataset.cat);
        else break;
      }
    }
    if (id != null && id !== spy) {
      setSpy(id);
      save('dnd.lastCat', id);
    }
  };
  const ticking = useRef(false);
  const onScrollThrottled = () => {
    if (ticking.current) return;
    ticking.current = true;
    requestAnimationFrame(() => {
      ticking.current = false;
      onScroll();
    });
  };
  // A finger or wheel on the list always wins over a running glide.
  const takeOver = () => {
    if (!lock.current) return;
    stopGlide.current();
    lock.current = false;
  };

  // Open on the category used last, and come back to it after a search.
  const pendingJump = useRef(activeCat);
  useLayoutEffect(() => {
    if (searching || pendingJump.current == null || !groups.length) return;
    const id = pendingJump.current;
    pendingJump.current = null;
    goTo(id, id === activeCat && !lock.current);
  }, [searching, groups.length]);
  useEffect(() => {
    if (!searching) return;
    pendingJump.current = activeCat;
    wrapRef.current && (wrapRef.current.scrollTop = 0);
  }, [searching]);

  // Keep the highlighted category visible in the category bar.
  useEffect(() => {
    const nav = navRef.current;
    const btn = nav?.querySelector('button.on');
    if (!nav || !btn) return;
    if (nav.scrollWidth > nav.clientWidth + 1) {
      glide(nav, btn.offsetLeft - (nav.clientWidth - btn.offsetWidth) / 2, { axis: 'x', ms: 380 });
    } else if (nav.scrollHeight > nav.clientHeight + 1) {
      glide(nav, btn.offsetTop - (nav.clientHeight - btn.offsetHeight) / 2, { axis: 'y', ms: 380 });
    }
  }, [activeCat, searching]);

  const indicator = useIndicator(navRef, 'button.on', [activeCat, searching, groups.length]);

  // Tiles fade up as their category scrolls into view.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const secs = wrap.querySelectorAll('.sec:not(.in)');
    if (reduced() || typeof IntersectionObserver !== 'function') {
      secs.forEach((s) => s.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }
      },
      { root: wrap, rootMargin: '0px 0px -8% 0px' },
    );
    secs.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [groups, searching]);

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
        const v = first.variants?.[0];
        addItem(first, v);
        flyToCart(wrapRef.current?.querySelector(`[data-item="${first.id}"]`), cart.get().last);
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
      <nav class={`cats ${searching ? 'searching' : ''}`} aria-label="Categories" ref={navRef}>
        <i class="cats-ind" style={indicator} aria-hidden="true" />
        {groups.map(({ cat: c }) => (
          <button
            key={c.id}
            class={!searching && c.id === activeCat ? 'on' : ''}
            aria-current={!searching && c.id === activeCat ? 'true' : undefined}
            onClick={() => pickCat(c.id)}
          >
            {c.name}
          </button>
        ))}
      </nav>
      <div
        class="grid-wrap"
        ref={wrapRef}
        onScroll={onScrollThrottled}
        onWheel={takeOver}
        onTouchStart={takeOver}
        onPointerDown={takeOver}
      >
        {!groups.length && <Empty title="No menu yet">Run the menu seed in Supabase, or add items under Menu.</Empty>}
        {searching ? (
          <div class="search-results" key="search">
            <p class="grid-note">{shown.length ? `${shown.length} match${shown.length === 1 ? '' : 'es'} · Enter adds the first` : 'No items match'}</p>
            <div class="grid sec in">
              {shown.map((it, i) => (
                <Tile key={it.id} item={it} counts={counts} i={i} />
              ))}
            </div>
          </div>
        ) : (
          groups.map(({ cat, items: list }) => (
            <section class="sec" data-cat={cat.id} key={cat.id} aria-label={cat.name}>
              <h3 class="sec-title">
                <span>{cat.name}</span>
                <small>{list.length}</small>
              </h3>
              <div class="grid">
                {list.map((it, i) => (
                  <Tile key={it.id} item={it} counts={counts} i={i} />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </section>
  );
}

function Tile({ item, counts, i = 0 }) {
  const n = counts.get(item.id) || 0;
  const off = !item.available;
  const style = { '--i': Math.min(i, 14) };
  const add = (e, v) => {
    addItem(item, v);
    flyToCart(e.currentTarget, cart.get().last);
  };
  if (item.variants?.length) {
    return (
      <div class={`tile tile-var ${off ? 'off' : ''} ${n ? 'has' : ''}`} style={style} data-item={item.id}>
        <div class="tile-name">
          <Diet d={item.diet} />
          <span>{item.name}</span>
          {off && <em class="soldout">Sold out</em>}
        </div>
        <div class="tile-vars">
          {item.variants.map((v) => {
            const vn = counts.get(`${item.id}|${v.n}`) || 0;
            return (
              <button key={v.n} disabled={off} onClick={(e) => add(e, v)}>
                <span>{v.n}</span>
                <b>{money(v.p)}</b>
                {vn > 0 && (
                  <i class="badge" key={vn}>
                    {vn}
                  </i>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <button class={`tile ${off ? 'off' : ''} ${n ? 'has' : ''}`} style={style} data-item={item.id} disabled={off} onClick={(e) => add(e)}>
      <span class="tile-name">
        <Diet d={item.diet} />
        <span>{item.name}</span>
      </span>
      <span class="tile-foot">
        <b>{money(item.price)}</b>
        {off && <em class="soldout">Sold out</em>}
      </span>
      {n > 0 && (
        <i class="badge" key={n}>
          {n}
        </i>
      )}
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
          <strong key={token}>{token}</strong>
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
          <CartLine key={l.key} line={l} addons={addonsByCat.get(l.c) || []} diet={dietById.get(l.i)} fresh={c.last === l.key} feeLabel={c.type === 'H' ? 'delivery' : c.type === 'P' ? 'parcel' : ''} />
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
              <dt>
                {c.type === 'H' ? 'Delivery charges' : 'Parcel charges'}
                {t.minApplied && <span class="muted"> · minimum</span>}
              </dt>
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
          <Rolling value={t.total} />
        </button>
      </div>
      {showHeld && <HeldOrders onClose={() => setShowHeld(false)} />}
    </aside>
  );
}

function Rolling({ value }) {
  const v = useTween(value);
  return <strong>{money(Math.round(v))}</strong>;
}

function CartLine({ line, addons, diet, fresh, feeLabel }) {
  const unit = unitPrice(line);
  const [leaving, setLeaving] = useState(false);
  const qty = (q) => {
    if (q > 0 || reduced()) return setQty(line.key, q);
    // Let the row slide away before it is removed.
    setLeaving(true);
    setTimeout(() => setQty(line.key, 0), 220);
  };
  return (
    <div class={`line ${fresh ? 'fresh' : ''} ${leaving ? 'leaving' : ''}`} data-key={line.key}>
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
          {feeLabel && lineFee(line) > 0 && (
            <span class="line-fee">
              +{money(lineFee(line))} {feeLabel}
            </span>
          )}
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
        <button onClick={() => qty(line.q - 1)} aria-label={`One less ${line.name}`}>
          <Icon name={line.q === 1 ? 'trash' : 'minus'} size={16} />
        </button>
        <input
          inputMode="numeric"
          value={line.q}
          aria-label="Quantity"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const v = parseInt(e.currentTarget.value, 10);
            if (Number.isFinite(v) && v >= 0 && v < 1000) qty(v);
            else e.currentTarget.value = line.q;
          }}
        />
        <button onClick={() => qty(line.q + 1)} aria-label={`One more ${line.name}`}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      <div class="line-amt">
        <span key={unit * line.q}>{money(unit * line.q)}</span>
      </div>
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
      b = createBill(order, t, mode);
    } catch (e) {
      saving.current = false;
      alert(e.message);
      return;
    }
    clearCart();
    // Print / WhatsApp must run inside the tap. Then straight back to a new order.
    if (action === 'print') printBill(b);
    if (action === 'whatsapp') sendWhatsApp(b, phone);
    onClose(true);
  };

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
          <Rolling value={t.total} />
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
