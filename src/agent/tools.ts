import { erc20Abi, type Address, type PublicClient } from 'viem'
import { p2pEscrowAbi } from '@/abi/p2pEscrow'
import { getUsdc } from '@/onchain-facts'
import { formatUnitsFixed } from '@/onchain-money'
import { ACTIVE_ARC_CHAIN, ARC_NETWORK_LABEL } from '@/lib/network'
import {
  SWAP_TOKEN_ADDRESS,
  SWAP_TOKEN_DECIMALS,
  defaultSwapCounterpart,
  type SwapToken,
} from '@/hooks/useSwapFlow'
import {
  BRIDGE_CHAINS as ACTIVE_BRIDGE_CHAINS,
  BRIDGE_TOKEN_DECIMALS,
  type BridgeChainName,
  type BridgeToken,
} from '@/hooks/useBridgeFlow'
import {
  CHAIN_ID,
  COUNTRIES,
  ESCROW_ADDRESS,
  SIDE_BUY,
  SIDE_SELL,
  STATUS,
  STATUS_META,
  VISIBLE_P2P_ASSETS,
  countryByCurrency,
  encodeScopedId,
  fiatFor,
  formatFiat,
  formatOrderCap,
  formatPrice,
  getEscrowConfig,
  hexToCurrency,
  isAdExpired,
  isUncapped,
  maskToMethods,
  sameAddr,
  shortAddr,
  type P2pAsset,
} from '@/lib/p2p'
import { apiFetch, getBackendSession } from '@/lib/api'
import type { PublicTraderSummary, TraderDetailPayload } from '@/hooks/useSocial'
import type { P2pAccountProfile, TelegramAlertStatus } from '@/hooks/useAccount'

export type InlineAction =
  | { kind: 'swap'; tokenIn: SwapToken; tokenOut: SwapToken; amount: string }
  | { kind: 'bridge'; from: BridgeChainName; to: BridgeChainName; token: BridgeToken; amount: string }
  | { kind: 'p2p_trade'; asset: P2pAsset; adId: string; amount: string }
  | {
      kind: 'p2p_post_ad'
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
    }
  | { kind: 'p2p_order'; asset: P2pAsset; orderId: string }
  | { kind: 'p2p_margin'; action: 'deposit' | 'request_withdraw' | 'withdraw' | 'cancel_withdraw'; asset: P2pAsset; amount?: string }
  | { kind: 'p2p_kyc' }
  | { kind: 'p2p_manage_ad'; asset: P2pAsset; adId: string; action: 'pause' | 'resume' | 'refresh' | 'close' }
  | { kind: 'p2p_social'; relation: 'follow' | 'block'; active: boolean; targetWallet: `0x${string}`; targetLabel: string }
  | { kind: 'p2p_account'; section: 'notifications' | 'restrictions' }

export type Proposal = {
  /** When set, the user can finish the action right inside the chat instead of opening the page. */
  inline?: InlineAction
  kind: 'swap' | 'bridge' | 'trade' | 'post_ad' | 'order' | 'buy' | 'cashout' | 'margin' | 'kyc' | 'manage_ad' | 'social' | 'account'
  title: string
  lines: string[]
  url: string
  cta: string
}

export type ToolContext = { client: PublicClient; address?: Address }
export type ToolOutcome = { result: unknown; proposal?: Proposal }

const AMOUNT = /^\d+(\.\d{1,6})?$/
const BRIDGE_CHAINS: string[] = ACTIVE_BRIDGE_CHAINS.map((c) => c.kit)
const CHAIN_LABEL = (c: string) => c.replace(/_/g, ' ')

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const toRaw = (v: string): bigint => {
  const [i, f = ''] = v.split('.')
  return BigInt(i + f.padEnd(6, '0').slice(0, 6))
}
const usdcText = (raw: bigint) => formatUnitsFixed(raw, 6, 2)

export const TOOL_LABELS: Record<string, string> = {
  search_p2p_ads: 'Searching P2P ads',
  get_wallet_summary: 'Checking balances & status',
  get_my_orders: 'Loading your orders',
  get_my_ads: 'Loading your ads',
  get_pnl_statement: 'Calculating P&L statement',
  get_my_social: 'Loading profile, social & settings',
  propose_swap: 'Preparing swap',
  propose_bridge: 'Preparing bridge',
  propose_p2p_trade: 'Preparing P2P order',
  propose_p2p_post_ad: 'Preparing P2P ad',
  open_order: 'Finding your order',
  propose_cashout: 'Preparing cash-out options',
  propose_merchant_margin: 'Preparing merchant margin',
  propose_kyc: 'Loading KYC status',
  propose_manage_ad: 'Preparing ad action',
  propose_social_action: 'Preparing trader action',
  propose_account_action: 'Opening account controls',
}

const walletLine = (ctx: ToolContext) => (ctx.address ? [] : ['Connect your wallet to continue'])

function normalizeP2pAsset(raw: unknown): P2pAsset {
  return str(raw).toUpperCase() === 'EURC' ? 'EURC' : 'USDC'
}

function requireEscrow(asset: P2pAsset = 'USDC'): Address {
  const addr = getEscrowConfig(asset).escrowAddress
  if (!addr) throw new Error(`The ${asset} P2P contract is not configured.`)
  return addr
}

