import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

export interface ConfirmOptions {
  title: string
  body?: ReactNode
  confirmLabel?: string
  /** Destructive actions get a red confirm button and focus the safe choice first. */
  destructive?: boolean
}

type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmFn>((o) => Promise.resolve(window.confirm(o.title)))

/** Promise-based confirmation dialog. `if (await confirm({ title })) { ... }` */
export const useConfirm = () => useContext(ConfirmContext)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<{ opts: ConfirmOptions; resolve: (v: boolean) => void } | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)

  const confirm = useCallback<ConfirmFn>((opts) => new Promise<boolean>((resolve) => setReq({ opts, resolve })), [])
  const close = useCallback((v: boolean) => {
    setReq((r) => {
      r?.resolve(v)
      return null
    })
  }, [])

  useEffect(() => {
    if (!req) return
    const previous = document.activeElement as HTMLElement | null
    ;(req.opts.destructive ? cancelRef.current : okRef.current)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false)
      if (e.key === 'Tab') {
        const els = [cancelRef.current, okRef.current].filter(Boolean) as HTMLElement[]
        const i = els.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        els[(i + (e.shiftKey ? els.length - 1 : 1)) % els.length]?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [req, close])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {req && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <div className="dialog p-5" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
            <div className="flex gap-3">
              {req.opts.destructive && <AlertTriangle size={20} className="text-danger shrink-0 mt-0.5" />}
              <div className="min-w-0">
                <h2 id="confirm-title" className="font-semibold">{req.opts.title}</h2>
                {req.opts.body && <div className="text-sm text-muted mt-1.5 text-pretty">{req.opts.body}</div>}
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button ref={cancelRef} type="button" className="btn" onClick={() => close(false)}>Cancel</button>
              <button ref={okRef} type="button" className={`btn ${req.opts.destructive ? 'btn-danger' : 'btn-primary'}`} onClick={() => close(true)}>
                {req.opts.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}
