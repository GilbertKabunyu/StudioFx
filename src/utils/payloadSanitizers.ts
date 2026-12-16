import type { AgentConfig } from '../types/trading';

const ALLOWED_CONFLUENCE = [
  'Price Action',
  'Smart Money Concept',
  'Candlestick Pattern',
] as const;

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (cleaned.length > 0 && /^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

export function clampText(value: string | undefined, maxLen: number): string {
  return (value ?? '').slice(0, maxLen);
}

export function normalizeConfluenceModes(
  modes: AgentConfig['confluenceModes'] | undefined
): AgentConfig['confluenceModes'] {
  const filtered = (modes ?? []).filter(
    (m): m is AgentConfig['confluenceModes'][number] =>
      (ALLOWED_CONFLUENCE as readonly string[]).includes(m)
  );
  const unique = Array.from(new Set(filtered)).slice(0, 3);
  return unique.length > 0 ? unique : ['Smart Money Concept'];
}
