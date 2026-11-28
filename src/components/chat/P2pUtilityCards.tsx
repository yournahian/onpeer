import { useState } from 'react'
import { useAccount } from 'wagmi'
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  ExternalLink,
  Lock,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserX,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { ConnectWalletCustom } from '@/components/TelegramWalletModal'
import { p2pEscrowAbi } from '@/abi/p2pEscrow'
import {
  CHAIN_ID,
  DEFAULT_TTL_HOURS,
  formatUsdcAmount,
  getEscrowConfig,
  merchantMarginFor,
  shortAddr,
  type P2pAsset,
} from '@/lib/p2p'
import { parseUnitsExact } from '@/onchain-money'
import { navigate } from '@/lib/router'
import { useNow, useUsdcAllowance, useUsdcBalance } from '@/hooks/useEscrow'
import { useEligibility } from '@/hooks/useEligibility'
import { useTx } from '@/hooks/useTx'
import { useKycStatus, useP2pAccount, useTelegramAlerts } from '@/hooks/useAccount'
import { useMyRelations } from '@/hooks/useSocial'
import { Button } from '@/components/ui'
import { CoinLogo } from '@/components/logos'

// ---------------------------------------------------------------------------
// 1. In-Chat Merchant Margin Card (Deposit / Request Withdraw / Withdraw / Cancel)
// ---------------------------------------------------------------------------

