import { useEffect, useMemo, useState } from 'preact/hooks';
import { app, isAdmin, toast } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { billsForDay, setVoided } from '../lib/bills.js';
import { errorText } from '../lib/api.js';
import { printBill, printKot, sendWhatsApp } from '../lib/print.js';
import { receiptHtml } from '../lib/receipt.js';
import { money, billNo, time, date, dayKey, addDays, ORDER_TYPES, PAY_MODES } from '../lib/format.js';
import { Icon } from '../components/Icon.jsx';
import { Modal, Segmented, Empty } from '../components/ui.jsx';

export function Bills() {
  const [day, setDay] = useState(dayKey());
  const [data, setData] = useState({ list: [], offline: false });
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [mode, setMode] = useState('all');
  const [open, setOpen] = useState(null);
  const pending = useStore(app, (s) => s.pending);

  const reload = () => {
    setLoading(true);
    billsForDay(day)
      .then(setData)
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => setLoading(false));
  };
  useEffect(reload, [day, pending]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.list.filter((b) => {
      if (mode !== 'all' && b.pay_mode !== mode) return false;
      if (!s) return true;
      return (
        billNo(b).toLowerCase().includes(s) ||
        String(b.seq) === s ||
        String(b.token) === s ||
        (b.phone || '').includes(s) ||
        (b.customer || '').toLowerCase().includes(s)
      );
    });
  }, [data, q, mode]);

  const sum = useMemo(() => {
    const live = data.list.filter((b) => !b.voided);
    const by = { C: 0, U: 0, K: 0 };
    for (const b of live) by[b.pay_mode] += b.total;
    return { n: live.length, total: live.reduce((s, b) => s + b.total, 0), by, voided: data.list.length - live.length };
  }, [data]);

  const today = dayKey();

  return (
    <div class="screen">
      <header class="screen-head">
        <div>
          <h1>Bills</h1>
          <p class="muted">{date(day, true)}{data.offline ? ' · offline copy' : ''}</p>
        </div>
        <div class="daypick">
          <button class="icon-btn" onClick={() => setDay(addDays(day, -1))} aria-label="Previous day">
            <Icon name="left" />
          </button>
          <input type="date" value={day} max={today} onChange={(e) => e.currentTarget.value && setDay(e.currentTarget.value)} />
          <button class="icon-btn" disabled={day >= today} onClick={() => setDay(addDays(day, 1))} aria-label="Next day">
            <Icon name="right" />
          </button>
        </div>
      </header>

      <div class="kpis kpis-sm">
        <div class="kpi">
          <span>Sales</span>
          <strong>{money(sum.total)}</strong>
        </div>
        <div class="kpi">
          <span>Bills</span>
          <strong>{sum.n}</strong>
        </div>
        <div class="kpi">
          <span>Cash</span>
          <strong>{money(sum.by.C)}</strong>
        </div>
        <div class="kpi">
          <span>UPI</span>
          <strong>{money(sum.by.U)}</strong>
        </div>
        <div class="kpi">
          <span>Card</span>
          <strong>{money(sum.by.K)}</strong>
        </div>
      </div>

      <div class="toolbar">
        <div class="search">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder="Bill no, token, phone or name"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
        </div>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[['all', 'All'], ['C', 'Cash'], ['U', 'UPI'], ['K', 'Card']]}
        />
      </div>

      {loading && !data.list.length ? (
        <p class="muted pad">Loading…</p>
      ) : !list.length ? (
        <Empty title={data.list.length ? 'No bills match' : 'No bills on this day'} />
      ) : (
        <div class="table-wrap">
          <table class="table bills-table">
            <thead>
              <tr>
                <th>Bill</th>
                <th class="hide-sm">Token</th>
                <th>Time</th>
                <th class="hide-sm">Items</th>
                <th class="hide-xs">Type</th>
                <th class="hide-xs">Paid</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id} class={b.voided ? 'voided' : ''} onClick={() => setOpen(b)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(b)}>
                  <td>
                    <b>{billNo(b)}</b>
                    {b._pending && <span class="tag tag-wait" title="Waiting to upload">●</span>}
                    {b.voided && <span class="tag tag-void">Void</span>}
                  </td>
                  <td class="hide-sm">{b.token}</td>
                  <td>{time(b.created_at)}</td>
                  <td class="hide-sm items-cell">{b.items.map((l) => `${l.q}× ${l.n}`).join(', ')}</td>
                  <td class="hide-xs">{ORDER_TYPES[b.order_type]}</td>
                  <td class="hide-xs">{PAY_MODES[b.pay_mode]}</td>
                  <td class="num">
                    <b>{money(b.total)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sum.voided > 0 && <p class="muted pad">{sum.voided} cancelled bill(s) are not counted in totals.</p>}

      {open && (
        <BillDetail
          bill={open}
          onClose={() => setOpen(null)}
          onChanged={(b) => {
            setOpen(b);
            reload();
          }}
        />
      )}
    </div>
  );
}

function BillDetail({ bill, onClose, onChanged }) {
  const settings = useStore(app, (s) => s.settings);
  const [phone, setPhone] = useState(bill.phone || '');
  const [busy, setBusy] = useState(false);
  const admin = isAdmin();

  const toggleVoid = async () => {
    const v = !bill.voided;
    if (v && !confirm(`Cancel bill ${billNo(bill)}? It will be excluded from sales.`)) return;
    setBusy(true);
    try {
      await setVoided(bill, v);
      toast(v ? 'Bill cancelled' : 'Bill restored');
      onChanged({ ...bill, voided: v });
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Bill ${billNo(bill)}`} onClose={onClose} class="bill-detail">
      <div class="paper-preview" dangerouslySetInnerHTML={{ __html: receiptHtml(bill, settings) }} />
      <div class="detail-actions">
        <div class="done-grid">
          <button class="btn" onClick={() => printBill(bill, { kot: false })}>
            <Icon name="print" /> Reprint
          </button>
          <button class="btn" onClick={() => printKot(bill)}>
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
          <button class="btn btn-wa" onClick={() => sendWhatsApp(bill, phone)}>
            <Icon name="chat" /> WhatsApp
          </button>
        </div>
        {admin && (
          <button class={`btn ${bill.voided ? '' : 'btn-danger'}`} disabled={busy} onClick={toggleVoid}>
            <Icon name={bill.voided ? 'undo' : 'x'} />
            {bill.voided ? 'Restore bill' : 'Cancel bill'}
          </button>
        )}
      </div>
    </Modal>
  );
}
