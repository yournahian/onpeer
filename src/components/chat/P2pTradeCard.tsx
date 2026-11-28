import { useMemo, useState } from 'react'
import { useAccount, usePublicClient, useReadContract } from 'wagmi'
import { parseEventLogs } from 'viem'
import { AlertTriangle, Check, CreditCard, Lock, MailCheck } from 'lucide-react'
import { toast } from 'sonner'
import { ConnectWalletCustom } from '@/components/TelegramWalletModal'
import { p2pEscrowAbi } from '@/abi/p2pEscrow'
import {
  CHAIN_ID,
  DETAILS_MAX_BYTES,
  DETAILS_MODE,
  SIDE_SELL,
  ZERO_BYTES32,
  countryByCurrency,
  encodeScopedId,
  fiatFor,
  formatFiat,
  formatPrice,
  formatUsdcAmount,
  getEscrowConfig,
  hasMethodBit,
  hexToCurrency,
  maskToMethods,
  truncateUtf8,
  type P2pAsset,
} from '@/lib/p2p'
import { parseUnitsExact } from '@/onchain-money'
import { useUsdcAllowance, useUsdcBalance } from '@/hooks/useEscrow'
import { useTx } from '@/hooks/useTx'
import { useEligibility } from '@/hooks/useEligibility'
import {
  formatSavedMethodLine,
  saveOrderChosenMethod,
  useP2pAccount,
  useSavedPaymentMethods,
  type SavedPaymentMethod,
} from '@/hooks/useAccount'
import { useVaultActions } from '@/hooks/useVault'
import { BackendApiError } from '@/lib/api'
import { Button } from '@/components/ui'
import { CoinLogo } from '@/components/logos'
import { P2pGateModal, type P2pGateReason } from '@/components/chat/P2pGateModal'
import { P2pOrderCard } from '@/components/chat/P2pOrderCard'