export function P2pMarginCard({
  action,
  asset,
  amount: initialAmount,
  onSettled,
}: {
  action: 'deposit' | 'request_withdraw' | 'withdraw' | 'cancel_withdraw'
  asset: P2pAsset
  amount?: string
  onSettled?: (text: string) => void
}) {
  const { isConnected } = useAccount()
  const cfg = getEscrowConfig(asset)
  const balance = useUsdcBalance(asset)
  const allowance = useUsdcAllowance(asset)
  const { account } = useEligibility(asset)
  const { run, approveUsdc, writeContractAsync, busy, pendingKey } = useTx(asset)
  const [amount, setAmount] = useState(initialAmount || (action === 'deposit' ? '100' : ''))
  const [doneText, setDoneText] = useState<string | null>(null)

  const parsedAmount = (() => {
    try {
      return amount ? parseUnitsExact(amount, cfg.decimals) : 0n
    } catch {
      return 0n
    }
  })()

  const nowSec = useNow()
  const unlockAt = account ? Number(account.withdrawalUnlockAt) : 0
  const pendingWithdraw = account?.pendingWithdrawal ?? 0n
  const withdrawReady = pendingWithdraw > 0n && unlockAt > 0 && nowSec >= unlockAt

  const handleAction = async () => {
    if (!cfg.escrowAddress) return
    if (action === 'deposit') {
      if (parsedAmount <= 0n) {
        toast.error('Enter a valid deposit amount.')
        return
      }
      if ((allowance ?? 0n) < parsedAmount) {
        const ok = await approveUsdc(parsedAmount)
        if (!ok) return
      }
      const ok = await run('depositMargin', 'Deposit margin', () =>
        writeContractAsync({
          address: cfg.escrowAddress!,
          abi: p2pEscrowAbi,
          functionName: 'depositMargin',
          args: [parsedAmount],
          chainId: CHAIN_ID,
        }),
      )
      if (ok) {
        const msg = `Deposited ${amount} ${asset} merchant margin.`
        setDoneText(msg)
        onSettled?.(msg)
      }
    } else if (action === 'request_withdraw') {
      const reqAmt = parsedAmount > 0n ? parsedAmount : account?.margin ?? 0n
      if (reqAmt <= 0n) {
        toast.error('No margin available to withdraw.')
        return
      }
      const ok = await run('requestWithdraw', 'Request margin withdrawal', () =>
        writeContractAsync({
          address: cfg.escrowAddress!,
          abi: p2pEscrowAbi,
          functionName: 'requestMarginWithdrawal',
          args: [reqAmt],
          chainId: CHAIN_ID,
        }),
      )
      if (ok) {
        const msg = `Requested withdrawal of ${formatUsdcAmount(reqAmt, undefined, asset)} ${asset} (7-day timelock started).`
        setDoneText(msg)
        onSettled?.(msg)
      }
    } else if (action === 'withdraw') {
      const ok = await run('withdrawMargin', 'Withdraw margin', () =>
        writeContractAsync({
          address: cfg.escrowAddress!,
          abi: p2pEscrowAbi,
          functionName: 'completeMarginWithdrawal',
          chainId: CHAIN_ID,
        }),
      )
      if (ok) {
        const msg = `Withdrew unlocked ${asset} merchant margin to your wallet.`
        setDoneText(msg)
        onSettled?.(msg)
      }
    } else {
      const ok = await run('cancelWithdraw', 'Cancel withdrawal', () =>
        writeContractAsync({
          address: cfg.escrowAddress!,
          abi: p2pEscrowAbi,
          functionName: 'cancelMarginWithdrawal',
          chainId: CHAIN_ID,
        }),
      )
      if (ok) {
        const msg = `Cancelled pending ${asset} margin withdrawal.`
        setDoneText(msg)
        onSettled?.(msg)
      }
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <CoinLogo symbol={asset} size={18} />
          <span>Merchant Margin ({asset})</span>
        </p>
        {account?.merchant && (
          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
            Verified Merchant
          </span>
        )}
      </div>

      <div className="inner space-y-1.5 rounded-xl p-3">
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Current margin</span>
          <span className="font-bold tabular-nums">
            {formatUsdcAmount(account?.margin ?? 0n, undefined, asset)} {asset}
          </span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Wallet balance</span>
          <span className="tabular-nums">
            {formatUsdcAmount(balance ?? 0n, undefined, asset)} {asset}
          </span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Merchant threshold</span>
          <span className="tabular-nums">
            {formatUsdcAmount(merchantMarginFor(asset), undefined, asset)} {asset}
          </span>
        </div>
        {pendingWithdraw > 0n && (
          <div className="flex justify-between">
            <span style={{ color: 'var(--subtle)' }}>Pending withdrawal</span>
            <span className="tabular-nums">
              {formatUsdcAmount(pendingWithdraw, undefined, asset)} {asset} ({withdrawReady ? 'Ready' : `Unlocks ${new Date(unlockAt * 1000).toLocaleDateString()}`})
            </span>
          </div>
        )}
      </div>

      {(action === 'deposit' || action === 'request_withdraw') && !doneText && (
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
          placeholder={`Amount in ${asset}`}
          className="inner w-full rounded-xl bg-transparent px-3 py-2 text-xs outline-none"
        />
      )}

      {doneText ? (
        <p className="rounded-xl p-2.5 font-semibold" style={{ background: 'rgba(16,185,129,0.12)', color: '#10B981' }}>
          <Check className="mr-1 inline size-3.5" />
          {doneText}
        </p>
      ) : !isConnected ? (
        <ConnectWalletCustom>
          {({ show }) => (
            <Button className="w-full py-2 text-xs" onClick={show}>
              Connect Wallet
            </Button>
          )}
        </ConnectWalletCustom>
      ) : (
        <Button
          variant="buy"
          className="w-full py-2.5 text-xs"
          loading={busy}
          disabled={busy || (action === 'withdraw' && !withdrawReady)}
          onClick={() => void handleAction()}
        >
          <Wallet className="size-3.5" />
          {action === 'deposit'
            ? `Confirm & Deposit ${amount || '0'} ${asset}`
            : action === 'request_withdraw'
              ? `Request Withdrawal (${amount || 'All'} ${asset})`
              : action === 'withdraw'
                ? withdrawReady
                  ? `Withdraw Unlocked ${asset}`
                  : 'Withdrawal Still Locked (7d)'
                : 'Cancel Pending Withdrawal'}
        </Button>
      )}
      {pendingKey && busy && (
        <p className="text-center text-[10.5px]" style={{ color: 'var(--subtle)' }}>
          Confirm in your wallet...
        </p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. In-Chat KYC Status & Start Verification Card
// ---------------------------------------------------------------------------

export function P2pKycCard({ onNavigate }: { onNavigate?: () => void }) {
  const { isConnected } = useAccount()
  const { isSignedIn, signIn, signingIn } = useP2pAccount()
  const { data, isLoading, startKyc, starting } = useKycStatus()
  const [sessionUrl, setSessionUrl] = useState<string | null>(null)

  const handleStart = async () => {
    try {
      const res = await startKyc({ consent: true })
      setSessionUrl(res.url)
      window.open(res.url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start KYC session.')
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <ShieldCheck className="size-4 text-[#FF5A00]" />
          <span>Identity Verification (KYC)</span>
        </p>
        {data && (
          <span
            className="rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase"
            style={{
              background: data.kycStatus === 'approved' ? 'rgba(16,185,129,0.14)' : 'var(--fill-2)',
              borderColor: data.kycStatus === 'approved' ? 'rgba(16,185,129,0.4)' : 'var(--border)',
              color: data.kycStatus === 'approved' ? '#10B981' : 'var(--muted)',
            }}
          >
            {data.kycStatus}
          </span>
        )}
      </div>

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
          <Lock className="size-3.5" /> Sign in to Check KYC
        </Button>
      ) : isLoading ? (
        <p style={{ color: 'var(--muted)' }}>Loading KYC status...</p>
      ) : (
        <>
          <div className="inner space-y-1.5 rounded-xl p-3">
            <div className="flex justify-between">
              <span style={{ color: 'var(--subtle)' }}>KYC Level</span>
              <span className="font-bold">Level {data?.kycLevel ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--subtle)' }}>On-chain verified</span>
              <span className="font-semibold">{data?.onchainVerified ? 'Yes' : 'No'}</span>
            </div>
            {data?.kycExpiresAt && (
              <div className="flex justify-between">
                <span style={{ color: 'var(--subtle)' }}>Expires</span>
                <span>{new Date(data.kycExpiresAt).toLocaleDateString()}</span>
              </div>
            )}
          </div>

          {data?.kycStatus !== 'approved' && (
            <Button variant="buy" className="w-full py-2 text-xs" loading={starting} onClick={() => void handleStart()}>
              Start Didit KYC Verification <ExternalLink className="size-3.5" />
            </Button>
          )}

          {sessionUrl && (
            <a
              href={sessionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1 text-xs font-semibold text-[#FF5A00]"
            >
              Open verification tab <ExternalLink className="size-3" />
            </a>
          )}

          <Button
            variant="ghost"
            className="w-full py-2 text-xs"
            onClick={() => {
              navigate('/p2p?tab=account')
              onNavigate?.()
            }}
          >
            Open KYC Center <ArrowRight className="size-3.5" />
          </Button>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 3. In-Chat Manage My Ad Card (Pause / Resume / Refresh / Close)
// ---------------------------------------------------------------------------

export function P2pManageAdCard({
  asset,
  adId,
  action,
  onSettled,
}: {
  asset: P2pAsset
  adId: string
  action: 'pause' | 'resume' | 'refresh' | 'close'
  onSettled?: (text: string) => void
}) {
  const { isConnected } = useAccount()
  const cfg = getEscrowConfig(asset)
  const { run, writeContractAsync, busy } = useTx(asset)
  const [done, setDone] = useState(false)
  const rawId = /^\d+$/.test(adId) ? BigInt(adId) : 0n
  const verb = action === 'pause' ? 'Pause' : action === 'resume' ? 'Resume' : action === 'refresh' ? 'Refresh' : 'Close'

  const handleConfirm = async () => {
    if (!cfg.escrowAddress || rawId <= 0n) return
    const ok = await run(`ad-${action}-${adId}`, `${verb} ad #${adId}`, () => {
      if (action === 'pause' || action === 'resume') {
        return writeContractAsync({
          address: cfg.escrowAddress!,
          abi: p2pEscrowAbi,
          functionName: 'setAdPaused',
          args: [rawId, action === 'pause'],
          chainId: CHAIN_ID,
        })
      }
      if (action === 'refresh') {
        return writeContractAsync({
          address: cfg.escrowAddress!,
          abi: p2pEscrowAbi,
          functionName: 'refreshAd',
          args: [rawId, DEFAULT_TTL_HOURS],
          chainId: CHAIN_ID,
        })
      }
      return writeContractAsync({
        address: cfg.escrowAddress!,
        abi: p2pEscrowAbi,
        functionName: 'closeAd',
        args: [rawId],
        chainId: CHAIN_ID,
      })
    })
    if (ok) {
      setDone(true)
      onSettled?.(`${verb}d ${asset} Ad #${adId}.`)
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <p className="flex items-center gap-1.5 text-sm font-bold">
        <CoinLogo symbol={asset} size={18} />
        <span>
          {verb} {asset} Ad #{adId}
        </span>
      </p>
      {done ? (
        <p className="rounded-xl p-2.5 font-semibold" style={{ background: 'rgba(16,185,129,0.12)', color: '#10B981' }}>
          <Check className="mr-1 inline size-3.5" />
          Ad #{adId} updated successfully!
        </p>
      ) : !isConnected ? (
        <ConnectWalletCustom>
          {({ show }) => (
            <Button className="w-full py-2 text-xs" onClick={show}>
              Connect Wallet
            </Button>
          )}
        </ConnectWalletCustom>
      ) : (
        <Button variant={action === 'close' ? 'ghost' : 'buy'} className="w-full py-2 text-xs" loading={busy} onClick={() => void handleConfirm()}>
          Confirm &amp; {verb} Ad #{adId}
        </Button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 4. In-Chat Social Action Card (Follow / Unfollow / Block / Unblock)
// ---------------------------------------------------------------------------

export function P2pSocialCard({
  relation,
  active,
  targetWallet,
  targetLabel,
  onSettled,
}: {
  relation: 'follow' | 'block'
  active: boolean
  targetWallet: `0x${string}`
  targetLabel: string
  onSettled?: (text: string) => void
}) {
  const { isConnected } = useAccount()
  const { isSignedIn, signIn, signingIn } = useP2pAccount()
  const { setRelation, updating } = useMyRelations()
  const [done, setDone] = useState(false)

  const verb = relation === 'follow' ? (active ? 'Follow' : 'Unfollow') : active ? 'Block' : 'Unblock'

  const handleConfirm = async () => {
    try {
      await setRelation({ target: targetWallet, kind: relation, active })
      setDone(true)
      const msg = `${verb}ed ${targetLabel} (${shortAddr(targetWallet)}).`
      toast.success(msg)
      onSettled?.(msg)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed.')
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <div className="flex items-center gap-2">
        {relation === 'follow' ? (
          active ? <UserCheck className="size-4 text-emerald-400" /> : <UserMinus className="size-4 text-amber-400" />
        ) : (
          <UserX className="size-4 text-rose-400" />
        )}
        <p className="text-sm font-bold">
          {verb} {targetLabel}
        </p>
      </div>
      <p className="font-mono text-[11px]" style={{ color: 'var(--muted)' }}>
        {targetWallet}
      </p>

      {done ? (
        <p className="rounded-xl p-2.5 font-semibold" style={{ background: 'rgba(16,185,129,0.12)', color: '#10B981' }}>
          <Check className="mr-1 inline size-3.5" />
          Updated: {verb}ed {targetLabel}.
        </p>
      ) : !isConnected ? (
        <ConnectWalletCustom>
          {({ show }) => (
            <Button className="w-full py-2 text-xs" onClick={show}>
              Connect Wallet
            </Button>
          )}
        </ConnectWalletCustom>
      ) : !isSignedIn ? (
        <Button className="w-full py-2 text-xs" loading={signingIn} onClick={() => void signIn()}>
          <Lock className="size-3.5" /> Sign in to Confirm
        </Button>
      ) : (
        <Button variant="buy" className="w-full py-2 text-xs" loading={updating} onClick={() => void handleConfirm()}>
          Confirm {verb}
        </Button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 5. In-Chat Account Controls Card (Notification Settings & Restrictions Center)
// ---------------------------------------------------------------------------

export function P2pAccountCard({
  section,
  onNavigate,
  onSettled,
}: {
  section: 'notifications' | 'restrictions'
  onNavigate?: () => void
  onSettled?: (text: string) => void
}) {
  const { isConnected } = useAccount()
  const { isSignedIn, profile, signIn, signingIn, saveAccount, saving } = useP2pAccount()
  const tg = useTelegramAlerts()
  const { account } = useEligibility('USDC')
  const usdcCfg = getEscrowConfig('USDC')
  const allowance = useUsdcAllowance('USDC')
  const { run, approveUsdc, writeContractAsync, busy } = useTx('USDC')
  const nowSec = useNow()

  if (section === 'notifications') {
    const toggleEmail = async () => {
      if (!profile) return
      try {
        await saveAccount({ emailOptIn: !profile.emailOptIn })
        toast.success(!profile.emailOptIn ? 'Email alerts enabled' : 'Email alerts paused')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not update email alerts.')
      }
    }

    const toggleTg = async () => {
      if (!tg.status?.linked) {
        navigate('/p2p?tab=account&section=notifications')
        onNavigate?.()
        return
      }
      try {
        await tg.setOptIn(!tg.status.optIn)
        toast.success(!tg.status.optIn ? 'Telegram alerts enabled' : 'Telegram alerts paused')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not update Telegram alerts.')
      }
    }

    return (
      <div className="space-y-3 text-xs" aria-live="polite">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <Bell className="size-4 text-[#FF5A00]" />
          <span>Notification Settings</span>
        </p>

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
            <Lock className="size-3.5" /> Sign in to Manage Alerts
          </Button>
        ) : (
          <div className="space-y-2">
            <div className="inner flex items-center justify-between gap-2 rounded-xl p-3">
              <div>
                <p className="font-bold">Email Alerts</p>
                <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                  {profile?.emailVerified ? profile.emailMasked || 'Verified' : 'Email not verified yet'}
                </p>
              </div>
              <Button
                variant={profile?.emailOptIn ? 'buy' : 'ghost'}
                className="px-3 py-1.5 text-xs"
                loading={saving}
                disabled={!profile?.emailVerified}
                onClick={() => void toggleEmail()}
              >
                {profile?.emailOptIn ? 'ON' : 'OFF'}
              </Button>
            </div>

            <div className="inner flex items-center justify-between gap-2 rounded-xl p-3">
              <div>
                <p className="font-bold">Telegram Bot Alerts</p>
                <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                  {tg.status?.linked ? `@${tg.status.username || 'Linked'}` : 'Not linked yet'}
                </p>
              </div>
              <Button
                variant={tg.status?.optIn ? 'buy' : 'ghost'}
                className="px-3 py-1.5 text-xs"
                loading={tg.updatingOptIn}
                onClick={() => void toggleTg()}
              >
                {!tg.status?.linked ? 'Link' : tg.status.optIn ? 'ON' : 'OFF'}
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // Restrictions Removal Center
  const debt = account?.totalDebt ?? 0n
  const cooldownUntil = account ? Number(account.bannedUntil) : 0
  const inCooldown = cooldownUntil > nowSec

  const handleRepayDebt = async () => {
    if (!usdcCfg.escrowAddress || debt <= 0n) return
    if ((allowance ?? 0n) < debt) {
      const ok = await approveUsdc(debt)
      if (!ok) return
    }
    const ok = await run('repayDebt', 'Repay bond debt', () =>
      writeContractAsync({
        address: usdcCfg.escrowAddress!,
        abi: p2pEscrowAbi,
        functionName: 'repayDebt',
        args: [debt],
        chainId: CHAIN_ID,
      }),
    )
    if (ok) {
      onSettled?.(`Repaid ${formatUsdcAmount(debt, undefined, 'USDC')} USDC bond debt.`)
    }
  }

  return (
    <div className="space-y-3 text-xs" aria-live="polite">
      <p className="flex items-center gap-1.5 text-sm font-bold">
        <AlertTriangle className="size-4 text-amber-400" />
        <span>Restrictions Removal Center</span>
      </p>

      <div className="inner space-y-1.5 rounded-xl p-3">
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Account restricted</span>
          <span className="font-bold">{account?.restricted ? 'Yes' : 'No'}</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Cancel strikes (24h)</span>
          <span className="tabular-nums">{account?.strikes ?? 0} / 3</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Cooldown</span>
          <span>{inCooldown ? `Until ${new Date(cooldownUntil * 1000).toLocaleTimeString()}` : 'None'}</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--subtle)' }}>Unpaid bond debt</span>
          <span className="font-bold tabular-nums">{formatUsdcAmount(debt, undefined, 'USDC')} USDC</span>
        </div>
      </div>

      {debt > 0n && isConnected && (
        <Button variant="buy" className="w-full py-2 text-xs" loading={busy} onClick={() => void handleRepayDebt()}>
          Repay {formatUsdcAmount(debt, undefined, 'USDC')} USDC Debt
        </Button>
      )}

      <Button
        variant="ghost"
        className="w-full py-2 text-xs"
        onClick={() => {
          navigate('/p2p?tab=account&section=restrictions')
          onNavigate?.()
        }}
      >
        Open Full Restrictions Center <ArrowRight className="size-3.5" />
      </Button>
    </div>
  )
}
