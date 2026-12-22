import { useEffect, useRef } from 'react';
import './Modal.css';

/**
 * Modal built on <dialog>: the browser traps focus, closes on Escape, makes
 * the page behind inert and returns focus afterwards.
 */
export default function Modal({ label, overlayClass, cardClass, onClose, children }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = '';
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal-root"
      aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className={overlayClass} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className={cardClass}>{children}</div>
      </div>
    </dialog>
  );
}
