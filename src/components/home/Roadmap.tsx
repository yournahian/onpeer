import { ArrowRight, Bot, CheckCircle2, Database, KeyRound, Send, Smartphone } from 'lucide-react'
import { DOCS_URL, isLandingDomain } from '@/lib/router'
import { AppLink } from '@/components/AppLink'
import { Reveal } from '@/components/fx/Reveal'

const STAGES = [
  {
    num: '1',
    live: true,
    icon: CheckCircle2,
    title: 'Arc Mainnet & AI',
    description:
      'Verified USDC & EURC P2P escrow (v2.3), 8 rails, swap, CCTP bridge & in-chat AI.',
  },
  {
    num: '2',
    live: false,
    icon: Database,
    title: 'Indexer & UX',
    description:
      'Postgres chain indexer, best-price ad badges, merchant analytics, receipts & referrals.',
  },
  {
    num: '3',
    live: false,
    icon: Send,
    title: 'Deep Telegram',
    description:
      'Full Telegram Mini App + interactive bot commands for instant P2P & AI trading.',
  },
  {
    num: '4',
    live: false,
    icon: KeyRound,
    title: 'Passkey & Gateway',
    description:
      'Wallet-free passkey onboarding + Circle Gateway for sub-second merchant liquidity.',
  },
  {
    num: '5',
    live: false,
    icon: Smartphone,
    title: 'Android & iOS',
    description:
      'Native mobile apps for South Asia with biometric self-custody & push alerts.',
  },
  {
    num: '6',
    live: false,
    icon: Bot,
    title: 'Agentic & x402',
    description:
      'OnPeer MCP server, x402 Data API on Circle Agent Marketplace & maker bots.',
  },
] as const

/**
 * Exact 3D diagonal slit pocket + metallic numeral:
 * Scales seamlessly from spacious mobile/tablet cards to a single 6-column desktop row.
 */
function SlitNumeral({ num }: { num: string }) {
  const clipId = `slit-clip-${num}`
  const numGradId = `slit-num-${num}`
  const wedgeGradId = `slit-wedge-${num}`
  const spotGradId = `slit-spot-${num}`
  const tipMaskId = `slit-mask-${num}`
  const tipFadeId = `slit-tipfade-${num}`

  return (
    <svg
      viewBox="0 0 184 220"
      aria-hidden="true"
      className="pointer-events-none h-[196px] w-[158px] shrink-0 select-none overflow-visible xl:h-[186px] xl:w-[148px]"
    >
      <defs>
        <clipPath id={clipId}>
          <polygon points="0,0 184,0 176,16 6,214 0,214" />
        </clipPath>

        <linearGradient id={numGradId} x1="40%" y1="0%" x2="60%" y2="100%">
          <stop offset="0%" stopColor="#FFE9D6" />
          <stop offset="38%" stopColor="#FFB074" />
          <stop offset="76%" stopColor="#FF5A00" />
          <stop offset="100%" stopColor="#FF5A00" stopOpacity="0.45" />
        </linearGradient>

        <linearGradient id={wedgeGradId} x1="112" y1="126" x2="68" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A2F" stopOpacity="0.52" />
          <stop offset="28%" stopColor="#FF5A00" stopOpacity="0.26" />
          <stop offset="70%" stopColor="#FF5A00" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FF5A00" stopOpacity="0" />
        </linearGradient>

        <radialGradient id={spotGradId} cx="78" cy="134" r="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF9E5E" stopOpacity="0.55" />
          <stop offset="45%" stopColor="#FF5A00" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#FF5A00" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={tipFadeId} x1="6" y1="214" x2="176" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="white" stopOpacity="0" />
          <stop offset="18%" stopColor="white" stopOpacity="0.85" />
          <stop offset="50%" stopColor="white" stopOpacity="1" />
          <stop offset="82%" stopColor="white" stopOpacity="0.85" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id={tipMaskId}>
          <rect x="0" y="0" width="184" height="220" fill={`url(#${tipFadeId})`} />
        </mask>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <polygon
          points="6,214 176,16 126,-16 -44,182"
          fill={`url(#${wedgeGradId})`}
          mask={`url(#${tipMaskId})`}
        />

        <text
          x="60"
          y="152"
          textAnchor="middle"
          fill={`url(#${numGradId})`}
          fontFamily="'DM Sans', 'Inter', system-ui, -apple-system, sans-serif"
          fontWeight="900"
          fontSize="144"
          letterSpacing="-6"
          className="transition-transform duration-500 group-hover:-translate-y-1"
        >
          {num}
        </text>

        <circle cx="78" cy="134" r="56" fill={`url(#${spotGradId})`} />
      </g>
    </svg>
  )
}