async function searchAds(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const asset = normalizeP2pAsset(args.asset)
  const escrow = requireEscrow(asset)
  const action = str(args.action)
  const currency = str(args.currency).toUpperCase()
  if (action !== 'buy' && action !== 'sell') return { result: { error: 'action must be buy or sell' } }
  if (!countryByCurrency(currency)) return { result: { error: `unsupported currency ${currency}` } }
  const method = str(args.payment_method).toLowerCase()
  const amountText = str(args.usdc_amount)
  const wanted = amountText && AMOUNT.test(amountText) ? toRaw(amountText) : null

  const total = await ctx.client.readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'adCount' })
  if (total === 0n) return { result: { ads: [], note: 'No ads exist yet.' } }
  const page = 200n
  const offset = total > page ? total - page : 0n
  const list = await ctx.client.readContract({
    address: escrow,
    abi: p2pEscrowAbi,
    functionName: 'getAds',
    args: [offset, page],
  })

  const nowSec = Math.floor(Date.now() / 1000)
  const wantedSide = action === 'buy' ? SIDE_SELL : SIDE_BUY
  const merchantOnly = args.merchant_only === true
  const kycOnly = args.kyc_only === true

  const candidates = list
    .map((ad, i) => ({ ad, id: offset + BigInt(i) + 1n }))
    .filter(({ ad }) => !ad.paused && !ad.closed && ad.available > 0n && !isAdExpired(ad.expiresAt, nowSec))
    .filter(({ ad }) => ad.side === wantedSide && hexToCurrency(ad.currency) === currency)
    .filter(({ ad }) => !merchantOnly || ad.merchantAd)
    .filter(({ ad }) => !method || maskToMethods(ad.paymentMask).some((m) => m.name.toLowerCase().includes(method)))
    .filter(({ ad }) => {
      if (wanted === null) return true
      if (wanted > ad.available || wanted > ad.maxAmount) return false
      return wanted >= ad.minAmount || wanted === ad.available
    })
    .sort((a, b) => (action === 'buy' ? Number(a.ad.priceE6 - b.ad.priceE6) : Number(b.ad.priceE6 - a.ad.priceE6)))
    .slice(0, kycOnly ? 20 : 5)

  const [makers, kycFlags] = await Promise.all([
    Promise.all(
      candidates.map(({ ad }) =>
        ctx.client
          .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getAccount', args: [ad.maker] })
          .catch(() => null),
      ),
    ),
    Promise.all(
      candidates.map(({ ad }) =>
        ctx.client
          .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'isVerified', args: [ad.maker] })
          .catch(() => false),
      ),
    ),
  ])

  const filtered = candidates
    .map((c, i) => ({ ...c, makerAcc: makers[i], kycVerified: !!kycFlags[i] }))
    .filter((c) => !kycOnly || c.kycVerified)
    .slice(0, 5)

  // Deliberately omits ad notes and payment details: they are user-written text.
  return {
    result: {
      asset,
      filters: { merchant_only: merchantOnly, kyc_only: kycOnly },
      ads: filtered.map(({ ad, id, makerAcc, kycVerified }) => ({
        ad_id: id.toString(),
        asset,
        price: `${formatPrice(ad.priceE6)} ${currency} per ${asset}`,
        available_amount: usdcText(ad.available),
        min_amount: usdcText(ad.minAmount),
        max_amount: usdcText(ad.maxAmount > ad.available ? ad.available : ad.maxAmount),
        payment_methods: maskToMethods(ad.paymentMask).map((m) => m.name),
        pay_within_minutes: ad.windowMinutes,
        expires_at: new Date(Number(ad.expiresAt) * 1000).toISOString(),
        advertiser: shortAddr(ad.maker),
        merchant: ad.merchantAd,
        kyc_verified: kycVerified,
        advertiser_qualifying_trades: makerAcc?.ordersCompleted ?? null,
        requires_taker_qualifying_trades: ad.minTakerCompleted,
      })),
    },
  }
}

async function walletSummary(ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.address) return { result: { connected: false } }
  const usdc = getUsdc(CHAIN_ID)?.address as Address | undefined
  const read = async (token: Address | undefined, dec = 6, frac = 2) => {
    if (!token) return null
    try {
      const raw = await ctx.client.readContract({
        address: token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [ctx.address as Address],
      })
      return formatUnitsFixed(raw, dec, frac)
    } catch {
      return null
    }
  }
  const session = getBackendSession()
  const signedIn = !!(session && session.wallet === ctx.address.toLowerCase())
  const [u, e, btc, weth, account, kycOk, profile] = await Promise.all([
    read(usdc, 6, 2),
    read(SWAP_TOKEN_ADDRESS.EURC, 6, 2),
    read(SWAP_TOKEN_ADDRESS.cirBTC, 8, 6),
    read(SWAP_TOKEN_ADDRESS.WETH, 18, 6),
    ESCROW_ADDRESS
      ? ctx.client
          .readContract({ address: ESCROW_ADDRESS, abi: p2pEscrowAbi, functionName: 'getAccount', args: [ctx.address] })
          .catch(() => null)
      : Promise.resolve(null),
    ESCROW_ADDRESS
      ? ctx.client
          .readContract({ address: ESCROW_ADDRESS, abi: p2pEscrowAbi, functionName: 'isVerified', args: [ctx.address] })
          .catch(() => false)
      : Promise.resolve(false),
    signedIn ? apiFetch<P2pAccountProfile>('/account').catch(() => null) : Promise.resolve(null),
  ])
  return {
    result: {
      connected: true,
      address: ctx.address,
      network: ACTIVE_ARC_CHAIN.name,
      usdc_balance: u,
      eurc_balance: e,
      cirbtc_balance: btc,
      weth_balance: weth,
      ...(account
        ? {
            p2p_tier: account.tier,
            p2p_order_cap: formatOrderCap(account.orderCap),
            p2p_qualifying_trades_unique_counterparties: account.ordersCompleted,
            p2p_is_merchant: account.merchant,
            p2p_margin_usdc: usdcText(account.margin),
            p2p_pending_withdraw_usdc: usdcText(account.pendingWithdrawal),
            p2p_withdraw_unlock_at:
              account.withdrawalUnlockAt > 0n ? new Date(Number(account.withdrawalUnlockAt) * 1000).toISOString() : null,
            p2p_concessions: account.concessions,
            p2p_unpaid_debt_usdc: usdcText(account.totalDebt),
            p2p_restricted: account.restricted,
            p2p_dispute_limit_reached: account.disputeLimitReached,
            p2p_strikes: account.strikes,
            p2p_cooldown_until:
              Number(account.bannedUntil) > Math.floor(Date.now() / 1000)
                ? new Date(Number(account.bannedUntil) * 1000).toISOString()
                : null,
            p2p_kyc_verified: kycOk,
            p2p_kyc_level: profile?.kycLevel ?? (kycOk ? 1 : 0),
            p2p_kyc_status: profile?.kycStatus ?? (kycOk ? 'approved' : 'none'),
            p2p_email_verified: profile?.emailVerified ?? null,
          }
        : {}),
    },
  }
}

