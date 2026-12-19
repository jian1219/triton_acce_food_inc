import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/*
  Popup for "Add …" / "Edit …" forms in the TAFI Admin, Branch Admin and Accountant portals
  (same look as the AP supplier popup). Put the existing <form> inside as children: the body
  gives every input, select and textarea the shared style (.fm-theme in App.css).

  Closes with the ✕, Escape or a click outside (not while busy). Focuses the first field and stops
  the page behind from scrolling while open.
*/
export default function FormModal({
  title, subtitle, icon: Icon, onClose, busy = false, size = 'md', children, className = '',
}) {
  const dialogRef = useRef(null)
  const closeRef = useRef(onClose)
  const busyRef = useRef(busy)
  useEffect(() => {
    closeRef.current = onClose
    busyRef.current = busy
  })

  useEffect(() => {
    const first = dialogRef.current?.querySelector(
      '.fm-body input:not([type=hidden]):not([disabled]):not([readonly]), .fm-body select:not([disabled]), .fm-body textarea:not([disabled])',
    )
    first?.focus({ preventScroll: true })
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    const onKey = (event) => {
      if (event.key === 'Escape' && !busyRef.current) closeRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return createPortal(
    <div className="fm-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose?.()}>
      <div ref={dialogRef} className={`fm-dialog fm-${size} ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="fm-header">
          {Icon && <span className="fm-badge" aria-hidden="true"><Icon size={22} /></span>}
          <div className="fm-heading">
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {onClose && (
            <button type="button" className="fm-close" onClick={onClose} disabled={busy} aria-label="Close">
              <X size={18} />
            </button>
          )}
        </header>
        <div className="fm-body fm-theme">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
