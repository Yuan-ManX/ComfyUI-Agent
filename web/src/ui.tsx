import { tr } from "./i18n.ts"
import { useEffect, useRef, type ReactNode } from "react"
import { X } from "lucide-react"
export function Modal({
  title,
  children,
  close,
  large = false,
}: {
  title: string
  children: ReactNode
  close?: () => void
  large?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={large ? "big" : ""}
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) close?.()
      }}
    >
      <div className="modal">
        <header>
          <strong>{title}</strong>
          {close && (
            <button className="icon" aria-label={tr("关闭")} onClick={close}>
              <X />
            </button>
          )}
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}
