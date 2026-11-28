import { ArrowRight, Bot, CheckCircle2, Send, Smartphone } from 'lucide-react'
import { DOCS_URL, isLandingDomain } from '@/lib/router'
import { AppLink } from '@/components/AppLink'
import { Reveal } from '@/components/fx/Reveal'

const PHASES = [
  {
    step: 'PHASE 01 · LIVE',
    title: 'Arc Mainnet & In-Chat AI',
    progress: 100,
    live: true,
    icon: CheckCircle2,
    description:
      'Verified USDC & EURC P2P escrow (v2.3) across 8 South Asian currencies, on-chain swap, Circle CCTP/CCTPx bridge, and full in-chat AI trading.',
  },
  {
    step: 'PHASE 02 · NEXT',
    title: 'Deep Telegram Integration',
    progress: 55,
    live: false,
    icon: Send,
    description:
      'Full Telegram Mini App + interactive bot commands so traders browse P2P markets, chat with AI, and settle orders natively inside Telegram.',
  },
  {
    step: 'PHASE 03 · PLANNED',
    title: 'Android & iOS App',
    progress: 30,
    live: false,
    icon: Smartphone,
    description:
      'Native mobile apps built for South Asia with biometric & passkey self-custody wallets, instant push alerts, and sub-second Arc settlement.',
  },
  {
    step: 'PHASE 04 · PLANNED',
    title: 'Fully Agentic P2P, Swap & Bridge',
    progress: 15,
    live: false,
    icon: Bot,
    description:
      'Open MCP servers & Circle Agent Wallets so external AI agents trade P2P, swap, and bridge on OnPeer programmatically without opening the site.',
  },
] as const

/**
 * Continuous 4-card interlocking ribbon path (viewBox 0 0 1200 400):
 * - Card 1: x 12..268
 * - Gap 1-2 (x 268..316): top U-dip (y=72), bottom U-arch (y=265)
 * - Card 2: x 316..572
 * - Gap 2-3 (x 572..620): deep center top U-dip (y=198), low bottom U-arch (y=320)
 * - Card 3: x 620..876
 * - Gap 3-4 (x 876..924): top U-dip (y=72), bottom U-arch (y=265)
 * - Card 4: x 924..1188
 */
