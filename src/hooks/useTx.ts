import { createElement, useCallback, useState } from 'react'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { useQueryClient } from '@tanstack/react-query'
import { erc20Abi, parseEventLogs, type Hash, type TransactionReceipt } from 'viem'
import { toast } from 'sonner'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { feeUsdFromReceipt, trackTx } from '@/lib/analytics'
import { CHAIN_ID, getEscrowConfig, parseTxError, type P2pAsset } from '@/lib/p2p'
import { isTelegramMiniApp, openExternalUrl } from '@/lib/telegram'
import { getSavedTelegramWalletLaunchUrl } from '@/components/TelegramWalletModal'
import { useP2pAsset } from '@/hooks/useEscrow'

const P2P_VOLUME_ACTIONS = new Set(['release', 'settleRelease', 'resolveBuyer'])

function settledAmountFromReceipt(
  receipt: TransactionReceipt,
  action: string,
  tokenAddress: `0x${string}`,
  escrowAddress: `0x${string}`,
): number {
  if (!P2P_VOLUME_ACTIONS.has(action)) return 0
  try {
    const logs = parseEventLogs({
      abi: erc20Abi,
      eventName: 'Transfer',
      logs: receipt.logs,
      strict: false,
    })
    const tokenLc = tokenAddress.toLowerCase()
    const escrowLc = escrowAddress.toLowerCase()
    let total = 0n
    for (const log of logs) {
      if (log.address.toLowerCase() !== tokenLc) continue
      const from = log.args.from?.toLowerCase()
      const value = log.args.value
      if (from === escrowLc && typeof value === 'bigint' && value > 0n) {
        total += value
      }
    }
    return Number(total) / 1e6
  } catch {
    return 0
  }
}

/**
 * Runs one onchain write: switches chain if needed, waits for the real receipt,
 * refreshes all reads, and reports honest success or failure.
 */
export function useTx(assetOverride?: P2pAsset) {
  const { address, chainId } = useAccount()
  const [activeAsset] = useP2pAsset()
  const targetAsset = assetOverride ?? activeAsset
  const cfg = getEscrowConfig(targetAsset)
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const queryClient = useQueryClient()
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const runWithReceipt = useCallback(
    async (key: string, label: string, send: () => Promise<Hash>): Promise<TransactionReceipt | null> => {
      setPendingKey(key)
      let nudgeTimer: number | null = null
      try {
        if (chainId !== CHAIN_ID) await switchChainAsync({ chainId: CHAIN_ID })
        if (isTelegramMiniApp()) {
          nudgeTimer = window.setTimeout(() => {
            const launch = getSavedTelegramWalletLaunchUrl()
            if (launch) openExternalUrl(launch)
          }, 400)
        }
        const hash = await send()
        if (nudgeTimer !== null) {
          window.clearTimeout(nudgeTimer)
          nudgeTimer = null
        }
        const toastId = toast.loading(`${label}: confirming...`)
        const receipt = await publicClient!.waitForTransactionReceipt({ hash })
        const feeUsd = feeUsdFromReceipt(receipt)
        if (receipt.status !== 'success') {
          if (address) {
            trackTx({
              kind: 'p2p',
              action: key,
              wallet: address,
              token: cfg.asset,
              networkFeeUsd: feeUsd,
              status: 'failed',
              txHash: hash,
              note: `${label} reverted onchain`,
            })
          }
          toast.error(`${label} failed onchain.`, { id: toastId })
          return null
        }
        if (address) {
          const amountUsd = settledAmountFromReceipt(receipt, key, cfg.tokenAddress, cfg.escrowAddress)
          trackTx({
            kind: 'p2p',
            action: key,
            wallet: address,
            token: cfg.asset,
            amountUsd,
            networkFeeUsd: feeUsd,
            status: 'success',
            txHash: hash,
          })
        }
        const url = buildTxExplorerUrl(CHAIN_ID, hash)
        toast.success(`${label}: confirmed`, {
          id: toastId,
          action: url
            ? createElement(
                'a',
                { href: url, target: '_blank', rel: 'noopener noreferrer', className: 'underline' },
                'View',
              )
            : undefined,
        })
        await queryClient.invalidateQueries()
        return receipt
      } catch (err) {
        const copy = parseTxError(err)
        if (copy) {
          if (address) {
            trackTx({
              kind: 'p2p',
              action: key,
              wallet: address,
              token: cfg.asset,
              status: 'failed',
              note: copy,
            })
          }
          toast.error(copy)
        }
        return null
      } finally {
        if (nudgeTimer !== null) window.clearTimeout(nudgeTimer)
        setPendingKey(null)
      }
    },
    [address, cfg.asset, cfg.escrowAddress, cfg.tokenAddress, chainId, switchChainAsync, publicClient, queryClient],
  )

  const run = useCallback(
    async (key: string, label: string, send: () => Promise<Hash>): Promise<boolean> =>
      (await runWithReceipt(key, label, send)) !== null,
    [runWithReceipt],
  )

  const approveUsdc = useCallback(
    (amount: bigint) =>
      run('approve', `Approve ${cfg.asset}`, () =>
        writeContractAsync({
          address: cfg.tokenAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [cfg.escrowAddress, amount],
          chainId: CHAIN_ID,
        }),
      ),
    [run, writeContractAsync, cfg.asset, cfg.tokenAddress, cfg.escrowAddress],
  )

  return { run, runWithReceipt, approveUsdc, writeContractAsync, pendingKey, busy: pendingKey !== null }
}
