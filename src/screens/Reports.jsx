import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc, errorText } from '../lib/api.js';
import { toast } from '../lib/app.js';
import { money, num, dayKey, addDays, shortDay, date } from '../lib/format.js';
import { Icon } from '../components/Icon.jsx';
import { Segmented, Empty } from '../components/ui.jsx';

// Earliest date "All time" asks for. Daily totals are kept forever, so this
// simply means "from the very first sale".
const BEGINNING = '2020-01-01';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym, withYear) => {
  const [y, m] = ym.split('-').map(Number);
  return withYear ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
};
const nextMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

function presetRange(p) {
  const today = dayKey();
  const d = new Date();
  switch (p) {
    case 'yesterday':
      return [addDays(today, -1), addDays(today, -1)];
    case '7d':
      return [addDays(today, -6), today];
    case 'month':
      return [dayKey(new Date(d.getFullYear(), d.getMonth(), 1)), today];
    case 'lastmonth':
      return [dayKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)), dayKey(new Date(d.getFullYear(), d.getMonth(), 0))];
    case 'year':
      return [dayKey(new Date(d.getFullYear(), 0, 1)), today];
    case 'lastyear':
      return [dayKey(new Date(d.getFullYear() - 1, 0, 1)), dayKey(new Date(d.getFullYear() - 1, 11, 31))];
    case 'all':
      return [BEGINNING, today];
    default:
      return [today, today];
  }
}

const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;