async function myOrders(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.address) return { result: { connected: false } }
  const scope = str(args.scope).toLowerCase() === 'processing' ? 'processing' : 'all'
  const assetArg = str(args.asset).toUpperCase()
  const assets: P2pAsset[] =
    assetArg === 'USDC' || assetArg === 'EURC' ? [assetArg] : [...VISIBLE_P2P_ASSETS]
  const sideFilter = str(args.side).toLowerCase()
  const statusFilter = str(args.status).toLowerCase()
  const currencyFilter = str(args.currency).toUpperCase()

  const allRows: {
    order_id: string
    asset: P2pAsset
    role: 'buyer' | 'seller'
    status: string
    status_code: number
    amount: string
    fiat: string
    currency: string
    created_at: number
    pay_by?: string
  }[] = []

  await Promise.all(
    assets.map(async (asset) => {
      const escrow = getEscrowConfig(asset).escrowAddress
      if (!escrow) return
      const ids = await ctx.client
        .readContract({
          address: escrow,
          abi: p2pEscrowAbi,
          functionName: 'getUserOrderIds',
          args: [ctx.address as Address],
        })
        .catch(() => [] as readonly bigint[])
      const recent = ids.slice(-20).reverse()
      const orders = await Promise.all(
        recent.map((id) =>
          ctx.client
            .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getOrder', args: [id] })
            .catch(() => null),
        ),
      )
      orders.forEach((o, i) => {
        if (!o || o.status === 0) return
        const currency = hexToCurrency(o.currency)
        const role = sameAddr(o.buyer, ctx.address) ? 'buyer' : 'seller'
        allRows.push({
          order_id: recent[i]!.toString(),
          asset,
          role,
          status: STATUS_META[o.status]?.label ?? 'Unknown',
          status_code: o.status,
          amount: usdcText(o.amount),
          fiat: `${formatFiat(o.fiatAmountE6)} ${currency}`,
          currency,
          created_at: Number(o.createdAt),
          pay_by: o.status === STATUS.PENDING ? new Date(Number(o.deadline) * 1000).toISOString() : undefined,
        })
      })
    }),
  )

  const filtered = allRows
    .filter((r) => {
      if (scope === 'processing') {
        return r.status_code === STATUS.PENDING || r.status_code === STATUS.PAID || r.status_code === STATUS.DISPUTED
      }
      return true
    })
    .filter((r) => (!sideFilter ? true : sideFilter === 'buy' ? r.role === 'buyer' : r.role === 'seller'))
    .filter((r) => (!statusFilter ? true : r.status.toLowerCase() === statusFilter))
    .filter((r) => (!currencyFilter ? true : r.currency === currencyFilter))
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 12)

  return {
    result: {
      scope,
      count: filtered.length,
      orders: filtered.map(({ status_code: _sc, created_at: _ca, ...rest }) => rest),
    },
  }
}

async function myAds(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.address) return { result: { connected: false } }
  const assetArg = str(args.asset).toUpperCase()
  const statusFilter = str(args.status).toLowerCase() || 'all'
  const assets: P2pAsset[] =
    assetArg === 'USDC' || assetArg === 'EURC' ? [assetArg] : [...VISIBLE_P2P_ASSETS]
  const nowSec = Math.floor(Date.now() / 1000)

  const rows: {
    ad_id: string
    asset: P2pAsset
    side: 'sell' | 'buy'
    currency: string
    price: string
    available: string
    min: string
    max: string
    status: 'active' | 'paused' | 'expired' | 'closed'
    payment_methods: string[]
  }[] = []

  await Promise.all(
    assets.map(async (asset) => {
      const escrow = getEscrowConfig(asset).escrowAddress
      if (!escrow) return
      const ids = await ctx.client
        .readContract({
          address: escrow,
          abi: p2pEscrowAbi,
          functionName: 'getUserAdIds',
          args: [ctx.address as Address],
        })
        .catch(() => [] as readonly bigint[])
      const recent = ids.slice(-15).reverse()
      const ads = await Promise.all(
        recent.map((id) =>
          ctx.client
            .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getAd', args: [id] })
            .catch(() => null),
        ),
      )
      ads.forEach((ad, i) => {
        if (!ad || ad.maker === '0x0000000000000000000000000000000000000000') return
        const currency = hexToCurrency(ad.currency)
        const status: 'active' | 'paused' | 'expired' | 'closed' = ad.closed
          ? 'closed'
          : ad.paused
            ? 'paused'
            : isAdExpired(ad.expiresAt, nowSec)
              ? 'expired'
              : 'active'
        rows.push({
          ad_id: recent[i]!.toString(),
          asset,
          side: ad.side === SIDE_SELL ? 'sell' : 'buy',
          currency,
          price: `${formatPrice(ad.priceE6)} ${currency}`,
          available: `${usdcText(ad.available)} ${asset}`,
          min: usdcText(ad.minAmount),
          max: usdcText(ad.maxAmount),
          status,
          payment_methods: maskToMethods(ad.paymentMask).map((m) => m.name),
        })
      })
    }),
  )

  const filtered = rows.filter((r) => statusFilter === 'all' || r.status === statusFilter)
  return { result: { count: filtered.length, ads: filtered } }
}

