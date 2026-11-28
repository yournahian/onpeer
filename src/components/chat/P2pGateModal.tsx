import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowRight, CreditCard, MailCheck, X } from 'lucide-react'
import { navigate } from '@/lib/router'
import { Button } from '@/components/ui'

export type P2pGateReason = 'email' | 'payment'

export function P2pGateModal({
  open,
  reason,
  currency,
  requiredMethods,
  onClose,
  onNavigate,
}: {
  open: boolean
  reason: P2pGateReason | null
  currency?: string
  requiredMethods?: string[]
  onClose: () => void
  onNavigate?: () => void
}) {
  if (!open || !reason || typeof document === 'undefined') return null

  const isEmail = reason === 'email'
  const targetUrl = isEmail ? '/p2p?tab=account' : '/p2p?tab=account&section=payments'

  const go = () => {
    onClose()
    navigate(targetUrl)
    onNavigate?.()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={isEmail ? 'Email verification required' : 'Saved payment method required'}
        className="w-full max-w-md overflow-hidden rounded-2xl border p-5 shadow-2xl"
        style={{
          background: 'var(--panel-solid)',
          borderColor: 'var(--border-strong)',
          color: 'var(--ink)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex size-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                background: 'color-mix(in srgb, var(--warn) 16%, var(--fill-2))',
                border: '1px solid color-mix(in srgb, var(--warn) 40%, var(--border))',
                color: 'var(--warn)',
              }}
            >
              {isEmail ? <MailCheck className="size-5" /> : <CreditCard className="size-5" />}
            </span>
            <div>
              <h3 className="display text-base font-bold">
                {isEmail ? 'Verify Your Email First' : 'Saved Payment Method Required'}
              </h3>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                {isEmail ? 'Required for all P2P trades & ads' : 'Required for all P2P buyers & sellers'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-8 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--fill-2)]"
            style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
          >
            <X className="size-4" />
          </button>
        </div>

        <div
          className="mt-4 rounded-xl border p-3.5 text-xs leading-relaxed"
          style={{ background: 'var(--fill-1)', borderColor: 'var(--border)', color: 'var(--muted)' }}
        >
          {isEmail ? (
            <p>
              To open P2P orders or post ads from the AI Assistant, your account email must be verified. Complete email
              verification in User Center, then return here to finish instantly.
            </p>
          ) : (
            <div className="space-y-2">
              <p>
                Every P2P participant (buyer or seller, maker or taker) must select from their{' '}
                <strong style={{ color: 'var(--ink)' }}>Saved Payment Methods</strong>. No matching saved method was
                found{currency ? ` for ${currency}` : ''}.
              </p>
              {requiredMethods && requiredMethods.length > 0 && (
                <p className="flex items-start gap-1.5" style={{ color: 'var(--ink)' }}>
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" style={{ color: 'var(--warn)' }} />
                  <span>Accepted on this ad: {requiredMethods.join(', ')}</span>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" className="text-xs" onClick={onClose}>
            Cancel
          </Button>
          <Button className="text-xs" onClick={go}>
            {isEmail ? 'Verify Email in User Center' : 'Add Payment Method'}
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </section>
    </div>,
    document.body,
  )
}
