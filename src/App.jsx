import { useEffect, useState } from 'preact/hooks';
import { app, go, loadUser, refreshAll, toast } from './lib/app.js';
import { configured, signOut, errorText } from './lib/api.js';
import { useStore } from './lib/store.js';
import { startSyncLoop, syncCounters, dailyMaintenance, syncNow } from './lib/bills.js';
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
  syncCounters().catch(() => {});
  dailyMaintenance();
}

export function App() {
  const { session, user, route, toast: t } = useStore(app);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!session) {
      started = false;
      return;
    }
    setChecking(!user);
    loadUser()
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => setChecking(false));
  }, [session?.refresh_token ? 1 : 0]);

  const staff = user && (user.role === 'admin' || user.role === 'cashier');
  useEffect(() => {
    if (session && staff) start();
  }, [session, staff]);

  if (!configured) return <NotConfigured />;
  if (!session) return <Login />;
  if (!user) return <div class="splash"><img src="/logo.jpg" alt="" width="120" height="120" /><span>{checking ? 'Signing in…' : 'Connecting…'}</span></div>;
  if (!staff) return <Pending email={user.email} onRetry={() => loadUser().catch(() => {})} />;

  const allowed = NAV.filter((n) => !n.admin || user.role === 'admin');
  const current = allowed.some((n) => n.id === route) ? route : 'pos';

  return (
    <div class={`shell route-${current}`}>
      <Rail nav={allowed} current={current} />
      <main class="page">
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