async function pnlStatement(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.address) return { result: { connected: false } }
  const period = str(args.period).toLowerCase() === '30d' ? '30d' : 'all'
  const currencyFilter = str(args.currency).toUpperCase()
  const cutoff = period === '30d' ? Math.floor(Date.now() / 1000) - 30 * 86_400 : 0

  let buyOrders = 0
  let sellOrders = 0
  let buyCryptoRaw = 0n
  let sellCryptoRaw = 0n
  let buyFiatE6 = 0n
  let sellFiatE6 = 0n
  const byCurrency: Record<string, { buyFiatE6: bigint; sellFiatE6: bigint; buyCrypto: bigint; sellCrypto: bigint }> = {}

  await Promise.all(
    VISIBLE_P2P_ASSETS.map(async (asset) => {
      const escrow = getEscrowConfig(asset).escrowAddress
      if (!escrow) return
      const ids = await ctx.client
        .readContract({
          address: escrow,
          abi: p2pEscrowAbi,
          functionName: 'getUserOrderIds',
          args: [ctx.address as Address],
        })
        .catch(() => [] as readonly bigint[])
      const recent = ids.slice(-60)
      const orders = await Promise.all(
        recent.map((id) =>
          ctx.client
            .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getOrder', args: [id] })
            .catch(() => null),
        ),
      )
      for (const o of orders) {
        if (!o || (o.status !== STATUS.COMPLETED && o.status !== STATUS.RESOLVED_BUYER)) continue
        if (Number(o.createdAt) < cutoff) continue
        const cur = hexToCurrency(o.currency)
        if (currencyFilter && cur !== currencyFilter) continue
        const bucket = (byCurrency[cur] ??= { buyFiatE6: 0n, sellFiatE6: 0n, buyCrypto: 0n, sellCrypto: 0n })
        if (sameAddr(o.buyer, ctx.address)) {
          buyOrders++
          buyCryptoRaw += o.amount
          buyFiatE6 += o.fiatAmountE6
          bucket.buyCrypto += o.amount
          bucket.buyFiatE6 += o.fiatAmountE6
        } else if (sameAddr(o.seller, ctx.address)) {
          sellOrders++
          sellCryptoRaw += o.amount
          sellFiatE6 += o.fiatAmountE6
          bucket.sellCrypto += o.amount
          bucket.sellFiatE6 += o.fiatAmountE6
        }
      }
    }),
  )

  const breakdown = Object.entries(byCurrency).map(([cur, b]) => {
    const avgBuy = b.buyCrypto > 0n ? Number(b.buyFiatE6) / Number(b.buyCrypto) : null
    const avgSell = b.sellCrypto > 0n ? Number(b.sellFiatE6) / Number(b.sellCrypto) : null
    const matchedCrypto = b.buyCrypto < b.sellCrypto ? b.buyCrypto : b.sellCrypto
    const spreadPnl =
      avgBuy !== null && avgSell !== null && matchedCrypto > 0n
        ? ((avgSell - avgBuy) * (Number(matchedCrypto) / 1e6)).toFixed(2)
        : null
    return {
      currency: cur,
      buy_crypto: usdcText(b.buyCrypto),
      buy_fiat: `${formatFiat(b.buyFiatE6)} ${cur}`,
      avg_buy_rate: avgBuy !== null ? avgBuy.toFixed(2) : null,
      sell_crypto: usdcText(b.sellCrypto),
      sell_fiat: `${formatFiat(b.sellFiatE6)} ${cur}`,
      avg_sell_rate: avgSell !== null ? avgSell.toFixed(2) : null,
      estimated_spread_pnl: spreadPnl !== null ? `${spreadPnl} ${cur}` : null,
    }
  })

  return {
    result: {
      period,
      completed_buy_orders: buyOrders,
      completed_sell_orders: sellOrders,
      total_bought_crypto: usdcText(buyCryptoRaw),
      total_sold_crypto: usdcText(sellCryptoRaw),
      total_buy_fiat: formatFiat(buyFiatE6),
      total_sell_fiat: formatFiat(sellFiatE6),
      by_currency: breakdown,
    },
  }
}

async function mySocial(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.address) return { result: { connected: false } }
  const session = getBackendSession()
  const signedIn = !!(session && session.wallet === ctx.address.toLowerCase())
  const section = str(args.section).toLowerCase() || 'all'
  const norm = ctx.address.toLowerCase()

  const [detail, relations, accountProfile, telegram, chainAcc] = await Promise.all([
    apiFetch<TraderDetailPayload>(`/p2p/profile/${norm}`, { auth: signedIn }).catch(() => null),
    signedIn
      ? apiFetch<{ following: PublicTraderSummary[]; blocked: PublicTraderSummary[] }>('/p2p/relations').catch(() => null)
      : Promise.resolve(null),
    signedIn ? apiFetch<P2pAccountProfile>('/account').catch(() => null) : Promise.resolve(null),
    signedIn ? apiFetch<TelegramAlertStatus>('/telegram/status').catch(() => null) : Promise.resolve(null),
    ESCROW_ADDRESS
      ? ctx.client
          .readContract({ address: ESCROW_ADDRESS, abi: p2pEscrowAbi, functionName: 'getAccount', args: [ctx.address] })
          .catch(() => null)
      : Promise.resolve(null),
  ])

  const out: Record<string, unknown> = { signed_in: signedIn }
  if (section === 'all' || section === 'feedback') {
    out.feedback = detail
      ? {
          total: detail.profile.totalFeedback,
          positive: detail.profile.positiveCount,
          negative: detail.profile.negativeCount,
          positive_pct: detail.profile.positivePct,
          avg_rating: detail.profile.avgRating,
        }
      : { total: 0, positive: 0, negative: 0 }
  }
  if (section === 'all' || section === 'follows') {
    out.following = (relations?.following ?? []).map((p) => ({
      name: p.displayName || shortAddr(p.wallet),
      wallet: p.wallet,
    }))
  }
  if (section === 'all' || section === 'blocked') {
    out.blocked = (relations?.blocked ?? []).map((p) => ({
      name: p.displayName || shortAddr(p.wallet),
      wallet: p.wallet,
    }))
  }
  if (section === 'all' || section === 'restrictions') {
    out.restrictions = chainAcc
      ? {
          restricted: chainAcc.restricted,
          dispute_limit_reached: chainAcc.disputeLimitReached,
          strikes: chainAcc.strikes,
          cooldown_until:
            Number(chainAcc.bannedUntil) > Math.floor(Date.now() / 1000)
              ? new Date(Number(chainAcc.bannedUntil) * 1000).toISOString()
              : null,
          unpaid_debt_usdc: usdcText(chainAcc.totalDebt),
        }
      : null
  }
  if (section === 'all' || section === 'notifications') {
    out.notifications = {
      email_verified: accountProfile?.emailVerified ?? false,
      email_opt_in: accountProfile?.emailOptIn ?? false,
      telegram_linked: telegram?.linked ?? false,
      telegram_opt_in: telegram?.optIn ?? false,
    }
  }
  return { result: out }
}