const RIBBON_PATH = [
  'M 40 16',
  // Card 1 top -> Gap 1-2 top dip
  'H 240 Q 268 16 268 44 V 54 A 24 24 0 0 0 316 54 V 44 Q 316 16 344 16',
  // Card 2 top -> Gap 2-3 deep center dip
  'H 544 Q 572 16 572 44 V 176 A 24 24 0 0 0 620 176 V 44 Q 620 16 648 16',
  // Card 3 top -> Gap 3-4 top dip
  'H 848 Q 876 16 876 44 V 54 A 24 24 0 0 0 924 54 V 44 Q 924 16 952 16',
  // Card 4 top -> right edge -> Card 4 bottom
  'H 1160 Q 1188 16 1188 44 V 356 Q 1188 384 1160 384',
  // Card 4 bottom -> Gap 3-4 bottom arch
  'H 952 Q 924 384 924 356 V 268 A 24 24 0 0 0 876 268 V 356 Q 876 384 848 384',
  // Card 3 bottom -> Gap 2-3 low bottom arch
  'H 648 Q 620 384 620 356 V 332 A 24 24 0 0 0 572 332 V 356 Q 572 384 544 384',
  // Card 2 bottom -> Gap 1-2 bottom arch
  'H 344 Q 316 384 316 356 V 268 A 24 24 0 0 0 268 268 V 356 Q 268 384 240 384',
  // Card 1 bottom -> left edge -> close
  'H 40 Q 12 384 12 356 V 44 Q 12 16 40 16 Z',
].join(' ')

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
            Where OnPeer is headed next
          </h2>
          <p className="mt-3 max-w-xl text-sm" style={{ color: 'var(--muted)' }}>
            Live on Arc Mainnet today — expanding into Telegram, native mobile apps, and fully autonomous agent commerce.
          </p>
        </div>
      </Reveal>

      {/* Desktop: Continuous glowing interlocking 4-card SVG ribbon */}
      <Reveal delay={0.08}>
        <div className="relative mt-12 hidden lg:block">
          <svg
            viewBox="0 0 1200 400"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient id="onpeer-roadmap-stroke" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FF8A3D" stopOpacity="0.95" />
                <stop offset="35%" stopColor="#FF5A00" stopOpacity="0.85" />
                <stop offset="65%" stopColor="#FFB074" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#FF5A00" stopOpacity="0.9" />
              </linearGradient>

              <radialGradient id="onpeer-glow-1" cx="20%" cy="95%" r="32%">
                <stop offset="0%" stopColor="#FF5A00" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#FF5A00" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="onpeer-glow-2" cx="35%" cy="95%" r="30%">
                <stop offset="0%" stopColor="#FF5A00" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#FF5A00" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="onpeer-glow-3" cx="68%" cy="95%" r="30%">
                <stop offset="0%" stopColor="#FF5A00" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#FF5A00" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="onpeer-glow-4" cx="84%" cy="95%" r="32%">
                <stop offset="0%" stopColor="#FF5A00" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#FF5A00" stopOpacity="0" />
              </radialGradient>

              <filter id="onpeer-ribbon-glow" x="-4%" y="-8%" width="108%" height="116%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <clipPath id="onpeer-ribbon-clip">
                <path d={RIBBON_PATH} />
              </clipPath>
            </defs>

            {/* Base translucent surface */}
            <path d={RIBBON_PATH} fill="var(--fill-1)" fillOpacity="0.86" />

            {/* Soft OnPeer orange corner glows inside the ribbon */}
            <g clipPath="url(#onpeer-ribbon-clip)">
              <rect x="0" y="0" width="1200" height="400" fill="url(#onpeer-glow-1)" />
              <rect x="0" y="0" width="1200" height="400" fill="url(#onpeer-glow-2)" />
              <rect x="0" y="0" width="1200" height="400" fill="url(#onpeer-glow-3)" />
              <rect x="0" y="0" width="1200" height="400" fill="url(#onpeer-glow-4)" />
            </g>

            {/* Glowing continuous outline */}
            <path
              d={RIBBON_PATH}
              fill="none"
              stroke="url(#onpeer-roadmap-stroke)"
              strokeWidth="2.4"
              filter="url(#onpeer-ribbon-glow)"
            />
          </svg>

          {/* 4-column content aligned cleanly inside each ribbon panel */}
          <div className="relative z-10 grid grid-cols-4 gap-10 px-6 py-11">
            {PHASES.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.step} className="flex min-h-[296px] flex-col items-center px-3 text-center">
                  <span
                    className="flex size-12 items-center justify-center rounded-2xl"
                    style={{
                      background: item.live
                        ? 'color-mix(in srgb, #10B981 18%, var(--fill-2))'
                        : 'color-mix(in srgb, var(--accent) 18%, var(--fill-2))',
                      color: item.live ? '#10B981' : 'var(--accent)',
                      boxShadow: item.live
                        ? '0 0 24px -4px rgba(16,185,129,0.45)'
                        : '0 0 24px -4px var(--accent-glow)',
                    }}
                  >
                    <Icon className="size-6" />
                  </span>

                  {/* Infographic progress bar */}
                  <div
                    className="mt-6 h-1.5 w-36 overflow-hidden rounded-full"
                    style={{ background: 'color-mix(in srgb, var(--ink) 12%, transparent)' }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${item.progress}%`,
                        background: item.live
                          ? 'linear-gradient(90deg, #10B981, #34D399)'
                          : 'linear-gradient(90deg, #FF5A00, #FF9A4D)',
                        boxShadow: item.live ? '0 0 12px rgba(16,185,129,0.7)' : '0 0 12px rgba(255,90,0,0.7)',
                      }}
                    />
                  </div>

                  <p
                    className="mt-4 font-mono text-[11px] font-bold uppercase tracking-[0.16em]"
                    style={{ color: item.live ? '#10B981' : 'var(--accent)' }}
                  >
                    {item.step}
                  </p>
                  <h3 className="display mt-1.5 text-lg font-bold leading-snug">{item.title}</h3>
                  <p className="mt-2.5 text-pretty text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {item.description}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </Reveal>

      {/* Mobile & Tablet: Stacked glowing OnPeer-themed cards */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:hidden">
        {PHASES.map((item, idx) => {
          const Icon = item.icon
          return (
            <Reveal key={item.step} delay={idx * 0.06}>
              <div
                className="relative overflow-hidden rounded-3xl border p-6 text-center"
                style={{
                  background:
                    'radial-gradient(circle at 50% 105%, rgba(255,90,0,0.22), transparent 62%), var(--fill-1)',
                  borderColor: 'color-mix(in srgb, var(--accent) 48%, var(--border))',
                  boxShadow: '0 0 28px -14px rgba(255,90,0,0.45)',
                }}
              >
                <span
                  className="mx-auto flex size-12 items-center justify-center rounded-2xl"
                  style={{
                    background: item.live
                      ? 'color-mix(in srgb, #10B981 18%, var(--fill-2))'
                      : 'color-mix(in srgb, var(--accent) 18%, var(--fill-2))',
                    color: item.live ? '#10B981' : 'var(--accent)',
                  }}
                >
                  <Icon className="size-6" />
                </span>

                <div
                  className="mx-auto mt-5 h-1.5 w-32 overflow-hidden rounded-full"
                  style={{ background: 'color-mix(in srgb, var(--ink) 12%, transparent)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${item.progress}%`,
                      background: item.live
                        ? 'linear-gradient(90deg, #10B981, #34D399)'
                        : 'linear-gradient(90deg, #FF5A00, #FF9A4D)',
                    }}
                  />
                </div>

                <p
                  className="mt-4 font-mono text-[11px] font-bold uppercase tracking-[0.16em]"
                  style={{ color: item.live ? '#10B981' : 'var(--accent)' }}
                >
                  {item.step}
                </p>
                <h3 className="display mt-1 text-lg font-bold">{item.title}</h3>
                <p className="mt-2 text-pretty text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                  {item.description}
                </p>
              </div>
            </Reveal>
          )
        })}
      </div>

      {/* Link to detailed Docs Roadmap */}
      <div className="mt-7 flex justify-center">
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
