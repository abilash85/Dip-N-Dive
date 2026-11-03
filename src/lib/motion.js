// Small motion toolkit: no library, only transform/opacity so it stays smooth
// on low-end Android phones. Everything turns itself off when the device asks
// for reduced motion.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

const rm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reduced = () => Boolean(rm?.matches);

export const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
export const easeInOutCubic = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

// ---------------------------------------------------------------- smooth scroll
/**
 * Eased scroll of `el` to `to` along `axis`. Returns a cancel function.
 * Calls `done` when it lands (or immediately with reduced motion).
 */
export function glide(el, to, { axis = 'y', ms, done } = {}) {
  const key = axis === 'y' ? 'scrollTop' : 'scrollLeft';
  const max = axis === 'y' ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
  const target = Math.max(0, Math.min(max, Math.round(to)));
  const from = el[key];
  const dist = target - from;
  if (!dist || reduced()) {
    el[key] = target;
    done?.();
    return () => {};
  }
  // Longer jumps take a little longer, but never feel slow.
  const dur = ms ?? Math.min(720, 320 + Math.sqrt(Math.abs(dist)) * 9);
  const t0 = performance.now();
  let raf = 0;
  let live = true;
  const step = (now) => {
    if (!live) return;
    const p = Math.min(1, (now - t0) / dur);
    el[key] = from + dist * easeInOutCubic(p);
    if (p < 1) raf = requestAnimationFrame(step);
    else done?.();
  };
  raf = requestAnimationFrame(step);
  return () => {
    live = false;
    cancelAnimationFrame(raf);
  };
}

// ---------------------------------------------------------------- tweened numbers
/** Returns a number that glides to `target` instead of jumping. */
export function useTween(target, ms = 450) {
  const cur = useRef(target);
  const [, force] = useState(0);
  useEffect(() => {
    const from = cur.current;
    if (from === target) return;
    if (reduced()) {
      cur.current = target;
      force((x) => x + 1);
      return;
    }
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - t0) / ms);
      cur.current = p < 1 ? from + (target - from) * easeOutCubic(p) : target;
      force((x) => x + 1);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return cur.current;
}

// ---------------------------------------------------------------- sliding indicator
/**
 * Measures the active child of `ref` (matched by `selector`) and returns a
 * style that moves an absolutely positioned indicator onto it.
 */
export function useIndicator(ref, selector, deps) {
  const [box, setBox] = useState(null);
  const measure = () => {
    const el = ref.current?.querySelector(selector);
    if (!el) return setBox(null);
    const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    setBox((b) => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next));
  };
  useLayoutEffect(measure, deps);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  // Skip the slide on the very first placement so it does not fly in from 0,0.
  const placed = useRef(false);
  const ready = placed.current;
  if (box) placed.current = true;
  if (!box) return { opacity: 0 };
  return {
    width: `${box.w}px`,
    height: `${box.h}px`,
    transform: `translate3d(${box.x}px, ${box.y}px, 0)`,
    transition: ready ? undefined : 'none',
  };
}

// ---------------------------------------------------------------- fly to cart
const visible = (el) => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');

function cartTarget(key) {
  const bar = document.querySelector('.cartbar');
  if (visible(bar)) {
    // The bar may still be sliding in, so aim for where it will rest.
    const count = bar.querySelector('.cartbar-count');
    const r = (count || bar).getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const restBottom = parseFloat(getComputedStyle(bar).bottom) || 10;
    const shift = window.innerHeight - restBottom - barRect.bottom;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 + shift, el: count || bar };
  }
  const line = key && document.querySelector(`.cart-lines [data-key="${CSS.escape(key)}"]`);
  const el = line || document.querySelector('.btn-charge');
  if (!visible(el)) return null;
  const r = el.getBoundingClientRect();
  return line ? { x: r.right - 44, y: r.top + r.height / 2, el: line.querySelector('.line-amt') } : { x: r.left + r.width / 2, y: r.top + r.height / 2, el };
}

/** A gold "+1" arcs from the tapped tile into the order. */
export function flyToCart(fromEl, key) {
  if (reduced() || !fromEl?.getBoundingClientRect) return;
  const a = fromEl.getBoundingClientRect();
  // Wait one frame so the cart has rendered the new line / bar.
  requestAnimationFrame(() => {
    const b = cartTarget(key);
    if (!b) return;
    const x0 = a.left + a.width / 2;
    const y0 = a.top + a.height / 2;
    const dx = b.x - x0;
    const dy = b.y - y0;
    const outer = document.createElement('div');
    outer.className = 'fly';
    outer.style.left = `${x0}px`;
    outer.style.top = `${y0}px`;
    const inner = document.createElement('div');
    inner.className = 'fly-dot';
    inner.textContent = '+1';
    outer.appendChild(inner);
    document.body.appendChild(outer);
    const dur = Math.min(760, 460 + Math.hypot(dx, dy) * 0.25);
    // Horizontal and vertical motion use different curves, which draws an arc.
    outer.animate([{ transform: 'translate3d(0,0,0)' }, { transform: `translate3d(${dx}px,0,0)` }], {
      duration: dur,
      easing: 'cubic-bezier(.45,0,.55,1)',
      fill: 'forwards',
    });
    // Arc upwards, but never off the top of the screen.
    const lift = Math.max(-Math.min(130, Math.max(60, Math.abs(dx) * 0.18)), 24 - y0);
    const anim = inner.animate(
      [
        { transform: 'translate3d(0,0,0) scale(.4)', opacity: 0 },
        { transform: `translate3d(0,${lift}px,0) scale(1.1)`, opacity: 1, offset: 0.28 },
        { transform: `translate3d(0,${dy}px,0) scale(.45)`, opacity: 0.85 },
      ],
      { duration: dur, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' },
    );
    anim.onfinish = () => {
      outer.remove();
      bump(b.el);
    };
  });
}

/** Restart a short "landed" pulse on an element. */
export function bump(el) {
  if (!el || reduced()) return;
  el.classList.remove('bump');
  void el.offsetWidth; // restart the animation
  el.classList.add('bump');
}

// ---------------------------------------------------------------- ripples
const RIPPLE = '.tile:not(:disabled), .tile-vars button:not(:disabled), .btn-primary:not(:disabled), .btn-wa:not(:disabled), .cartbar, .cats button';

export function installRipples() {
  if (typeof document === 'undefined') return;
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (reduced() || e.button > 0) return;
      const el = e.target.closest?.(RIPPLE);
      if (!el) return;
      const r = el.getBoundingClientRect();
      let host = el.querySelector(':scope > .ripple-host');
      if (!host) {
        host = document.createElement('span');
        host.className = 'ripple-host';
        host.setAttribute('aria-hidden', 'true');
        el.appendChild(host);
      }
      const size = Math.hypot(r.width, r.height) * 2;
      const dot = document.createElement('span');
      dot.className = 'ripple';
      dot.style.width = dot.style.height = `${size}px`;
      dot.style.left = `${e.clientX - r.left - size / 2}px`;
      dot.style.top = `${e.clientY - r.top - size / 2}px`;
      host.appendChild(dot);
      dot.addEventListener('animationend', () => dot.remove(), { once: true });
    },
    { passive: true },
  );
}
