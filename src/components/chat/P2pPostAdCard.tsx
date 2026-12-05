import { useMemo, useState } from 'react'
import { useAccount, usePublicClient } from 'wagmi'
import { keccak256, parseEventLogs, toBytes } from 'viem'
import { AlertTriangle, ArrowRight, Check, CreditCard, Lock, MailCheck } from 'lucide-react'
import { toast } from 'sonner'
import { ConnectWalletCustom } from '@/components/TelegramWalletModal'
import { p2pEscrowAbi } from '@/abi/p2pEscrow'
import {
  BUY_AD_MIN_COMPLETED,
  CHAIN_ID,
  DETAILS_MAX_BYTES,
  DETAILS_MODE,
  SIDE_BUY,
  SIDE_SELL,
  ZERO_BYTES32,
  bitsToMask,
  countryByCurrency,
  currencyToHex,
  encodeScopedId,
  formatUsdcAmount,
  getEscrowConfig,
  merchantMarginFor,
  methodsForCountry,
  truncateUtf8,
  type P2pAsset,
} from '@/lib/p2p'
import { parseUnitsExact } from '@/onchain-money'
import { navigate } from '@/lib/router'
import { useListingFee, usePrivacySwitches, useUsdcAllowance, useUsdcBalance } from '@/hooks/useEscrow'
import { useTx } from '@/hooks/useTx'
import { useEligibility } from '@/hooks/useEligibility'
import {
  formatSavedMethodLine,
  useP2pAccount,
  useSavedPaymentMethods,
  type SavedPaymentMethod,
} from '@/hooks/useAccount'
import { useVaultActions } from '@/hooks/useVault'
import { BackendApiError } from '@/lib/api'
import { Button } from '@/components/ui'
import { CoinLogo } from '@/components/logos'
import { P2pGateModal, type P2pGateReason } from '@/components/chat/P2pGateModal'

