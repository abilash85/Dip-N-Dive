import { useEffect, useState } from 'preact/hooks';
import { app, loadUser, refreshAll, toast } from './lib/app.js';
import { go, installBack, useBackLayer } from './lib/back.js';
import { configured, signOut, errorText } from './lib/api.js';
import { useStore } from './lib/store.js';
import { startSyncLoop, syncCounters, dailyMaintenance, syncNow, applyBillsReset } from './lib/bills.js';
import { Icon } from './components/Icon.jsx';
import { Login, NotConfigured, Pending } from './screens/Login.jsx';
import { Pos } from './screens/Pos.jsx';
import { Bills } from './screens/Bills.jsx';
import { Reports } from './screens/Reports.jsx';
import { Menu } from './screens/Menu.jsx';
import { Settings } from './screens/Settings.jsx';

const NAV = [
  { id: 'pos', label: 'Billing', icon: 'bill' },
  { id: 'bills', label: 'Bills', icon: 'list' },
  { id: 'reports', label: 'Reports', icon: 'chart', admin: true },
  { id: 'menu', label: 'Menu', icon: 'menu' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

let started = false;
async function start() {
  if (started) return;
  started = true;
  startSyncLoop();
  const ok = await refreshAll();
  if (!ok && !app.get().items.length) toast('Could not load the menu. Check your connection.', 'error');
  applyBillsReset();
  syncCounters().catch(() => {});
  dailyMaintenance();
}

// When the app comes back to the foreground, pick up menu changes made on
// other devices (sold-out items, prices) without a manual reload.
let lastRefresh = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !started) return;
  if (Date.now() - lastRefresh < 2 * 60_000) return;
  lastRefresh = Date.now();
  refreshAll().then(() => {
    applyBillsReset();
    syncCounters().catch(() => {});
  });
});

export function App() {
  const { session, user, route, online, toast: t } = useStore(app);
  const [bootError, setBootError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!session) {
      started = false;
      return;
    }
    setBootError('');
    loadUser().catch((e) => {
      const msg = errorText(e);
      setBootError(
        e.status === 404
          ? 'The database is not set up yet. Run supabase/schema.sql in the Supabase SQL Editor, then try again.'
          : msg,
      );
      toast(msg, 'error');
    });
  }, [session?.refresh_token ? 1 : 0, attempt, online && !user]);

  const staff = user && (user.role === 'admin' || user.role === 'cashier');
  useEffect(() => {
    if (session && staff) start();
  }, [session, staff]);

  if (!configured) return <NotConfigured />;
  if (!session) return <Login />;
  if (!user) {
    return (
      <div class="splash">
        <img src="/logo.jpg" alt="" width="120" height="120" />
        {bootError ? (
          <>
            <p class="splash-error">{bootError}</p>
            <div class="splash-actions">
              <button class="btn btn-primary" onClick={() => setAttempt(attempt + 1)}>
                Try again
              </button>
              <button class="btn btn-ghost" onClick={signOut}>
                Sign out
              </button>
            </div>
          </>
        ) : (
          <span>{app.get().online ? 'Signing in…' : 'Waiting for internet to finish first sign-in…'}</span>
        )}
      </div>
    );
  }
  if (!staff) return <Pending email={user.email} onRetry={() => loadUser().catch(() => {})} />;

  const allowed = NAV.filter((n) => !n.admin || user.role === 'admin');
  const current = allowed.some((n) => n.id === route) ? route : 'pos';

  return (
    <div class={`shell route-${current}`}>
      <Rail nav={allowed} current={current} />
      <main class="page" key={current}>
        {current === 'pos' && <Pos />}
        {current === 'bills' && <Bills />}
        {current === 'reports' && <Reports />}
        {current === 'menu' && <Menu />}
        {current === 'settings' && <Settings />}
      </main>
      {t && (
        <div class={`toast toast-${t.kind}`} role="status" key={t.id}>
          {t.message}
        </div>
      )}
    </div>
  );
}

function SyncBadge({ compact }) {
  const { online, pending, syncError } = useStore(app);
  let cls = 'ok';
  let text = 'Synced';
  if (!online) {
    cls = 'off';
    text = pending ? `Offline · ${pending} waiting` : 'Offline';
  } else if (syncError) {
    cls = 'err';
    text = 'Sync problem';
  } else if (pending) {
    cls = 'wait';
    text = `${pending} uploading`;
  }
  return (
    <button
      class={`sync sync-${cls} ${compact ? 'sync-compact' : ''}`}
      title={syncError || text}
      onClick={() => {
        if (syncError) toast(syncError, 'error');
        syncNow();
      }}
    >
      <i />
      <span>{text}</span>
    </button>
  );
}

function Rail({ nav, current }) {
  const [open, setOpen] = useState(false);
  const user = useStore(app, (s) => s.user);
  useEffect(installBack, []); // the rail only exists once signed in
  useBackLayer(open, () => setOpen(false));
  const label = nav.find((n) => n.id === current)?.label;
  return (
    <>
      <header class="topbar">
        <button class="icon-btn" onClick={() => setOpen(true)} aria-label="Open menu">
          <Icon name="hamburger" size={22} />
        </button>
        <img src="/logo.jpg" alt="" class="topbar-logo" width="30" height="30" />
        <strong class="topbar-title">{label}</strong>
        <SyncBadge compact />
      </header>
      <nav class={`rail ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
        <div class="rail-inner" onClick={(e) => e.stopPropagation()}>
          <div class="rail-brand">
            <img src="/logo.jpg" alt="Dip'N'Dive" width="44" height="44" />
            <div class="rail-brand-text">
              <strong>Dip'N'Dive</strong>
              <span>{user?.email}</span>
            </div>
          </div>
          {nav.map((n) => (
            <button
              key={n.id}
              class={`rail-item ${current === n.id ? 'on' : ''}`}
              onClick={() => {
                go(n.id);
                setOpen(false);
              }}
              aria-current={current === n.id ? 'page' : undefined}
            >
              <Icon name={n.icon} size={22} />
              <span>{n.label}</span>
            </button>
          ))}
          <div class="rail-spacer" />
          <SyncBadge />
          <button class="rail-item rail-out" onClick={confirmSignOut}>
            <Icon name="logout" size={20} />
            <span>Sign out</span>
          </button>
        </div>
      </nav>
    </>
  );
}

function confirmSignOut() {
  const pending = app.get().pending;
  const msg = pending
    ? `${pending} bill(s) have not uploaded yet. They stay safely on this device and upload after you sign in again.\n\nSign out?`
    : 'Sign out of this device?';
  if (confirm(msg)) signOut();
}
