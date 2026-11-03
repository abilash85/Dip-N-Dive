// Android back button / back gesture for the installed app.
//
// A PWA closes when the back button runs out of history. So we keep our own
// small history: a "guard" entry under the app, plus one entry per open layer
// (dialog, order sheet, side menu). Back then:
//   1. closes the top layer, if any;
//   2. otherwise returns to Billing from any other page;
//   3. otherwise asks for a second press within 2 seconds before exiting.
// The current page lives in app state; the URL hash only mirrors it.
import { useEffect, useRef } from 'preact/hooks';
import { app, toast } from './app.js';

const layers = []; // [{ close }], top is last
let installed = false;
let depth = 0; // 0 = root entry, 1 = guard, 2+ = layers
let ignore = 0; // pops we caused ourselves
let lastBack = 0;
let regard = 0;
let pendingPops = 0;
let popTimer = 0;

const url = () => `${location.pathname}${location.search}#/${app.get().route || 'pos'}`;
const syncUrl = () => history.replaceState(history.state, '', url());

function pushGuard() {
  clearTimeout(regard);
  history.pushState({ dnd: 1 }, '', url());
  depth = 1;
}

function onPop(e) {
  const d = e.state?.dnd;
  if (typeof d !== 'number') return; // not one of ours (e.g. a typed URL)
  if (ignore > 0) {
    ignore--;
    depth = d;
    syncUrl();
    return;
  }
  if (d < depth) {
    // Back was pressed: close as many layers as entries were popped.
    let n = depth - Math.max(d, 1);
    while (n-- > 0 && layers.length) layers.pop().close();
    if (d === 0) atRoot();
    else depth = d;
  } else depth = d;
  syncUrl();
}

function atRoot() {
  depth = 0;
  // Anything still open (should not happen) is closed first.
  while (layers.length) layers.pop().close();
  if ((app.get().route || 'pos') !== 'pos') {
    go('pos');
    pushGuard();
    return;
  }
  const now = Date.now();
  if (now - lastBack < 2000) return; // second press: leave the guard off so the app can close
  lastBack = now;
  toast('Press back again to exit');
  // Not exiting after all: put the guard back so the next back is caught again.
  regard = setTimeout(() => depth === 0 && pushGuard(), 2000);
}

/** Call once when the signed-in app shell mounts. */
export function installBack() {
  if (installed) return;
  installed = true;
  history.replaceState({ dnd: 0 }, '', url());
  pushGuard();
  window.addEventListener('popstate', onPop);
}

/** Switch page without adding history, so back never walks through pages. */
export function go(route) {
  app.set({ route });
  if (installed) syncUrl();
  else location.hash = `/${route}`;
}

function pushLayer(layer) {
  if (!installed) return;
  if (depth === 0) pushGuard();
  layers.push(layer);
  depth++;
  history.pushState({ dnd: depth }, '', url());
}

function removeLayer(layer) {
  const i = layers.indexOf(layer);
  if (i === -1) return; // already closed by the back button
  layers.splice(i, 1);
  // Several layers can close at once (e.g. Payment and the order sheet after
  // a bill is saved): pop them in one step.
  pendingPops++;
  clearTimeout(popTimer);
  popTimer = setTimeout(() => {
    const n = pendingPops;
    pendingPops = 0;
    ignore++;
    history.go(-n);
  }, 30);
}

/**
 * While `active` is true, the back button calls `onBack` instead of leaving.
 * Closing the layer any other way cleans up its history entry.
 */
export function useBackLayer(active, onBack) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    if (!active) return;
    const layer = { close: () => cb.current?.() };
    pushLayer(layer);
    return () => removeLayer(layer);
  }, [active]);
}
