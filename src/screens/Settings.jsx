import { useEffect, useState } from 'preact/hooks';
import { app, isAdmin, setDevice, saveSettings, toast } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { rest, rpc, signOut, errorText } from '../lib/api.js';
import { syncCounters, pendingCount } from '../lib/bills.js';
import { save } from '../lib/local.js';
import { testPrint } from '../lib/print.js';
import { bytes, date } from '../lib/format.js';
import { Icon } from '../components/Icon.jsx';
import { Field, Segmented, Toggle } from '../components/ui.jsx';

export function Settings() {
  const admin = isAdmin();
  return (
    <div class="screen settings">
      <header class="screen-head">
        <div>
          <h1>Settings</h1>
          <p class="muted">Device options apply to this phone / laptop only. Shop options apply everywhere.</p>
        </div>
      </header>
      <DeviceSettings />
      {admin && <ShopSettings />}
      {admin && <Storage />}
      {admin && <Staff />}
      <Account />
    </div>
  );
}

function Section({ title, desc, children }) {
  return (
    <section class="set-section">
      <div class="set-intro">
        <h2>{title}</h2>
        {desc && <p class="muted">{desc}</p>}
      </div>
      <div class="set-body">{children}</div>
    </section>
  );
}

function DeviceSettings() {
  const device = useStore(app, (s) => s.device);
  const [code, setCode] = useState(device.code);

  const applyCode = async () => {
    const c = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,3}$/.test(c)) {
      toast('Use 1–3 letters or digits, e.g. A or B2', 'error');
      setCode(device.code);
      return;
    }
    if (c === device.code) return;
    if (pendingCount()) {
      toast('Wait until all bills have uploaded before changing the code', 'error');
      setCode(device.code);
      return;
    }
    setDevice({ code: c });
    setCode(c);
    try {
      await syncCounters();
      toast(`Bills on this device will now be numbered ${c}-…`);
    } catch {
      toast(`Saved. Numbering continues once online.`);
    }
  };

  return (
    <Section title="This device" desc="Printer and numbering for the counter you're holding.">
      <Field
        label="Counter code"
        hint="Bill numbers start with this (A-1042). Give each phone, tablet or laptop its own code so numbers never clash."
      >
        <input class="w-sm" value={code} maxLength={3} onInput={(e) => setCode(e.currentTarget.value.toUpperCase())} onBlur={applyCode} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      </Field>
      <Field label="Printer">
        <Segmented
          value={device.printer}
          onChange={(printer) => setDevice({ printer })}
          options={[['browser', 'Browser print'], ['rawbt', 'RawBT (Android Bluetooth)']]}
        />
      </Field>
      <p class="field-hint">
        {device.printer === 'rawbt'
          ? 'Install the free "RawBT" app from the Play Store, pair your Bluetooth thermal printer inside RawBT once, and bills will print in one tap.'
          : 'Uses the system print dialog. Works with USB / Wi-Fi printers on laptops, and on phones through any installed print service.'}
      </p>
      <Field label="Paper width">
        <Segmented value={device.paper} onChange={(paper) => setDevice({ paper })} options={[['58', '58 mm (2 inch)'], ['80', '80 mm (3 inch)']]} />
      </Field>
      <div class="set-toggle">
        <div>
          <strong>Print kitchen ticket with every bill</strong>
          <p class="muted">Adds a price-free ticket with the token number for the kitchen.</p>
        </div>
        <Toggle checked={device.kotWithBill} onChange={(kotWithBill) => setDevice({ kotWithBill })} label="Kitchen ticket with bill" />
      </div>
      <Field label="Screen">
        <Segmented value={device.theme} onChange={(theme) => setDevice({ theme })} options={[['dark', 'Dark'], ['light', 'Light (bright places)']]} />
      </Field>
      <div>
        <button class="btn btn-sm" onClick={testPrint}>
          <Icon name="print" size={16} /> Print a test bill
        </button>
      </div>
    </Section>
  );
}

const SHOP_FIELDS = [
  ['name', 'Shop name'],
  ['tagline', 'Tagline'],
  ['address', 'Address / area'],
  ['phone', 'Phone on bill'],
  ['gstin', 'GSTIN (leave blank if not registered)'],
  ['instagram', 'Instagram handle'],
  ['footer', 'Bill footer message'],
];