export function Roadmap() {
  const docsHref = isLandingDomain() ? `${DOCS_URL}/roadmap` : '/docs/roadmap'

  return (
    <section id="roadmap" className="mt-28" aria-labelledby="roadmap-title">
      <Reveal>
        <div className="flex flex-col items-center text-center">
          <p className="text-xs font-bold uppercase tracking-[0.22em]" style={{ color: 'var(--accent)' }}>
            Product Roadmap
          </p>
          <h2
            id="roadmap-title"
            className="display mt-2 text-balance text-4xl font-bold sm:text-5xl"
            style={{ color: 'var(--accent)' }}
          >
            6 Stages to Autonomous Stablecoin Commerce
          </h2>
        </div>
      </Reveal>

      {/* Single horizontal row of all 6 stages on xl desktop, 3x2 on md/lg, 2x3 on sm, 1-col on mobile */}
      <div className="mt-14 grid grid-cols-1 gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 xl:gap-x-2.5">
        {STAGES.map((stage, idx) => {
          const Icon = stage.icon
          const segWidth = 100 / STAGES.length
          const segLeft = idx * segWidth

          return (
            <Reveal key={stage.num} delay={idx * 0.05}>
              <div className="group relative mx-auto flex w-full max-w-[340px] items-start xl:max-w-none">
                <SlitNumeral num={stage.num} />

                <div className="-ml-16 flex min-w-0 flex-1 flex-col items-center pt-11 xl:-ml-[62px] xl:pt-10">
                  <div className="flex items-center gap-1.5">
                    <Icon
                      className="size-5 stroke-[1.5] transition-transform duration-300 group-hover:-translate-y-0.5 xl:size-[22px]"
                      style={{ color: 'var(--accent)' }}
                    />
                    {stage.live && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-wider text-emerald-400">
                        <span className="size-1 rounded-full bg-emerald-400" />
                        Live
                      </span>
                    )}
                  </div>

                  <h3
                    className="display mt-2.5 text-center text-sm font-bold leading-tight xl:text-[14px]"
                    style={{ color: 'var(--ink)' }}
                  >
                    {stage.title}
                  </h3>

                  <div
                    className="relative my-2.5 h-[2px] w-full max-w-[120px] overflow-hidden rounded-full"
                    style={{ background: 'color-mix(in srgb, var(--ink) 16%, transparent)' }}
                  >
                    <span
                      className="absolute top-0 h-full rounded-full"
                      style={{
                        left: `${segLeft}%`,
                        width: `${Math.max(segWidth, 22)}%`,
                        background: 'linear-gradient(90deg, #FF5A00, #FFB074)',
                      }}
                    />
                  </div>

                  <p
                    className="w-full text-left text-xs leading-relaxed xl:text-[11.5px] xl:leading-[1.48]"
                    style={{ color: 'var(--muted)' }}
                  >
                    {stage.description}
                  </p>
                </div>
              </div>
            </Reveal>
          )
        })}
      </div>

      {/* Link to detailed Docs Roadmap */}
      <div className="mt-10 flex justify-center">
        {isLandingDomain() ? (
          <a
            href={docsHref}
            className="inline-flex items-center gap-1.5 rounded-full border px-5 py-2 text-xs font-bold transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--fill-2)]"
            style={{ background: 'var(--fill-1)', borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            View detailed roadmap in Docs <ArrowRight className="size-3.5" style={{ color: 'var(--accent)' }} />
          </a>
        ) : (
          <AppLink
            to="/docs/roadmap"
            className="inline-flex items-center gap-1.5 rounded-full border px-5 py-2 text-xs font-bold transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--fill-2)]"
            style={{ background: 'var(--fill-1)', borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            View detailed roadmap in Docs <ArrowRight className="size-3.5" style={{ color: 'var(--accent)' }} />
          </AppLink>
        )}
      </div>
    </section>
  )
}