function normalizeSupportedToken(raw: string): SwapToken | null {
  const u = raw.trim().toUpperCase()
  if (u === 'USDC') return 'USDC'
  if (u === 'EURC') return 'EURC'
  if (u === 'CIRBTC') return 'cirBTC'
  if (u === 'WETH') return 'WETH'
  return null
}

function proposeSwap(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const token = normalizeSupportedToken(str(args.token_in))
  const rawOut = normalizeSupportedToken(str(args.token_out))
  const amount = str(args.amount)
  if (!token) return { result: { error: 'token_in must be USDC, EURC, cirBTC, or WETH' } }
  const out: SwapToken = rawOut && rawOut !== token ? rawOut : defaultSwapCounterpart(token)
  const maxDec = SWAP_TOKEN_DECIMALS[token]
  if (!new RegExp(`^\\d+(\\.\\d{1,${maxDec}})?$`).test(amount) || Number(amount) <= 0) {
    return { result: { error: 'amount must be a positive decimal number' } }
  }
  return {
    result: { status: 'card_shown', note: 'The user must review the quote and sign on the Swap page.' },
    proposal: {
      kind: 'swap',
      title: `Swap ${amount} ${token} to ${out}`,
      lines: [`Network: ${ARC_NETWORK_LABEL}`, 'You will see the live quote and fees before signing', ...walletLine(ctx)],
      url: `/swap?tokenIn=${token}&tokenOut=${out}&amount=${amount}`,
      cta: 'Review swap',
      inline: { kind: 'swap', tokenIn: token, tokenOut: out, amount },
    },
  }
}

function proposeBridge(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const from = str(args.from_chain)
  const to = str(args.to_chain)
  const amount = str(args.amount)
  const token: BridgeToken = normalizeSupportedToken(str(args.token) || 'USDC') ?? 'USDC'
  if (!BRIDGE_CHAINS.includes(from) || !BRIDGE_CHAINS.includes(to)) return { result: { error: 'unsupported chain' } }
  if (from === to) return { result: { error: 'from_chain and to_chain must differ' } }
  const maxDec = BRIDGE_TOKEN_DECIMALS[token]
  if (!new RegExp(`^\\d+(\\.\\d{1,${maxDec}})?$`).test(amount) || Number(amount) <= 0) {
    return { result: { error: 'amount must be a positive decimal number' } }
  }
  return {
    result: { status: 'card_shown', note: 'The user must review the fees and sign on the Bridge page.' },
    proposal: {
      kind: 'bridge',
      title: `Bridge ${amount} ${token}`,
      lines: [`From ${CHAIN_LABEL(from)}`, `To ${CHAIN_LABEL(to)} (your own wallet)`, 'Fees are shown before you sign', ...walletLine(ctx)],
      url: `/bridge?token=${token}&from=${from}&to=${to}&amount=${amount}`,
      cta: 'Review bridge',
      inline: { kind: 'bridge', from: from as BridgeChainName, to: to as BridgeChainName, token, amount },
    },
  }
}