export function P2pPostAdCard({
  side,
  asset,
  currency,
  price,
  totalAmount,
  minAmount,
  maxAmount,
  paymentMethods,
  windowMinutes,
  ttlHours,
  onNavigate,
  onSettled,
}: {
  side: 'sell' | 'buy'
  asset: P2pAsset
  currency: string
  price: string
  totalAmount: string
  minAmount: string
  maxAmount: string
  paymentMethods: string[]
  windowMinutes: number
  ttlHours: number
  onNavigate?: () => void
  onSettled?: (text: string) => void
}) {
  const { address, isConnected } = useAccount()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const escrowCfg = getEscrowConfig(asset)
  const country = countryByCurrency(currency)
  const marketMethods = useMemo(() => (country ? methodsForCountry(country.code) : []), [country])
  const marketBits = useMemo(() => new Set(marketMethods.map((m) => m.bit)), [marketMethods])

  const { isSignedIn, profile, signIn, signingIn } = useP2pAccount()
  const { methods: savedMethods, isLoading: methodsLoading } = useSavedPaymentMethods()
  const { blocked, account } = useEligibility(asset)
  const balance = useUsdcBalance(asset)
  const allowance = useUsdcAllowance(asset)
  const listingFee = useListingFee(asset)
  const { sealedEnabled } = usePrivacySwitches(asset)
  const { runWithReceipt, approveUsdc, writeContractAsync, busy, pendingKey } = useTx(asset)
  const { sealDetails, bindAdDetails } = useVaultActions()

  // Saved payment methods belonging to this country/currency market
  const marketSaved = useMemo(
    () => savedMethods.filter((m) => marketBits.has(m.methodBit)),
    [savedMethods, marketBits],
  )

  const defaultSelectedIds = useMemo(() => {
    if (marketSaved.length === 0) return []
    if (paymentMethods.length > 0) {
      const wanted = paymentMethods.map((p) => p.toLowerCase())
      const hits = marketSaved.filter((m) => wanted.some((w) => m.methodName.toLowerCase().includes(w)))
      if (hits.length > 0) return hits.map((m) => m.id)
    }
    return [marketSaved[0]!.id]
  }, [marketSaved, paymentMethods])

  const [selectedIds, setSelectedIds] = useState<string[] | null>(null)
  const [sealing, setSealing] = useState(false)
  const [gateReason, setGateReason] = useState<P2pGateReason | null>(null)
  const [publishedAdId, setPublishedAdId] = useState<string | null>(null)

  const activeIds = selectedIds ?? defaultSelectedIds
  const activeSavedMethods: SavedPaymentMethod[] = useMemo(
    () => marketSaved.filter((m) => activeIds.includes(m.id)),
    [marketSaved, activeIds],
  )

  const toggleSaved = (id: string) => {
    const cur = activeIds
    setSelectedIds(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])
  }

  const isSell = side === 'sell'
  const priceE6 = useMemo(() => {
    try {
      return parseUnitsExact(price, 6)
    } catch {
      return 0n
    }
  }, [price])
  const totalRaw = useMemo(() => {
    try {
      return parseUnitsExact(totalAmount, escrowCfg.decimals)
    } catch {
      return 0n
    }
  }, [totalAmount, escrowCfg.decimals])
  const minRaw = useMemo(() => {
    try {
      return parseUnitsExact(minAmount, escrowCfg.decimals)
    } catch {
      return 0n
    }
  }, [minAmount, escrowCfg.decimals])
  const maxRaw = useMemo(() => {
    try {
      return parseUnitsExact(maxAmount, escrowCfg.decimals)
    } catch {
      return 0n
    }
  }, [maxAmount, escrowCfg.decimals])

  const requiredCrypto = (isSell ? totalRaw : 0n) + listingFee
  const insufficientBalance = balance !== undefined && requiredCrypto > balance
  const buyAdBlocked =
    !isSell &&
    isConnected &&
    !!account &&
    !account.merchant &&
    account.ordersCompleted < BUY_AD_MIN_COMPLETED
  const emailVerified = !!profile?.emailVerified

  if (publishedAdId) {
    return (
      <div className="space-y-3 text-xs">
        <div
          className="rounded-xl p-3 font-semibold"
          style={{ background: 'rgba(16,185,129,0.12)', color: '#10B981' }}
        >
          <p className="flex items-center gap-1.5">
            <Check className="size-4" />
            {isSell ? 'Sell' : 'Buy'} Ad #{publishedAdId} published ({totalAmount} {asset} @ {country?.symbol ?? ''}
            {price} {currency})!
          </p>
        </div>
        <Button
          variant="ghost"
          className="w-full py-2 text-xs"
          onClick={() => {
            navigate('/p2p?tab=ads')
            onNavigate?.()
          }}
        >
          Manage My Ads <ArrowRight className="size-3.5" />
        </Button>
      </div>
    )
  }

  const handlePublish = async () => {
    if (!isConnected || !address || !escrowCfg.escrowAddress || !country) return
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
    if (marketSaved.length === 0 || activeSavedMethods.length === 0) {
      setGateReason('payment')
      return
    }
    if (blocked) {
      toast.error(blocked)
      return
    }
    if (buyAdBlocked) {
      toast.error(
        `Buy ads require Merchant Margin >= ${formatUsdcAmount(merchantMarginFor(asset), undefined, asset)} ${asset} or ${BUY_AD_MIN_COMPLETED}+ qualifying trades (>= 10 ${asset} each with different counterparties; you have ${account.ordersCompleted}).`,
      )
      return
    }
    if (insufficientBalance) {
      toast.error(`Insufficient ${asset} balance.`)
      return
    }

    if (requiredCrypto > 0n && (allowance ?? 0n) < requiredCrypto) {
      const ok = await approveUsdc(requiredCrypto)
      if (!ok) return
    }

    const uniqueBits = Array.from(new Set(activeSavedMethods.map((m) => m.methodBit)))
    let modeArg: number = DETAILS_MODE.PLAIN
    let hashArg: `0x${string}` = ZERO_BYTES32
    let detailsArg = ''
    let sealedBlobId: string | null = null

    if (sealedEnabled) {
      modeArg = DETAILS_MODE.AUTO
      if (isSell) {
        setSealing(true)
        try {
          const serialized = activeSavedMethods.map((m) => formatSavedMethodLine(m, false)).join('\n')
          const res = await sealDetails({
            kind: 'ad_details',
            holderName: activeSavedMethods[0]!.holderName.trim(),
            accountDetails: serialized,
            notes: '',
          })
          sealedBlobId = res.id
          hashArg = res.contentHash
        } catch (err) {
          toast.error(err instanceof BackendApiError ? err.message : 'Vault encryption cancelled.')
          setSealing(false)
          return
        }
        setSealing(false)
      } else {
        hashArg = keccak256(toBytes(`buy-ad-mode2:${address.toLowerCase()}:`))
      }
    } else if (isSell) {
      const block = activeSavedMethods.map((m) => formatSavedMethodLine(m, true)).join('\n')
      detailsArg = truncateUtf8(block, DETAILS_MAX_BYTES)
    }

    const receipt = await runWithReceipt('createAd', 'Post P2P ad', () =>
      writeContractAsync({
        address: escrowCfg.escrowAddress!,
        abi: p2pEscrowAbi,
        functionName: 'createAd',
        args: [
          isSell ? SIDE_SELL : SIDE_BUY,
          currencyToHex(country.currency),
          priceE6,
          totalRaw,
          minRaw,
          maxRaw,
          bitsToMask(uniqueBits),
          windowMinutes,
          0,
          ttlHours,
          modeArg,
          hashArg,
          detailsArg,
        ],
        chainId: CHAIN_ID,
      }),
    )
    if (!receipt) return

    let minedRawId: bigint | undefined
    try {
      const parsed = parseEventLogs({
        abi: p2pEscrowAbi,
        eventName: 'AdCreated',
        logs: receipt.logs,
      })
      minedRawId = parsed[0]?.args.adId
    } catch {
      minedRawId = undefined
    }
    if (minedRawId === undefined && publicClient) {
      const ids = await publicClient
        .readContract({
          address: escrowCfg.escrowAddress,
          abi: p2pEscrowAbi,
          functionName: 'getUserAdIds',
          args: [address],
        })
        .catch(() => [] as readonly bigint[])
      minedRawId = ids[ids.length - 1]
    }
    if (minedRawId !== undefined) {
      if (sealedBlobId) {
        await bindAdDetails(sealedBlobId, encodeScopedId(asset, minedRawId))
      }
      setPublishedAdId(minedRawId.toString())
      onSettled?.(`Published ${isSell ? 'Sell' : 'Buy'} Ad #${minedRawId.toString()} (${totalAmount} ${asset}).`)
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <CoinLogo symbol={asset} size={18} />
          <span>
            Post {isSell ? 'Sell' : 'Buy'} Ad · {totalAmount} {asset}
          </span>
        </p>
        <span className="font-mono text-[11px]" style={{ color: 'var(--muted)' }}>
          {currency}
        </span>
      </div>

      <div className="inner space-y-1.5 rounded-xl p-3">
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Price</span>
          <span className="font-bold tabular-nums">
            {country?.symbol ?? ''} {price} {currency} / {asset}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Order limits</span>
          <span className="tabular-nums">
            {minAmount} – {maxAmount} {asset}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Window / Expiry</span>
          <span>
            {windowMinutes}m · {ttlHours}h
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span style={{ color: 'var(--subtle)' }}>Listing fee</span>
          <span className="tabular-nums">
            {formatUsdcAmount(listingFee, undefined, asset)} {asset} (0% trade fee)
          </span>
        </div>
      </div>

      {/* Saved Payment Methods Selector (Required for BOTH Seller Maker & Buyer Maker) */}
      {isConnected && isSignedIn && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--muted)' }}>
            <CreditCard className="size-3.5" style={{ color: 'var(--accent)' }} />
            Select Saved Payment Method(s) for {currency}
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
                Email verification required before posting ads.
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
          ) : marketSaved.length > 0 ? (
            <div className="space-y-1.5">
              {marketSaved.map((m) => {
                const selected = activeIds.includes(m.id)
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleSaved(m.id)}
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
                No saved {currency} payment methods found.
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
      {buyAdBlocked && (
        <p className="text-[11px]" style={{ color: 'var(--danger)' }}>
          Buy ads require Merchant Margin or {BUY_AD_MIN_COMPLETED}+ qualifying trades (unique counterparties).
        </p>
      )}
      {insufficientBalance && (
        <p className="text-[11px]" style={{ color: 'var(--danger)' }}>
          Insufficient balance ({formatUsdcAmount(requiredCrypto, undefined, asset)} {asset} needed including listing fee).
        </p>
      )}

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
          loading={sealing || (busy && (pendingKey === 'createAd' || pendingKey === 'approve'))}
          disabled={busy || sealing || !!blocked || buyAdBlocked || insufficientBalance}
          onClick={() => void handlePublish()}
        >
          Confirm &amp; Publish {isSell ? 'Sell' : 'Buy'} Ad
        </Button>
      )}

      <P2pGateModal
        open={gateReason !== null}
        reason={gateReason}
        currency={currency}
        requiredMethods={paymentMethods.length > 0 ? paymentMethods : marketMethods.map((m) => m.name)}
        onClose={() => setGateReason(null)}
        onNavigate={onNavigate}
      />
    </div>
  )
}
