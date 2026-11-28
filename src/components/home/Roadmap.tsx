import { ArrowRight, Bot, CheckCircle2, Send, Smartphone } from 'lucide-react'
import { DOCS_URL, isLandingDomain } from '@/lib/router'
import { AppLink } from '@/components/AppLink'
import { Reveal } from '@/components/fx/Reveal'
import { TiltCard } from '@/components/fx/TiltCard'

const PHASES = [
  {
    phase: 'Phase 1',
    status: 'Live on Mainnet',
    tone: 'live' as const,
    icon: CheckCircle2,
    title: 'Arc Mainnet & In-Chat AI',
    summary:
      'Verified non-custodial USDC & EURC P2P escrow across 8 South Asian currencies, on-chain swaps, Circle CCTP/CCTPx bridge, and end-to-end in-chat AI execution.',
    points: [
      'P2PEscrow v2.3 (Exact Match on ArcScan)',
      '0% trade fee + AES-256-GCM zero-PII vault',
      'In-chat P2P trade, post ad, swap & bridge',
    ],
  },
  {
    phase: 'Phase 2',
    status: 'Next',
    tone: 'next' as const,
    icon: Bot,
    title: 'Fully Agentic P2P, Swap & Bridge',
    summary:
      'Headless agent commerce via MCP servers and Circle Agent Wallets so external AI agents can trade USDC/EURC on OnPeer programmatically without opening the website.',
    points: [
      'Open MCP server & agent discovery APIs',
      'Autonomous agent swaps & CCTP bridging',
      'User-controlled spending caps & guardrails',
    ],
  },
  {
    phase: 'Phase 3',
    status: 'Planned',
    tone: 'planned' as const,
    icon: Send,
    title: 'Deep Telegram Integration',
    summary:
      'Expanding our Telegram alert bot into a full Telegram Mini App so traders can browse markets, chat with the AI assistant, and settle P2P orders right inside Telegram.',
    points: [
      'Full Telegram Mini App trading interface',
      'Bot commands for quotes, orders & alerts',
      'Instant release & payment notifications',
    ],
  },
  {
    phase: 'Phase 4',
    status: 'Planned',
    tone: 'planned' as const,
    icon: Smartphone,
    title: 'Native Android & iOS Apps',
    summary:
      'Dedicated mobile apps built for mobile-first South Asian users with passkey/biometric wallet UX, real-time push notifications, and sub-second Arc settlement.',
    points: [
      'Native iOS & Android apps',
      'Biometric & passkey self-custody UX',
      'Real-time push alerts for every order step',
    ],
  },
] as const

export function Roadmap() {
  const docsHref = isLandingDomain() ? `${DOCS_URL}/roadmap` : '/docs/roadmap'

  return (
    <section id="roadmap" className="mt-28" aria-labelledby="roadmap-title">
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--accent)' }}>
              Product Roadmap
            </p>
            <h2
              id="roadmap-title"
              className="display mt-2 text-balance text-4xl font-bold sm:text-5xl"
              style={{ color: 'var(--accent)' }}
            >
              Built for today, ready for autonomous agents
            </h2>
          </div>

          {isLandingDomain() ? (
            <a
              href={docsHref}
              className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--fill-2)]"
              style={{ background: 'var(--fill-1)', borderColor: 'var(--border)', color: 'var(--ink)' }}
            >
              View full roadmap in Docs <ArrowRight className="size-3.5" style={{ color: 'var(--accent)' }} />
            </a>
          ) : (
            <AppLink
              to="/docs/roadmap"
              className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--fill-2)]"
              style={{ background: 'var(--fill-1)', borderColor: 'var(--border)', color: 'var(--ink)' }}
            >
              View full roadmap in Docs <ArrowRight className="size-3.5" style={{ color: 'var(--accent)' }} />
            </AppLink>
          )}
        </div>
      </Reveal>

      <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {PHASES.map((item, idx) => {
          const Icon = item.icon
          const badgeStyle =
            item.tone === 'live'
              ? {
                  background: 'rgba(16, 185, 129, 0.14)',
                  borderColor: 'rgba(16, 185, 129, 0.38)',
                  color: '#10B981',
                }
              : item.tone === 'next'
                ? {
                    background: 'color-mix(in srgb, var(--accent) 16%, var(--fill-2))',
                    borderColor: 'color-mix(in srgb, var(--accent) 42%, var(--border))',
                    color: 'var(--accent)',
                  }
                : {
                    background: 'var(--fill-2)',
                    borderColor: 'var(--border)',
                    color: 'var(--muted)',
                  }

          return (
            <Reveal key={item.phase} delay={idx * 0.07}>
              <TiltCard className="h-full rounded-3xl">
                <div className="glass flex h-full flex-col rounded-3xl p-6">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="flex size-11 items-center justify-center rounded-2xl"
                      style={{
                        background:
                          item.tone === 'live'
                            ? 'rgba(16, 185, 129, 0.16)'
                            : item.tone === 'next'
                              ? 'var(--accent-bg)'
                              : 'var(--fill-2)',
                        color:
                          item.tone === 'live'
                            ? '#10B981'
                            : item.tone === 'next'
                              ? 'var(--on-accent)'
                              : 'var(--accent)',
                      }}
                    >
                      <Icon className="size-5" />
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider"
                      style={badgeStyle}
                    >
                      {item.tone === 'live' && <span className="size-1.5 rounded-full bg-emerald-400" />}
                      {item.status}
                    </span>
                  </div>

                  <p className="mt-5 font-mono text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--subtle)' }}>
                    {item.phase}
                  </p>
                  <h3 className="display mt-1 text-xl font-bold leading-snug">{item.title}</h3>
                  <p className="mt-2.5 text-pretty text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {item.summary}
                  </p>

                  <ul className="mt-4 space-y-1.5 border-t pt-4 text-xs" style={{ borderColor: 'var(--border)', color: 'var(--ink-2)' }}>
                    {item.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: 'var(--accent)' }} />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </TiltCard>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}