async function proposeTrade(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const asset = normalizeP2pAsset(args.asset)
  const escrow = requireEscrow(asset)
  const idText = str(args.ad_id)
  const amountText = str(args.usdc_amount)
  if (!/^\d+$/.test(idText)) return { result: { error: 'ad_id must come from search_p2p_ads' } }
  if (!AMOUNT.test(amountText) || toRaw(amountText) === 0n) return { result: { error: 'usdc_amount must be a positive number' } }
  const amount = toRaw(amountText)
  const id = BigInt(idText)
  const ad = await ctx.client
    .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getAd', args: [id] })
    .catch(() => null)
  if (!ad || ad.maker === '0x0000000000000000000000000000000000000000') return { result: { error: 'ad not found' } }
  if (ad.paused || ad.closed || ad.available === 0n) return { result: { error: 'ad is not available' } }
  if (isAdExpired(ad.expiresAt, Math.floor(Date.now() / 1000))) return { result: { error: 'ad has expired' } }
  if (sameAddr(ad.maker, ctx.address)) return { result: { error: 'cannot trade against your own ad' } }
  if (amount > ad.available || amount > ad.maxAmount || (amount < ad.minAmount && amount !== ad.available))
    return {
      result: {
        error: 'amount outside ad limits',
        min_amount: usdcText(ad.minAmount),
        max_amount: usdcText(ad.maxAmount > ad.available ? ad.available : ad.maxAmount),
      },
    }
  if (ctx.address) {
    const [acc, kycReq, callerOk, makerOk] = await Promise.all([
      ctx.client
        .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getAccount', args: [ctx.address] })
        .catch(() => null),
      ctx.client
        .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'kycRequired' })
        .catch(() => false),
      ctx.client
        .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'isVerified', args: [ctx.address] })
        .catch(() => false),
      ctx.client
        .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'isVerified', args: [ad.maker] })
        .catch(() => false),
    ])
    if (kycReq && (!callerOk || !makerOk)) {
      return {
        result: {
          error: !callerOk
            ? 'active KYC verification is required on your account before opening P2P orders'
            : 'this advertiser no longer holds active KYC verification',
        },
      }
    }
    if (acc) {
      if (acc.restricted) return { result: { error: 'your account is restricted from opening new trades' } }
      if (acc.disputeLimitReached) return { result: { error: 'your account reached the lost-dispute limit' } }
      if (acc.totalDebt > 0n)
        return {
          result: {
            error: 'repay your unpaid dispute bond debt on the Trust & margin tab before opening new orders',
            unpaid_debt: usdcText(acc.totalDebt),
          },
        }
      if (!isUncapped(acc.orderCap) && amount > acc.orderCap)
        return {
          result: {
            error: 'amount exceeds your per-order account tier limit',
            tier: acc.tier,
            order_cap: usdcText(acc.orderCap),
          },
        }
    }
  }
  const currency = hexToCurrency(ad.currency)
  const country = COUNTRIES.find((c) => c.currency === currency)
  const buying = ad.side === SIDE_SELL
  const scopedAdId = encodeScopedId(asset, id).toString()
  return {
    result: { status: 'card_shown', note: 'The user can open and settle this P2P order right in the chat or on the P2P page.' },
    proposal: {
      kind: 'trade',
      title: `${buying ? 'Buy' : 'Sell'} ${amountText} ${asset}`,
      lines: [
        `${buying ? 'You pay' : 'You receive'} ${country?.symbol ?? ''} ${formatFiat(fiatFor(amount, ad.priceE6, asset))} ${currency}`,
        `Price ${formatPrice(ad.priceE6)} ${currency} per ${asset}`,
        `Methods: ${maskToMethods(ad.paymentMask).map((m) => m.name).join(', ')}`,
        buying ? 'Pay in fiat outside the app, then mark the order as paid.' : `Your ${asset} is locked in escrow when the order opens.`,
        ...walletLine(ctx),
      ],
      url: `/p2p?trade=${scopedAdId}&amount=${amountText}`,
      cta: 'Review order',
      inline: { kind: 'p2p_trade', asset, adId: idText, amount: amountText },
    },
  }
}

function proposePostAd(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const side = str(args.side).toLowerCase()
  if (side !== 'sell' && side !== 'buy') return { result: { error: 'side must be sell or buy' } }
  const asset = normalizeP2pAsset(args.asset)
  const currency = str(args.currency).toUpperCase()
  const country = countryByCurrency(currency)
  if (!country) return { result: { error: `unsupported currency ${currency}` } }
  const price = str(args.price)
  const totalAmount = str(args.total_amount)
  if (!AMOUNT.test(price) || Number(price) <= 0) return { result: { error: 'price must be a positive number' } }
  if (!AMOUNT.test(totalAmount) || Number(totalAmount) <= 0) return { result: { error: 'total_amount must be a positive number' } }
  const totalNum = Number(totalAmount)
  const rawMin = str(args.min_amount)
  const rawMax = str(args.max_amount)
  const minAmount = rawMin && AMOUNT.test(rawMin) && Number(rawMin) > 0 ? rawMin : String(Math.min(10, totalNum))
  const maxAmount = rawMax && AMOUNT.test(rawMax) && Number(rawMax) > 0 ? rawMax : totalAmount
  if (Number(minAmount) > Number(maxAmount)) return { result: { error: 'min_amount cannot exceed max_amount' } }
  if (Number(maxAmount) > totalNum) return { result: { error: 'max_amount cannot exceed total_amount' } }
  const paymentMethods = Array.isArray(args.payment_methods)
    ? args.payment_methods.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
    : []
  const rawWin = typeof args.window_minutes === 'number' && Number.isFinite(args.window_minutes) ? Math.round(args.window_minutes) : 15
  const windowMinutes = [15, 30, 45, 60].includes(rawWin) ? rawWin : 15
  const rawTtl = typeof args.ttl_hours === 'number' && Number.isFinite(args.ttl_hours) ? Math.round(args.ttl_hours) : 72
  const ttlHours = Math.min(168, Math.max(1, rawTtl))
  return {
    result: { status: 'card_shown', note: 'The user can pick saved payment methods, review, and publish this P2P ad right in the chat.' },
    proposal: {
      kind: 'post_ad',
      title: `Post ${side === 'sell' ? 'Sell' : 'Buy'} Ad · ${totalAmount} ${asset}`,
      lines: [
        `Price: ${country.symbol} ${price} ${currency} per ${asset}`,
        `Limits: ${minAmount} – ${maxAmount} ${asset} · Window: ${windowMinutes}m · TTL: ${ttlHours}h`,
        paymentMethods.length > 0 ? `Preferred methods: ${paymentMethods.join(', ')}` : `Market: ${country.name} (${currency})`,
        `Flat 0.05 ${asset} listing fee (0% trade fee). Requires verified email & saved payment method.`,
        ...walletLine(ctx),
      ],
      url: `/p2p?post=${side}&currency=${encodeURIComponent(currency)}`,
      cta: 'Open Post Ad',
      inline: {
        kind: 'p2p_post_ad',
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
      },
    },
  }
}