export function P2pTradeCard({
  asset,
  adId,
  amount,
  onNavigate,
  onSettled,
}: {
  asset: P2pAsset
  adId: string
  amount: string
  onNavigate?: () => void
  onSettled?: (text: string) => void
}) {
  const { address, isConnected } = useAccount()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const escrowCfg = getEscrowConfig(asset)
  const rawAdId = /^\d+$/.test(adId) ? BigInt(adId) : 0n

  const adQuery = useReadContract({
    address: escrowCfg.escrowAddress,
    abi: p2pEscrowAbi,
    functionName: 'getAd',
    args: [rawAdId],
    chainId: CHAIN_ID,
    query: { enabled: !!escrowCfg.escrowAddress && rawAdId > 0n },
  })

  const { isSignedIn, profile, signIn, signingIn } = useP2pAccount()
  const { methods: savedMethods, isLoading: methodsLoading } = useSavedPaymentMethods()
  const { blocked } = useEligibility(asset)
  const balance = useUsdcBalance(asset)
  const allowance = useUsdcAllowance(asset)
  const { runWithReceipt, approveUsdc, writeContractAsync, busy, pendingKey } = useTx(asset)
  const { sealDetails, bindOrderDetails } = useVaultActions()

  const [selectedSavedId, setSelectedSavedId] = useState<string | null>(null)
  const [sealing, setSealing] = useState(false)
  const [gateReason, setGateReason] = useState<P2pGateReason | null>(null)
  const [openedOrderId, setOpenedOrderId] = useState<string | null>(null)

  const ad = adQuery.data
  const currency = ad ? hexToCurrency(ad.currency) : ''
  const country = currency ? countryByCurrency(currency) : undefined
  const adMethods = useMemo(() => (ad ? maskToMethods(ad.paymentMask) : []), [ad])
  const userBuys = ad ? ad.side === SIDE_SELL : true
  const isSealedBuyAd = !!ad && !userBuys && ad.detailsMode !== DETAILS_MODE.PLAIN

  // Universal rule: both Buyer Taker and Seller Taker must use a Saved Payment Method matching the ad
  const matchingSaved = useMemo(
    () => (ad ? savedMethods.filter((m) => hasMethodBit(ad.paymentMask, m.methodBit)) : []),
    [savedMethods, ad],
  )

  const activeSaved: SavedPaymentMethod | null = useMemo(() => {
    if (selectedSavedId) {
      return matchingSaved.find((m) => m.id === selectedSavedId) ?? matchingSaved[0] ?? null
    }
    return matchingSaved[0] ?? null
  }, [matchingSaved, selectedSavedId])

  if (openedOrderId) {
    return (
      <P2pOrderCard
        asset={asset}
        orderId={openedOrderId}
        onNavigate={onNavigate}
        onSettled={onSettled}
      />
    )
  }

  if (adQuery.isLoading) {
    return <p className="text-xs" style={{ color: 'var(--muted)' }}>Loading Ad #{adId}...</p>
  }

  if (!ad || ad.maker === '0x0000000000000000000000000000000000000000') {
    return <p className="text-xs" style={{ color: 'var(--danger)' }}>Ad #{adId} is no longer available.</p>
  }

  let amountRaw = 0n
  try {
    amountRaw = parseUnitsExact(amount, escrowCfg.decimals)
  } catch {
    amountRaw = 0n
  }
  const fiatRaw = fiatFor(amountRaw, ad.priceE6, asset)
  const emailVerified = !!profile?.emailVerified
  const insufficientBalance = !userBuys && balance !== undefined && amountRaw > balance

  const handleConfirm = async () => {
    if (!isConnected || !address || !escrowCfg.escrowAddress) return
    if (!isSignedIn) {
      try {
        await signIn()
      } catch {
        toast.error('Wallet sign-in cancelled.')
      }
      return
    }
    if (!emailVerified) {
      setGateReason('email')
      return
    }
    if (!activeSaved) {
      setGateReason('payment')
      return
    }
    if (blocked) {
      toast.error(blocked)
      return
    }
    if (insufficientBalance) {
      toast.error(`Insufficient ${asset} balance.`)
      return
    }

    if (!userBuys && (allowance ?? 0n) < amountRaw) {
      const approved = await approveUsdc(amountRaw)
      if (!approved) return
    }

    let detailsHashArg: `0x${string}` = ZERO_BYTES32
    let plainDetailsArg = ''
    let sealedBlobId: string | null = null

    if (!userBuys) {
      const formatted = isSealedBuyAd
        ? formatSavedMethodLine(activeSaved, false).slice(0, 400)
        : truncateUtf8(formatSavedMethodLine(activeSaved, true), DETAILS_MAX_BYTES)
      if (isSealedBuyAd) {
        setSealing(true)
        try {
          const sealed = await sealDetails({
            kind: 'order_details',
            holderName: activeSaved.holderName.trim(),
            accountDetails: formatted,
          })
          sealedBlobId = sealed.id
          detailsHashArg = sealed.contentHash
        } catch (err) {
          toast.error(err instanceof BackendApiError ? err.message : 'Vault encryption cancelled.')
          setSealing(false)
          return
        }
        setSealing(false)
      } else {
        plainDetailsArg = formatted
      }
    }

    const receipt = await runWithReceipt('open', 'Open P2P order', () =>
      writeContractAsync({
        address: escrowCfg.escrowAddress!,
        abi: p2pEscrowAbi,
        functionName: 'openOrder',
        args: [rawAdId, amountRaw, ad.priceE6, detailsHashArg, plainDetailsArg],
        chainId: CHAIN_ID,
      }),
    )
    if (!receipt) return

    let minedRawId: bigint | undefined
    try {
      const parsed = parseEventLogs({
        abi: p2pEscrowAbi,
        eventName: 'OrderOpened',
        logs: receipt.logs,
      })
      minedRawId = parsed[0]?.args.orderId
    } catch {
      minedRawId = undefined
    }
    if (minedRawId === undefined && publicClient) {
      const ids = await publicClient
        .readContract({
          address: escrowCfg.escrowAddress,
          abi: p2pEscrowAbi,
          functionName: 'getUserOrderIds',
          args: [address],
        })
        .catch(() => [] as readonly bigint[])
      minedRawId = ids[ids.length - 1]
    }
    if (minedRawId !== undefined) {
      const scoped = encodeScopedId(asset, minedRawId)
      saveOrderChosenMethod(scoped, activeSaved.methodBit)
      if (sealedBlobId) {
        await bindOrderDetails(sealedBlobId, scoped)
      }
      setOpenedOrderId(minedRawId.toString())
      onSettled?.(`Opened P2P Order #${minedRawId.toString()} (${userBuys ? 'Buy' : 'Sell'} ${amount} ${asset}).`)
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <CoinLogo symbol={asset} size={18} />
          <span>
            {userBuys ? 'Buy' : 'Sell'} {amount} {asset}
          </span>
        </p>
        <span className="font-mono text-[11px]" style={{ color: 'var(--muted)' }}>
          Ad #{adId}
        </span>
      </div>

      <div className="inner space-y-1.5 rounded-xl p-3">
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>{userBuys ? 'You pay' : 'You receive'}</span>
          <span className="font-bold tabular-nums">
            {country?.symbol ?? ''} {formatFiat(fiatRaw)} {currency}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Rate</span>
          <span className="tabular-nums">
            {formatPrice(ad.priceE6)} {currency} / {asset}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Payment window</span>
          <span>{ad.windowMinutes} min</span>
        </div>
      </div>

      {/* Saved Payment Method Selector (Required for ALL roles) */}
      {isConnected && isSignedIn && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--muted)' }}>
            <CreditCard className="size-3.5" style={{ color: 'var(--accent)' }} />
            Your Saved Payment Method ({userBuys ? 'Paying from' : 'Receiving to'})
          </p>

          {!emailVerified && (
            <div
              className="flex items-center justify-between gap-2 rounded-xl border p-2.5"
              style={{
                background: 'color-mix(in srgb, var(--warn) 10%, var(--fill-1))',
                borderColor: 'color-mix(in srgb, var(--warn) 35%, var(--border))',
              }}
            >
              <span className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--warn)' }}>
                <MailCheck className="size-3.5 shrink-0" />
                Email verification required before trading.
              </span>
              <button
                type="button"
                onClick={() => setGateReason('email')}
                className="shrink-0 rounded-lg border px-2 py-1 text-[10px] font-bold"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Verify
              </button>
            </div>
          )}

          {methodsLoading ? (
            <p className="text-[11px]" style={{ color: 'var(--subtle)' }}>
              Loading saved payment methods...
            </p>
          ) : matchingSaved.length > 0 ? (
            <div className="space-y-1.5">
              {matchingSaved.map((m) => {
                const selected = activeSaved?.id === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedSavedId(m.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors"
                    style={{
                      background: selected ? 'color-mix(in srgb, var(--accent) 14%, var(--fill-2))' : 'var(--fill-1)',
                      borderColor: selected ? 'var(--accent)' : 'var(--border)',
                    }}
                  >
                    <div className="min-w-0">
                      <p className="font-bold">
                        {m.methodName} · <span className="font-mono">{m.accountNumber}</span>
                      </p>
                      <p className="truncate text-[10.5px]" style={{ color: 'var(--muted)' }}>
                        {m.holderName}
                        {m.bankOrBranch ? ` · ${m.bankOrBranch}` : ''}
                      </p>
                    </div>
                    {selected && <Check className="size-4 shrink-0 text-[#FF5A00]" />}
                  </button>
                )
              })}
            </div>
          ) : (
            <div
              className="flex items-center justify-between gap-2 rounded-xl border p-2.5"
              style={{
                background: 'color-mix(in srgb, var(--warn) 10%, var(--fill-1))',
                borderColor: 'color-mix(in srgb, var(--warn) 35%, var(--border))',
              }}
            >
              <span className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--warn)' }}>
                <AlertTriangle className="size-3.5 shrink-0" />
                No saved {adMethods.map((m) => m.name).join(' / ')} method found.
              </span>
              <button
                type="button"
                onClick={() => setGateReason('payment')}
                className="shrink-0 rounded-lg border px-2 py-1 text-[10px] font-bold"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Add
              </button>
            </div>
          )}
        </div>
      )}

      {blocked && (
        <p className="text-[11px]" style={{ color: 'var(--danger)' }}>
          {blocked}
        </p>
      )}
      {insufficientBalance && (
        <p className="text-[11px]" style={{ color: 'var(--danger)' }}>
          Insufficient balance ({formatUsdcAmount(balance ?? 0n, undefined, asset)} {asset} available).
        </p>
      )}

      {/* Primary Action */}
      {!isConnected ? (
        <ConnectWalletCustom>
          {({ show }) => (
            <Button className="w-full py-2 text-xs" onClick={show}>
              Connect Wallet
            </Button>
          )}
        </ConnectWalletCustom>
      ) : !isSignedIn ? (
        <Button className="w-full py-2 text-xs" loading={signingIn} onClick={() => void signIn()}>
          <Lock className="size-3.5" /> Sign in to Continue
        </Button>
      ) : (
        <Button
          variant="buy"
          className="w-full py-2.5 text-xs"
          loading={sealing || (busy && (pendingKey === 'open' || pendingKey === 'approve'))}
          disabled={busy || sealing || !!blocked || insufficientBalance}
          onClick={() => void handleConfirm()}
        >
          Confirm &amp; Open {userBuys ? 'Buy' : 'Sell'} Order
        </Button>
      )}

      <P2pGateModal
        open={gateReason !== null}
        reason={gateReason}
        currency={currency}
        requiredMethods={adMethods.map((m) => m.name)}
        onClose={() => setGateReason(null)}
        onNavigate={onNavigate}
      />
    </div>
  )
}