export function Reports() {
  const [preset, setPreset] = useState('today');
  const [range, setRange] = useState(presetRange('today'));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sortBy, setSortBy] = useState('a');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    rpc('sales_report', { p_from: range[0], p_to: range[1] })
      .then((r) => alive && setData(r))
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range[0], range[1]]);

  const pick = (p) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p));
  };

  const t = data?.totals || {};
  const items = useMemo(() => {
    const list = [...(data?.items || [])].sort((a, b) => num(b[sortBy]) - num(a[sortBy]));
    return showAll ? list : list.slice(0, 15);
  }, [data, sortBy, showAll]);

  const avg = num(t.bills) ? num(t.total) / num(t.bills) : 0;
  const multiDay = range[0] !== range[1];
  // "All time" starts at the first day that actually has sales.
  const firstDay = (data?.daily || []).reduce((m, d) => (!m || d.d < m ? d.d : m), '');
  const from = preset === 'all' && firstDay ? firstDay : range[0];
  const spanDays = Math.round((new Date(range[1]) - new Date(from)) / 86400000) + 1;
  // Year / all-time views always get month-by-month records; long custom ranges too.
  const byMonth = ['year', 'lastyear', 'all'].includes(preset) || spanDays > 62;
  const byDay = multiDay && spanDays <= 92;

  // Month-by-month records: the numbers that are kept forever.
  const monthly = useMemo(() => {
    if (!data || !byMonth) return [];
    const map = new Map();
    for (const d of data.daily || []) {
      const k = d.d.slice(0, 7);
      const m = map.get(k) || { bills: 0, total: 0, days: 0 };
      m.bills += num(d.n);
      m.total += num(d.t);
      m.days += num(d.n) ? 1 : 0;
      map.set(k, m);
    }
    const start = from.slice(0, 7);
    const end = range[1].slice(0, 7);
    const years = start.slice(0, 4) !== end.slice(0, 4);
    const out = [];
    for (let k = start; k <= end && out.length < 240; k = nextMonth(k)) {
      const m = map.get(k) || { bills: 0, total: 0, days: 0 };
      out.push({ key: k, label: monthName(k, years), name: monthName(k, true), value: m.total, bills: m.bills, days: m.days, sub: `${m.bills} bills` });
    }
    return out;
  }, [data, byMonth, from]);

  // Fill gaps so quiet days show as empty bars instead of disappearing.
  const daily = useMemo(() => {
    if (!data || !byDay) return [];
    const map = new Map((data.daily || []).map((d) => [d.d, d]));
    const out = [];
    for (let k = from; k <= range[1] && out.length < 400; k = addDays(k, 1)) {
      const d = map.get(k);
      out.push({ key: k, label: shortDay(k), value: num(d?.t), sub: `${d?.n || 0} bills` });
    }
    return out;
  }, [data, byDay, from]);

  const hours = useMemo(() => {
    const hs = data?.hours || [];
    if (!hs.length) return [];
    const lo = Math.min(...hs.map((h) => h.h));
    const hi = Math.max(...hs.map((h) => h.h));
    const map = new Map(hs.map((h) => [h.h, h]));
    const out = [];
    for (let h = lo; h <= hi; h++) {
      const x = map.get(h);
      out.push({ key: h, label: hourLabel(h), value: num(x?.t), sub: `${x?.n || 0} bills` });
    }
    return out;
  }, [data]);

  const exportCsv = () => {
    const rows = [['Item', 'Qty', 'Amount']];
    for (const i of data.items) rows.push([i.n, num(i.q), num(i.a)]);
    rows.push([]);
    if (monthly.length) {
      rows.push([]);
      rows.push(['Month', 'Bills', 'Sales', 'Average bill', 'Days open']);
      for (const m of monthly) rows.push([m.name, m.bills, m.value, m.bills ? Math.round(m.value / m.bills) : 0, m.days]);
    }
    rows.push([]);
    rows.push(['Date', 'Bills', 'Sales']);
    for (const d of [...data.daily].sort((a, b) => (a.d < b.d ? -1 : 1))) rows.push([d.d, d.n, num(d.t)]);
    const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `dipndive-sales-${from}_to_${range[1]}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div class="screen">
      <header class="screen-head">
        <div>
          <h1>Reports</h1>
          <p class="muted">
            {preset === 'all' ? (firstDay ? `All time · since ${date(firstDay)}` : 'All time') : range[0] === range[1] ? date(range[0], true) : `${date(range[0])} – ${date(range[1])}`}
            {loading ? ' · loading…' : ''}
          </p>
        </div>
        <button class="btn btn-sm" disabled={!data?.items?.length} onClick={exportCsv}>
          <Icon name="download" size={16} /> Export CSV
        </button>
      </header>

      <div class="toolbar">
        <Segmented
          class="seg-scroll"
          value={preset}
          onChange={pick}
          options={[
            ['today', 'Today'],
            ['yesterday', 'Yesterday'],
            ['7d', '7 days'],
            ['month', 'This month'],
            ['lastmonth', 'Last month'],
            ['year', 'This year'],
            ['lastyear', 'Last year'],
            ['all', 'All time'],
            ['custom', 'Custom'],
          ]}
        />
        {preset === 'custom' && (
          <div class="range">
            <input type="date" value={range[0]} max={range[1]} onChange={(e) => e.currentTarget.value && setRange([e.currentTarget.value, range[1]])} />
            <span>to</span>
            <input type="date" value={range[1]} min={range[0]} max={dayKey()} onChange={(e) => e.currentTarget.value && setRange([range[0], e.currentTarget.value])} />
          </div>
        )}
      </div>

      <div class="kpis">
        <div class="kpi kpi-hero">
          <span>Net sales</span>
          <strong>{money(t.total)}</strong>
        </div>
        <div class="kpi">
          <span>Bills</span>
          <strong>{num(t.bills)}</strong>
        </div>
        <div class="kpi">
          <span>Average bill</span>
          <strong>{money(Math.round(avg))}</strong>
        </div>
        <div class="kpi">
          <span>Discounts given</span>
          <strong>{money(t.discount)}</strong>
        </div>
      </div>

      {data && !num(t.bills) ? (
        <Empty title="No sales in this period" />
      ) : (
        <div class="report-grid">
          {monthly.length > 0 && (
            <section class="card card-full">
              <h2>Sales by month</h2>
              {monthly.length > 1 && <Bars data={monthly} />}
              <table class="table month-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th class="num">Bills</th>
                    <th class="num">Sales</th>
                    <th class="num hide-xs">Avg bill</th>
                    <th class="num hide-xs">Days open</th>
                  </tr>
                </thead>
                <tbody>
                  {[...monthly].reverse().map((m) => (
                    <tr key={m.key} class={m.bills ? '' : 'muted'}>
                      <td>{m.name}</td>
                      <td class="num">{m.bills}</td>
                      <td class="num">{money(m.value)}</td>
                      <td class="num hide-xs">{m.bills ? money(Math.round(m.value / m.bills)) : '—'}</td>
                      <td class="num hide-xs">{m.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section class="card">
            <h2>Payments</h2>
            <Split
              rows={[
                ['Cash', num(t.cash)],
                ['UPI', num(t.upi)],
                ['Card', num(t.card)],
              ]}
              total={num(t.total)}
              format={money}
            />
            <h3>Order type</h3>
            <Split
              rows={[
                ['Dine-in', num(t.dine)],
                ['Parcel', num(t.parcel)],
                ['Delivery', num(t.delivery)],
              ]}
              total={num(t.bills)}
              format={(v) => `${v} bills`}
            />
          </section>

          {multiDay && daily.length > 1 && (
            <section class="card">
              <h2>Sales by day</h2>
              <Bars data={daily} />
            </section>
          )}

          {hours.length > 0 && (
            <section class="card">
              <h2>Busy hours</h2>
              <Bars data={hours} />
            </section>
          )}

          <section class="card card-wide">
            <div class="card-head">
              <h2>Items sold</h2>
              <Segmented size="xs" value={sortBy} onChange={setSortBy} options={[['a', 'By sales'], ['q', 'By quantity']]} />
            </div>
            <table class="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th class="num">Qty</th>
                  <th class="num">Sales</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i, idx) => (
                  <tr key={i.n}>
                    <td>
                      <span class="rank">{idx + 1}</span>
                      {i.n}
                    </td>
                    <td class="num">{num(i.q)}</td>
                    <td class="num">{money(i.a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(data?.items?.length || 0) > 15 && (
              <button class="link pad" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show top 15' : `Show all ${data.items.length} items`}
              </button>
            )}
          </section>

          <section class="card">
            <h2>Categories</h2>
            <Split rows={(data?.cats || []).map((c) => [c.n, num(c.a)])} total={(data?.cats || []).reduce((s, c) => s + num(c.a), 0)} format={money} />
          </section>
        </div>
      )}
    </div>
  );
}

/** Labelled horizontal bars — one hue, value and share written out. */
function Split({ rows, total, format }) {
  return (
    <ul class="split">
      {rows.map(([label, v]) => {
        const pct = total ? (v / total) * 100 : 0;
        return (
          <li key={label}>
            <span class="split-label">{label}</span>
            <span class="split-track">
              <i style={{ width: `${Math.max(pct, v ? 1 : 0)}%` }} />
            </span>
            <span class="split-val">
              {format(v)} <em>{Math.round(pct)}%</em>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Single-series column chart with a hover/tap readout. */
function Bars({ data }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const peak = data.reduce((a, b) => (b.value > a.value ? b : a), data[0]);
  const shown = hover ?? peak;
  const every = Math.ceil(data.length / 12);
  return (
    <div class="bars-wrap">
      <p class="bars-readout">
        <b>{shown.label}</b> {money(shown.value)} <span class="muted">· {shown.sub}</span>
        {hover == null && <span class="muted"> · busiest</span>}
      </p>
      <div class="bars" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <button
            key={d.key}
            class={`bar ${hover?.key === d.key ? 'on' : ''}`}
            onMouseEnter={() => setHover(d)}
            onFocus={() => setHover(d)}
            onClick={() => setHover(d)}
            aria-label={`${d.label}: ${money(d.value)}, ${d.sub}`}
          >
            <i style={{ height: `${(d.value / max) * 100}%` }} />
            <span>{i % every === 0 ? d.label : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