async function openOrder(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const asset = normalizeP2pAsset(args.asset)
  const escrow = requireEscrow(asset)
  const idText = str(args.order_id)
  if (!/^\d+$/.test(idText)) return { result: { error: 'order_id must be a number' } }
  const rawId = BigInt(idText)
  const order = await ctx.client
    .readContract({ address: escrow, abi: p2pEscrowAbi, functionName: 'getOrder', args: [rawId] })
    .catch(() => null)
  if (!order || order.status === 0) return { result: { error: 'order not found' } }
  const scopedOrderId = encodeScopedId(asset, rawId).toString()
  return {
    result: { status: 'card_shown', order_status: STATUS_META[order.status]?.label },
    proposal: {
      kind: 'order',
      title: `Order #${idText} (${asset})`,
      lines: [`Status: ${STATUS_META[order.status]?.label ?? 'Unknown'}`, 'View payment details, mark paid, release, or open the full Order Room.'],
      url: `/p2p?order=${scopedOrderId}`,
      cta: 'Open order',
      inline: { kind: 'p2p_order', asset, orderId: idText },
    },
  }
}

function proposeCashout(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const rawCur = str(args.currency).toUpperCase()
  const matched = rawCur ? COUNTRIES.find((c) => c.currency === rawCur) : undefined
  const cur = matched?.currency ?? 'INR'
  return {
    result: {
      status: 'card_shown',
      currency: cur,
      note: 'Cash out today by selling USDC on OnPeer P2P escrow; third-party bank withdrawal providers are not connected yet.',
    },
    proposal: {
      kind: 'cashout',
      title: matched ? `Sell USDC for ${cur} (${matched.name})` : 'Sell USDC on P2P',
      lines: [
        `Sell USDC directly on OnPeer P2P escrow (${cur}) or post your own sell ad`,
        'Direct bank withdrawal providers are not integrated yet',
        ...walletLine(ctx),
      ],
      url: matched ? `/p2p?mode=sell&currency=${encodeURIComponent(cur)}` : '/p2p?mode=sell',
      cta: 'Open Sell USDC',
    },
  }
}

function proposeMerchantMargin(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const action = str(args.action) as 'deposit' | 'request_withdraw' | 'withdraw' | 'cancel_withdraw'
  if (!['deposit', 'request_withdraw', 'withdraw', 'cancel_withdraw'].includes(action)) {
    return { result: { error: 'invalid margin action' } }
  }
  const asset = normalizeP2pAsset(args.asset)
  const amount = str(args.amount)
  const labels: Record<typeof action, string> = {
    deposit: `Deposit ${amount || '100'} ${asset} Merchant Margin`,
    request_withdraw: `Request Margin Withdrawal (${amount || 'all'} ${asset})`,
    withdraw: `Withdraw Unlocked ${asset} Margin`,
    cancel_withdraw: `Cancel Pending ${asset} Margin Withdrawal`,
  }
  return {
    result: { status: 'card_shown', note: 'The user can review and sign the margin transaction right in the chat.' },
    proposal: {
      kind: 'margin',
      title: labels[action],
      lines: [
        '100+ USDC/EURC free margin unlocks the Verified Merchant badge & Buy-ad posting.',
        'Margin withdrawals enforce a 7-day timelock and require zero open orders.',
        ...walletLine(ctx),
      ],
      url: '/p2p?tab=account&section=merchant',
      cta: 'Open Merchant Margin',
      inline: { kind: 'p2p_margin', action, asset, ...(amount ? { amount } : {}) },
    },
  }
}

function proposeKyc(ctx: ToolContext): ToolOutcome {
  return {
    result: { status: 'card_shown', note: 'The user can inspect KYC status and start Didit verification in chat.' },
    proposal: {
      kind: 'kyc',
      title: 'Identity Verification (KYC)',
      lines: [
        'Check your live KYC level or launch Didit ID + Liveness verification.',
        'Level-2 KYC lifts Tier 0–2 per-order limits by +1 tier with zero PII on-chain.',
        ...walletLine(ctx),
      ],
      url: '/p2p?tab=account',
      cta: 'Open KYC Center',
      inline: { kind: 'p2p_kyc' },
    },
  }
}

function proposeManageAd(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const adId = str(args.ad_id)
  const action = str(args.action) as 'pause' | 'resume' | 'refresh' | 'close'
  const asset = normalizeP2pAsset(args.asset)
  if (!/^\d+$/.test(adId)) return { result: { error: 'ad_id must be a number from get_my_ads' } }
  if (!['pause', 'resume', 'refresh', 'close'].includes(action)) return { result: { error: 'invalid ad action' } }
  const verb = action === 'pause' ? 'Pause' : action === 'resume' ? 'Resume' : action === 'refresh' ? 'Refresh' : 'Close'
  return {
    result: { status: 'card_shown', note: 'The user can confirm and sign this ad action right in the chat.' },
    proposal: {
      kind: 'manage_ad',
      title: `${verb} ${asset} Ad #${adId}`,
      lines: [
        action === 'refresh'
          ? 'Extends your ad expiry by 72 hours (0 platform fee).'
          : action === 'close'
            ? 'Closes the ad permanently and returns any unlocked escrow to your wallet.'
            : `${verb}s new orders on Ad #${adId}.`,
        ...walletLine(ctx),
      ],
      url: '/p2p?tab=ads',
      cta: 'Open My Ads',
      inline: { kind: 'p2p_manage_ad', asset, adId, action },
    },
  }
}

