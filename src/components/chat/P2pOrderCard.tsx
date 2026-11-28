import { useState } from 'react'
import { useAccount } from 'wagmi'
import { keccak256, toBytes } from 'viem'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Lock,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { p2pEscrowAbi } from '@/abi/p2pEscrow'
import {
  CHAIN_ID,
  STATUS,
  STATUS_META,
  ZERO_BYTES32,
  countryByCurrency,
  encodeScopedId,
  formatFiat,
  formatUsdcAmount,
  getEscrowConfig,
  hexToCurrency,
  sameAddr,
  type P2pAsset,
} from '@/lib/p2p'

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}
import { navigate } from '@/lib/router'
import { useNow, useOrder, usePrivacySwitches } from '@/hooks/useEscrow'
import { useTx } from '@/hooks/useTx'
import { useOrderVault, useVaultActions } from '@/hooks/useVault'
import { parseAccountDetailsEntries, useP2pAccount } from '@/hooks/useAccount'
import { BackendApiError } from '@/lib/api'
import { Button } from '@/components/ui'
import { CoinLogo } from '@/components/logos'

export function P2pOrderCard({
  asset,
  orderId,
  onNavigate,
  onSettled,
}: {
  asset: P2pAsset
  orderId: string
  onNavigate?: () => void
  onSettled?: (text: string) => void
}) {
  const rawId = /^\d+$/.test(orderId) ? BigInt(orderId) : 0n
  const scopedId = encodeScopedId(asset, rawId)
  const { address } = useAccount()
  const { isSignedIn, signIn, signingIn } = useP2pAccount()
  const { order, isLoading } = useOrder(rawId > 0n ? scopedId : undefined)
  const { payerProofRequired } = usePrivacySwitches(asset)
  const { run, writeContractAsync, busy, pendingKey } = useTx(asset)
  const { sealPayerProof } = useVaultActions()
  const now = useNow()

  const [transferId, setTransferId] = useState('')
  const [senderName, setSenderName] = useState('')
  const [sellerConfirmed, setSellerConfirmed] = useState(false)
  const [sealingProof, setSealingProof] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const isBuyer = !!order && sameAddr(order.buyer, address)
  const isSeller = !!order && sameAddr(order.seller, address)
  const isParticipant = isBuyer || isSeller

  const vault = useOrderVault(
    scopedId,
    order?.detailsHash ?? ZERO_BYTES32,
    order?.payerProof ?? ZERO_BYTES32,
    isParticipant,
  )

  const escrowAddress = getEscrowConfig(asset).escrowAddress

  const openOrderRoom = () => {
    navigate(`/p2p?order=${scopedId.toString()}`)
    onNavigate?.()
  }

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      toast.success('Copied')
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600)
    } catch {
      toast.error('Could not copy')
    }
  }

  if (isLoading && !order) {
    return (
      <div className="space-y-2 text-xs" style={{ color: 'var(--muted)' }}>
        <p className="font-semibold">Loading Order #{orderId}...</p>
      </div>
    )
  }

  if (!order) {
    return (
      <div className="space-y-2 text-xs">
        <p style={{ color: 'var(--danger)' }}>Order #{orderId} not found.</p>
        <Button variant="ghost" className="w-full py-2 text-xs" onClick={openOrderRoom}>
          Open P2P Orders <ArrowRight className="size-3.5" />
        </Button>
      </div>
    )
  }

  const currency = hexToCurrency(order.currency)
  const country = countryByCurrency(currency)
  const statusInfo = STATUS_META[order.status] ?? { label: 'Unknown', tone: 'neutral' }
  const deadlineSec = Number(order.deadline)
  const remainingSec = deadlineSec - now
  const isPending = order.status === STATUS.PENDING
  const isPaid = order.status === STATUS.PAID
  const isFinal =
    order.status === STATUS.COMPLETED ||
    order.status === STATUS.CANCELLED ||
    order.status === STATUS.RESOLVED_BUYER ||
    order.status === STATUS.RESOLVED_SELLER ||
    order.status === STATUS.SETTLED

  const inGrace = isPending && remainingSec <= 0 && remainingSec > -300
  const expired = isPending && remainingSec <= -300
  const needsTransferId = inGrace || payerProofRequired

  const rawSellerDetails = vault.data?.sellerDetails?.accountDetails || order.paymentDetails || ''
  const parsedEntries = rawSellerDetails
    ? parseAccountDetailsEntries(rawSellerDetails, vault.data?.sellerDetails?.holderName ?? '')
    : []
  const sealedWaitingSignIn =
    order.detailsHash !== ZERO_BYTES32 && !vault.data?.sellerDetails && !isSignedIn && isParticipant

  const handleMarkPaid = async () => {
    if (!escrowAddress || !isBuyer) return
    const cleanRef = transferId.trim()
    if (needsTransferId && cleanRef.length < 3) {
      toast.error('Enter your transfer / transaction ID before marking paid.')
      return
    }
    let proofArg: `0x${string}` = ZERO_BYTES32
    if (cleanRef.length > 0) {
      if (isSignedIn) {
        setSealingProof(true)
        try {
          const sealed = await sealPayerProof({
            orderId: scopedId,
            transferId: cleanRef,
            senderName: senderName.trim() || 'Verified Buyer',
            last4: cleanRef.slice(-4),
          })
          proofArg = sealed.contentHash
        } catch (err) {
          toast.error(err instanceof BackendApiError ? err.message : 'Could not seal payment reference.')
          setSealingProof(false)
          return
        }
        setSealingProof(false)
      } else {
        proofArg = keccak256(toBytes(`payer:${scopedId.toString()}:${cleanRef}`))
      }
    }

    const ok = await run('markPaid', 'Mark as paid', () =>
      writeContractAsync({
        address: escrowAddress,
        abi: p2pEscrowAbi,
        functionName: 'markPaid',
        args: [order.rawId, proofArg],
        chainId: CHAIN_ID,
      }),
    )
    if (ok) {
      onSettled?.(`Marked Order #${order.rawId.toString()} (${asset}) as paid.`)
    }
  }

  const handleCancel = async () => {
    if (!escrowAddress) return
    const ok = await run('cancel', 'Cancel order', () =>
      writeContractAsync({
        address: escrowAddress,
        abi: p2pEscrowAbi,
        functionName: 'cancelOrder',
        args: [order.rawId],
        chainId: CHAIN_ID,
      }),
    )
    if (ok) {
      onSettled?.(`Cancelled Order #${order.rawId.toString()} (${asset}).`)
    }
  }

  const handleRelease = async () => {
    if (!escrowAddress || !isSeller || !sellerConfirmed) return
    const ok = await run('release', `Release ${asset}`, () =>
      writeContractAsync({
        address: escrowAddress,
        abi: p2pEscrowAbi,
        functionName: 'release',
        args: [order.rawId],
        chainId: CHAIN_ID,
      }),
    )
    if (ok) {
      onSettled?.(`Released ${formatUsdcAmount(order.amount, undefined, asset)} ${asset} for Order #${order.rawId.toString()}.`)
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CoinLogo symbol={asset} size={18} />
          <span className="display text-sm font-bold">
            Order #{order.rawId.toString()} · {formatUsdcAmount(order.amount, undefined, asset)} {asset}
          </span>
        </div>
        <span
          className="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
          style={{
            background:
              order.status === STATUS.COMPLETED
                ? 'rgba(16,185,129,0.14)'
                : isPaid
                  ? 'rgba(56,189,248,0.14)'
                  : isPending
                    ? 'rgba(245,158,11,0.14)'
                    : 'var(--fill-2)',
            borderColor:
              order.status === STATUS.COMPLETED
                ? 'rgba(16,185,129,0.4)'
                : isPaid
                  ? 'rgba(56,189,248,0.4)'
                  : isPending
                    ? 'rgba(245,158,11,0.4)'
                    : 'var(--border)',
            color:
              order.status === STATUS.COMPLETED
                ? '#10B981'
                : isPaid
                  ? '#38BDF8'
                  : isPending
                    ? '#F59E0B'
                    : 'var(--muted)',
          }}
        >
          {statusInfo.label}
        </span>
      </div>

      {/* Summary */}
      <div className="inner space-y-1.5 rounded-xl p-3">
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Fiat amount</span>
          <span className="font-bold tabular-nums">
            {country?.symbol ?? ''} {formatFiat(order.fiatAmountE6)} {currency}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Your role</span>
          <span className="font-semibold">{isBuyer ? 'Buyer' : isSeller ? 'Seller' : 'Viewer'}</span>
        </div>
        {isPending && (
          <div className="flex justify-between gap-2">
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--subtle)' }}>
              <Clock className="size-3" /> Time left
            </span>
            <span
              className="font-mono font-bold tabular-nums"
              style={{ color: remainingSec <= 0 ? 'var(--danger)' : 'var(--ink)' }}
            >
              {remainingSec > 0 ? formatCountdown(remainingSec) : inGrace ? '00:00 (Late recovery)' : 'Expired'}
            </span>
          </div>
        )}
      </div>

      {/* Seller Payment Details (shown to Buyer & Seller) */}
      {isParticipant && (isPending || isPaid) && (
        <div
          className="rounded-xl border p-3 space-y-2"
          style={{ background: 'var(--fill-2)', borderColor: 'var(--border)' }}
        >
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            <Lock className="size-3" style={{ color: 'var(--accent)' }} />
            Seller Receiving Details
          </p>

          {sealedWaitingSignIn ? (
            <div className="space-y-2">
              <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                Sign in with your wallet to decrypt sealed payment details.
              </p>
              <Button variant="ghost" className="w-full py-1.5 text-xs" loading={signingIn} onClick={() => void signIn()}>
                Sign in to view details
              </Button>
            </div>
          ) : parsedEntries.length > 0 ? (
            <div className="space-y-2">
              {parsedEntries.map((entry, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border p-2.5 space-y-1"
                  style={{ background: 'var(--fill-1)', borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{entry.methodName || 'Payment Account'}</span>
                    {entry.accountNumber && (
                      <button
                        type="button"
                        onClick={() => void copy(`acc-${idx}`, entry.accountNumber)}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold hover:bg-[var(--fill-2)]"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        {copiedKey === `acc-${idx}` ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                        Copy
                      </button>
                    )}
                  </div>
                  {entry.holderName && (
                    <p style={{ color: 'var(--muted)' }}>
                      Holder: <strong style={{ color: 'var(--ink)' }}>{entry.holderName}</strong>
                    </p>
                  )}
                  {entry.accountNumber && (
                    <p className="font-mono text-[11.5px] font-semibold" style={{ color: 'var(--accent)' }}>
                      {entry.accountNumber}
                    </p>
                  )}
                  {entry.bankOrType && <p style={{ color: 'var(--muted)' }}>{entry.bankOrType}</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
              {vault.isLoading ? 'Decrypting payment details...' : 'Open the Order Room to view payment details.'}
            </p>
          )}
        </div>
      )}

      {/* Buyer Pending Actions: Enter Transfer ID & Mark Paid */}
      {isBuyer && isPending && !expired && (
        <div className="space-y-2.5 rounded-xl border p-3" style={{ background: 'var(--fill-1)', borderColor: 'var(--border)' }}>
          {inGrace && (
            <p className="flex items-start gap-1.5 text-[11px]" style={{ color: 'var(--danger)' }}>
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              Time expired. Already paid? Enter your transfer ID now to submit within the 5-minute recovery window.
            </p>
          )}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
              Transfer / Transaction ID {needsTransferId ? '(Required)' : '(Optional, recommended)'}
            </label>
            <input
              value={transferId}
              onChange={(e) => setTransferId(e.target.value)}
              placeholder="e.g. TXN982341 / UTR / TrxID"
              maxLength={80}
              className="inner w-full rounded-lg bg-transparent px-3 py-2 text-xs outline-none"
            />
            <input
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="Your sender account name (optional)"
              maxLength={64}
              className="inner w-full rounded-lg bg-transparent px-3 py-2 text-xs outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="buy"
              className="py-2 text-xs"
              loading={sealingProof || (busy && pendingKey === 'markPaid')}
              disabled={busy || sealingProof}
              onClick={() => void handleMarkPaid()}
            >
              Mark as Paid
            </Button>
            <Button
              variant="ghost"
              className="py-2 text-xs"
              loading={busy && pendingKey === 'cancel'}
              disabled={busy || sealingProof}
              onClick={() => void handleCancel()}
            >
              Cancel Order
            </Button>
          </div>
        </div>
      )}

      {/* Seller Paid Actions: Verify & Release */}
      {isSeller && (isPaid || isPending) && (
        <div className="space-y-2.5 rounded-xl border p-3" style={{ background: 'var(--fill-1)', borderColor: 'var(--border)' }}>
          {isPaid && vault.data?.buyerPayer && (
            <div className="rounded-lg border p-2 text-[11px]" style={{ background: 'var(--fill-2)', borderColor: 'var(--border)' }}>
              <p className="font-bold text-sky-400">Buyer submitted payment proof:</p>
              <p className="mt-0.5">
                Ref: <span className="font-mono font-semibold">{vault.data.buyerPayer.transferId}</span>
                {vault.data.buyerPayer.senderName ? ` · Sender: ${vault.data.buyerPayer.senderName}` : ''}
              </p>
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-snug" style={{ color: 'var(--muted)' }}>
            <input
              type="checkbox"
              checked={sellerConfirmed}
              onChange={(e) => setSellerConfirmed(e.target.checked)}
              className="mt-0.5 accent-[#FF5A00]"
            />
            <span>
              I verified in my own bank/mobile wallet app that the full{' '}
              <strong style={{ color: 'var(--ink)' }}>
                {country?.symbol ?? ''} {formatFiat(order.fiatAmountE6)} {currency}
              </strong>{' '}
              arrived from the buyer&apos;s own account.
            </span>
          </label>
          <Button
            variant="buy"
            className="w-full py-2 text-xs"
            loading={busy && pendingKey === 'release'}
            disabled={!sellerConfirmed || busy}
            onClick={() => void handleRelease()}
          >
            <ShieldCheck className="size-3.5" /> Release {formatUsdcAmount(order.amount, undefined, asset)} {asset}
          </Button>
        </div>
      )}

      {/* Completed Banner */}
      {isFinal && (
        <div
          className="rounded-xl p-2.5 text-center font-semibold"
          style={{
            background: order.status === STATUS.COMPLETED ? 'rgba(16,185,129,0.12)' : 'var(--fill-2)',
            color: order.status === STATUS.COMPLETED ? '#10B981' : 'var(--muted)',
          }}
        >
          {order.status === STATUS.COMPLETED
            ? `Order completed — ${formatUsdcAmount(order.amount, undefined, asset)} ${asset} released!`
            : `Order status: ${statusInfo.label}`}
        </div>
      )}

      {/* Always-available link to full Order Room */}
      <Button variant="ghost" className="w-full py-2 text-xs" onClick={openOrderRoom}>
        Open Order Room (Chat / Receipt / Dispute) <ArrowRight className="size-3.5" />
      </Button>
    </div>
  )
}
