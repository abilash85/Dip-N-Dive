import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon.jsx';
import { reduced, useIndicator } from '../lib/motion.js';
import { useBackLayer } from '../lib/back.js';

export function Modal({ title, onClose: onCloseNow, children, footer, wide = false, class: cls = '' }) {
  const ref = useRef();
  const [closing, setClosing] = useState(false);
  const latest = useRef(onCloseNow);
  latest.current = onCloseNow;
  // Play the exit animation, then really close.
  const onClose = onCloseNow
    ? () => {
        if (closing) return;
        if (reduced()) return latest.current();
        setClosing(true);
        setTimeout(() => latest.current?.(), 190);
      }
    : null;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // The phone's back button closes the dialog instead of the app.
  useBackLayer(Boolean(onCloseNow), () => closeRef.current?.());
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && closeRef.current) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    const prev = document.activeElement;
    const first = ref.current?.querySelector('[data-autofocus]') || ref.current;
    first?.focus?.({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div class={`overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div class={`modal ${wide ? 'modal-wide' : ''} ${cls}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        {title && (
          <header class="modal-head">
            <h2>{title}</h2>
            {onClose && (
              <button class="icon-btn" onClick={onClose} aria-label="Close">
                <Icon name="x" />
              </button>
            )}
          </header>
        )}
        <div class="modal-body">{children}</div>
        {footer && <footer class="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Segmented({ value, options, onChange, class: cls = '', size = '' }) {
  const ref = useRef();
  const thumb = useIndicator(ref, 'button.on', [value, options.length]);
  return (
    <div class={`seg ${size ? 'seg-' + size : ''} ${cls}`} role="radiogroup" ref={ref}>
      <i class="seg-thumb" style={thumb} aria-hidden="true" />
      {options.map(([v, label]) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === v}
          class={value === v ? 'on' : ''}
          onClick={() => onChange(v)}
          key={v}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, class: cls = '' }) {
  return (
    <label class={`field ${cls}`}>
      <span class="field-label">{label}</span>
      {children}
      {hint && <span class="field-hint">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      class={`toggle ${checked ? 'on' : ''}`}
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      aria-label={label}
    >
      <i />
    </button>
  );
}

export function Empty({ title, children }) {
  return (
    <div class="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