async function proposeSocialAction(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const kind = str(args.kind) as 'follow' | 'block'
  if (kind !== 'follow' && kind !== 'block') return { result: { error: 'kind must be follow or block' } }
  const active = args.active === true
  const rawTarget = str(args.target)
  if (!rawTarget) return { result: { error: 'target name or wallet address is required' } }

  let targetWallet: `0x${string}` | null = null
  let targetLabel = rawTarget

  if (/^0x[0-9a-fA-F]{40}$/.test(rawTarget)) {
    targetWallet = rawTarget.toLowerCase() as `0x${string}`
    targetLabel = shortAddr(targetWallet)
  } else {
    const q = rawTarget.toLowerCase()
    const session = getBackendSession()
    if (session) {
      const rel = await apiFetch<{ following: PublicTraderSummary[]; blocked: PublicTraderSummary[] }>('/p2p/relations').catch(() => null)
      const pool = [...(rel?.following ?? []), ...(rel?.blocked ?? [])]
      const hit = pool.find(
        (p) => (p.displayName ?? '').toLowerCase().includes(q) || p.wallet.toLowerCase().includes(q),
      )
      if (hit) {
        targetWallet = hit.wallet.toLowerCase() as `0x${string}`
        targetLabel = hit.displayName || shortAddr(hit.wallet)
      }
    }
    // Fallback: search recent order counterparties if not found in existing relations
    if (!targetWallet && ctx.address && ESCROW_ADDRESS) {
      const ids = await ctx.client
        .readContract({ address: ESCROW_ADDRESS, abi: p2pEscrowAbi, functionName: 'getUserOrderIds', args: [ctx.address] })
        .catch(() => [] as readonly bigint[])
      const recent = ids.slice(-20)
      const orders = await Promise.all(
        recent.map((id) => ctx.client.readContract({ address: ESCROW_ADDRESS!, abi: p2pEscrowAbi, functionName: 'getOrder', args: [id] }).catch(() => null)),
      )
      const peers = Array.from(
        new Set(
          orders
            .filter((o): o is NonNullable<typeof o> => !!o)
            .map((o) => (sameAddr(o.buyer, ctx.address) ? o.seller : o.buyer).toLowerCase()),
        ),
      )
      if (peers.length > 0) {
        const res = await apiFetch<{ profiles: Record<string, PublicTraderSummary> }>(
          `/p2p/profiles?wallets=${encodeURIComponent(peers.join(','))}`,
          { auth: false },
        ).catch(() => null)
        const hit = Object.values(res?.profiles ?? {}).find(
          (p) => (p.displayName ?? '').toLowerCase().includes(q) || p.wallet.toLowerCase().includes(q),
        )
        if (hit) {
          targetWallet = hit.wallet.toLowerCase() as `0x${string}`
          targetLabel = hit.displayName || shortAddr(hit.wallet)
        }
      }
    }
  }

  if (!targetWallet) {
    return {
      result: {
        error: `Could not find a trader matching "${rawTarget}" in your follows, blocked list, or recent trades. Ask the user for their 0x wallet address.`,
      },
    }
  }

  const verb = kind === 'follow' ? (active ? 'Follow' : 'Unfollow') : active ? 'Block' : 'Unblock'
  return {
    result: { status: 'card_shown', target_wallet: targetWallet, target_label: targetLabel },
    proposal: {
      kind: 'social',
      title: `${verb} ${targetLabel}`,
      lines: [`Wallet: ${shortAddr(targetWallet)}`, `Confirm to ${verb.toLowerCase()} this trader.`, ...walletLine(ctx)],
      url: '/p2p?tab=account',
      cta: 'Open User Center',
      inline: { kind: 'p2p_social', relation: kind, active, targetWallet, targetLabel },
    },
  }
}

function proposeAccountAction(args: Record<string, unknown>, ctx: ToolContext): ToolOutcome {
  const kind = str(args.kind) as 'notifications' | 'restrictions'
  if (kind !== 'notifications' && kind !== 'restrictions') {
    return { result: { error: 'kind must be notifications or restrictions' } }
  }
  return {
    result: { status: 'card_shown' },
    proposal: {
      kind: 'account',
      title: kind === 'notifications' ? 'Notification Settings' : 'Restrictions Removal Center',
      lines: [
        kind === 'notifications'
          ? 'Toggle Email and Telegram P2P order alerts right inside the chat.'
          : 'Inspect strikes, cooldowns, and repay any unpaid dispute bond debt in chat.',
        ...walletLine(ctx),
      ],
      url: `/p2p?tab=account&section=${kind}`,
      cta: kind === 'notifications' ? 'Open Notifications' : 'Open Restrictions Center',
      inline: { kind: 'p2p_account', section: kind },
    },
  }
}

export async function runTool(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  try {
    switch (name) {
      case 'search_p2p_ads':
        return await searchAds(args, ctx)
      case 'get_wallet_summary':
        return await walletSummary(ctx)
      case 'get_my_orders':
        return await myOrders(args, ctx)
      case 'get_my_ads':
        return await myAds(args, ctx)
      case 'get_pnl_statement':
        return await pnlStatement(args, ctx)
      case 'get_my_social':
        return await mySocial(args, ctx)
      case 'propose_swap':
        return proposeSwap(args, ctx)
      case 'propose_bridge':
        return proposeBridge(args, ctx)
      case 'propose_p2p_trade':
        return await proposeTrade(args, ctx)
      case 'propose_p2p_post_ad':
        return proposePostAd(args, ctx)
      case 'open_order':
        return await openOrder(args, ctx)
      case 'propose_cashout':
        return proposeCashout(args, ctx)
      case 'propose_merchant_margin':
        return proposeMerchantMargin(args, ctx)
      case 'propose_kyc':
        return proposeKyc(ctx)
      case 'propose_manage_ad':
        return proposeManageAd(args, ctx)
      case 'propose_social_action':
        return await proposeSocialAction(args, ctx)
      case 'propose_account_action':
        return proposeAccountAction(args, ctx)
      default:
        return { result: { error: `unknown tool ${name}` } }
    }
  } catch {
    return { result: { error: 'The lookup failed. Try again in a moment.' } }
  }
}

