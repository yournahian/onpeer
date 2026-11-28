/**
 * Shared AI provider types used by Cloudflare Worker AI settings (`AI_SETTINGS_KV`).
 */
export type ProviderId = 'openrouter' | 'groq' | 'gemini' | 'custom'

export const PROVIDER_IDS: ProviderId[] = ['openrouter', 'groq', 'gemini', 'custom']

export type SavedProvider = { apiKey?: string; model?: string; baseUrl?: string; label?: string }
export type SavedSettings = { active?: ProviderId; providers: Partial<Record<ProviderId, SavedProvider>> }
