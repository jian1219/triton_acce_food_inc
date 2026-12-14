import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle } from 'lucide-react'
import { ConfirmationContext } from './ConfirmationContext'

export function ConfirmationProvider({ children }) {
  const [confirmation, setConfirmation] = useState(null)
  const resolverRef = useRef(null)
  const triggerRef = useRef(null)
  const dialogRef = useRef(null)
  const cancelButtonRef = useRef(null)

  const confirm = useCallback((options) => new Promise((resolve) => {
    if (resolverRef.current) resolverRef.current(false)
    triggerRef.current = document.activeElement
    resolverRef.current = resolve
    setConfirmation({
      title: options.title || 'Are you sure?',
      message: options.message || 'Do you want to continue?',
      confirmLabel: options.confirmLabel || 'Confirm',
      cancelLabel: options.cancelLabel || 'Cancel'
    })
  }), [])

  const settle = useCallback((accepted) => {
    const resolve = resolverRef.current
    resolverRef.current = null
    setConfirmation(null)
    if (resolve) resolve(accepted)

    const trigger = triggerRef.current
    triggerRef.current = null
    window.requestAnimationFrame(() => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    })
  }, [])

  useEffect(() => {
    if (!confirmation) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cancelButtonRef.current?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        settle(false)
        return
      }

      if (event.key !== 'Tab') return
      const buttons = dialogRef.current?.querySelectorAll('button:not(:disabled)')
      if (!buttons?.length) return

      const firstButton = buttons[0]
      const lastButton = buttons[buttons.length - 1]
      if (event.shiftKey && document.activeElement === firstButton) {
        event.preventDefault()
        lastButton.focus()
      } else if (!event.shiftKey && document.activeElement === lastButton) {
        event.preventDefault()
        firstButton.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [confirmation, settle])

  return (
    <ConfirmationContext.Provider value={confirm}>
      {children}
      {confirmation && createPortal(
        <div
          className="app-confirmation-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) settle(false)
          }}
        >
          <section
            ref={dialogRef}
            className="app-confirmation-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="app-confirmation-title"
            aria-describedby="app-confirmation-message"
          >
            <div className="app-confirmation-icon" aria-hidden="true">
              <AlertTriangle size={25} />
            </div>
            <div className="app-confirmation-content">
              <p className="app-confirmation-eyebrow">Please confirm</p>
              <h2 id="app-confirmation-title">{confirmation.title}</h2>
              <p id="app-confirmation-message">{confirmation.message}</p>
            </div>
            <div className="app-confirmation-actions">
              <button
                type="button"
                className="app-confirmation-cancel"
                ref={cancelButtonRef}
                onClick={() => settle(false)}
              >
                {confirmation.cancelLabel}
              </button>
              <button
                type="button"
                className="app-confirmation-accept"
                onClick={() => settle(true)}
              >
                {confirmation.confirmLabel}
              </button>
            </div>
          </section>
        </div>,
        document.body
      )}
    </ConfirmationContext.Provider>
  )
}