function ShopSettings() {
  const settings = useStore(app, (s) => s.settings);
  const [f, setF] = useState(settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(settings), [settings]);
  const set = (k) => (e) => setF({ ...f, [k]: e.currentTarget.value });
  const setNum = (k) => (e) => setF({ ...f, [k]: e.currentTarget.value.replace(/[^\d.]/g, '') });
  const dirty = JSON.stringify(f) !== JSON.stringify(settings);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveSettings({
        ...f,
        parcel_charge: Number(f.parcel_charge) || 0,
        delivery_charge: Number(f.delivery_charge) || 0,
        tax_rate: Number(f.tax_rate) || 0,
        keep_days: Math.max(14, parseInt(f.keep_days, 10) || 90),
        country_code: String(f.country_code || '91').replace(/\D/g, '') || '91',
      });
      toast('Shop settings saved');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <Section title="Shop & bill" desc="What prints at the top and bottom of every bill and WhatsApp message.">
        <div class="form-grid">
          {SHOP_FIELDS.map(([k, label]) => (
            <Field label={label} key={k}>
              <input value={f[k] || ''} onInput={set(k)} />
            </Field>
          ))}
        </div>
      </Section>
      <Section title="Charges & payments" desc="Applied automatically on the billing screen.">
        <div class="form-grid">
          <Field label="Parcel charge per order (₹)" hint="Added to Parcel and Delivery orders.">
            <input inputMode="decimal" value={f.parcel_charge} onInput={setNum('parcel_charge')} />
          </Field>
          <Field label="Delivery charge (₹)" hint="Extra on Delivery orders.">
            <input inputMode="decimal" value={f.delivery_charge} onInput={setNum('delivery_charge')} />
          </Field>
          <Field label="Tax %" hint="0 hides tax. Added on top of item prices.">
            <input inputMode="decimal" value={f.tax_rate} onInput={setNum('tax_rate')} />
          </Field>
          <Field label="UPI ID" hint="Shows a scan-to-pay QR with the bill amount.">
            <input value={f.upi_id || ''} placeholder="shopname@okaxis" onInput={set('upi_id')} autocapitalize="off" />
          </Field>
          <Field label="WhatsApp country code">
            <input inputMode="numeric" value={f.country_code} onInput={setNum('country_code')} />
          </Field>
          <Field label="Keep itemised bills for (days)" hint="Older bills are folded into daily totals to save space. Reports keep working.">
            <input inputMode="numeric" value={f.keep_days} onInput={setNum('keep_days')} />
          </Field>
        </div>
        <div class="sticky-save">
          <button class="btn btn-primary" disabled={!dirty || busy}>
            {busy ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
          </button>
        </div>
      </Section>
    </form>
  );
}

function Storage() {
  const [u, setU] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => rpc('storage_usage').then(setU).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const LIMIT = 500e6; // Supabase free plan database size
  const pct = u ? Math.min(100, (u.db_bytes / LIMIT) * 100) : 0;
  return (
    <Section title="Storage" desc="Supabase's free plan allows 500 MB. Bills are tiny (well under 1 KB each) and old ones are compacted daily.">
      {u ? (
        <>
          <div class="meter">
            <i style={{ width: `${pct}%` }} />
          </div>
          <p>
            <b>{bytes(u.db_bytes)}</b> of 500 MB used ({pct.toFixed(1)}%). {u.bills} itemised bills
            {u.oldest ? ` since ${date(u.oldest)}` : ''}, {u.rollup_days} days of compacted history.
          </p>
        </>
      ) : (
        <p class="muted">Checking…</p>
      )}
      <div>
        <button
          class="btn btn-sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await rpc('maintain');
              save('dnd.maint', null);
              toast(r?.removed ? `Compacted ${r.removed} old bills` : 'Nothing old enough to compact');
              load();
            } catch (e) {
              toast(errorText(e), 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name="refresh" size={16} /> Compact now
        </button>
      </div>
    </Section>
  );
}

function Staff() {
  const me = useStore(app, (s) => s.user);
  const [list, setList] = useState([]);
  const load = () =>
    rest('app_users?select=user_id,email,role,created_at&order=created_at.asc')
      .then(setList)
      .catch((e) => toast(errorText(e), 'error'));
  useEffect(() => {
    load();
  }, []);
  const change = async (u, role) => {
    try {
      await rpc('set_user_role', { p_user: u.user_id, p_role: role });
      toast(`${u.email} is now ${role === 'pending' ? 'blocked' : role}`);
      load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <Section
      title="Staff"
      desc="Create logins in Supabase → Authentication → Users. They appear here after their first sign-in; choose what they can do."
    >
      <ul class="staff">
        {list.map((u) => (
          <li key={u.user_id}>
            <Icon name="user" size={18} />
            <span class="staff-email">
              {u.email}
              {u.user_id === me?.id && <em> (you)</em>}
            </span>
            <select value={u.role} onChange={(e) => change(u, e.currentTarget.value)} disabled={u.user_id === me?.id}>
              <option value="admin">Admin — everything</option>
              <option value="cashier">Cashier — billing only</option>
              <option value="pending">No access</option>
            </select>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Account() {
  const user = useStore(app, (s) => s.user);
  return (
    <Section title="Account">
      <p>
        Signed in as <b>{user?.email}</b> · {user?.role === 'admin' ? 'Admin' : 'Cashier'}
      </p>
      <div>
        <button
          class="btn btn-sm"
          onClick={() => {
            const n = pendingCount();
            if (confirm(n ? `${n} bill(s) are still waiting to upload. They stay on this device. Sign out?` : 'Sign out?')) signOut();
          }}
        >
          <Icon name="logout" size={16} /> Sign out
        </button>
      </div>
    </Section>
  );
}
