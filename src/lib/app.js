import { createStore } from './store.js';
import { load, save } from './local.js';
import { rest, rpc, getSession, onSession, ApiError } from './api.js';

export const DEFAULT_SETTINGS = {
  name: "Dip'N'Dive",
  tagline: 'Good Food · Happy Mood',
  address: 'Hosur',
  phone: '9585739949',
  gstin: '',
  footer: 'Thank you! Visit again.',
  instagram: '@dipndivehosur',
  parcel_charge: 10,
  delivery_charge: 0,
  tax_rate: 0,
  upi_id: '',
  country_code: '91',
  keep_days: 90,
};

export const DEFAULT_DEVICE = {
  code: 'A', // bill number prefix, unique per device
  paper: '58', // 58 | 80 mm
  printer: 'browser', // browser | rawbt
  kotWithBill: false, // print a kitchen ticket after the bill
  theme: 'dark',
};

const menuCache = load('dnd.menu', { categories: [], items: [] });

export const app = createStore({
  session: getSession(),
  user: load('dnd.user'), // { role, email, id }
  categories: menuCache.categories,
  items: menuCache.items,
  settings: { ...DEFAULT_SETTINGS, ...load('dnd.settings', {}) },
  device: { ...DEFAULT_DEVICE, ...load('dnd.device', {}) },
  online: navigator.onLine,
  pending: 0, // unsynced bills
  syncError: '',
  toast: null,
  route: location.hash.slice(2) || 'pos',
});

onSession((session) => {
  if (!session) {
    save('dnd.user', null);
    app.set({ session: null, user: null });
  } else app.set({ session });
});

window.addEventListener('online', () => app.set({ online: true }));
window.addEventListener('offline', () => app.set({ online: false }));
window.addEventListener('hashchange', () => app.set({ route: location.hash.slice(2) || 'pos' }));

export const go = (route) => {
  location.hash = `/${route}`;
};

export const isAdmin = () => app.get().user?.role === 'admin';

let toastTimer;
export function toast(message, kind = 'info') {
  clearTimeout(toastTimer);
  app.set({ toast: { message, kind, id: Date.now() } });
  toastTimer = setTimeout(() => app.set({ toast: null }), kind === 'error' ? 4500 : 2600);
}

export function setDevice(patch) {
  const device = { ...app.get().device, ...patch };
  save('dnd.device', device);
  document.documentElement.dataset.theme = device.theme;
  app.set({ device });
}

/** Who am I? Also makes the very first user the admin. */
export async function loadUser() {
  try {
    const user = await rpc('whoami');
    save('dnd.user', user);
    app.set({ user });
    return user;
  } catch (e) {
    if (e instanceof ApiError && e.offline) return app.get().user;
    throw e;
  }
}

export async function loadMenu() {
  const [categories, items] = await Promise.all([
    rest('categories?select=*&order=sort.asc,id.asc'),
    rest('items?select=*&order=sort.asc,id.asc'),
  ]);
  for (const it of items) {
    it.price = Number(it.price);
    it.parcel_extra = Number(it.parcel_extra);
  }
  save('dnd.menu', { categories, items });
  app.set({ categories, items });
}

export async function loadSettings() {
  const rows = await rest('settings?select=data&id=eq.1');
  const settings = { ...DEFAULT_SETTINGS, ...(rows?.[0]?.data || {}) };
  save('dnd.settings', settings);
  app.set({ settings });
}

export async function saveSettings(patch) {
  const data = { ...app.get().settings, ...patch };
  await rest('settings?id=eq.1', { method: 'PATCH', body: { data, updated_at: new Date().toISOString() } });
  save('dnd.settings', data);
  app.set({ settings: data });
}

/** Refresh everything quietly; billing keeps working from cache if this fails. */
export async function refreshAll() {
  const results = await Promise.allSettled([loadMenu(), loadSettings()]);
  return results.every((r) => r.status === 'fulfilled');
}
