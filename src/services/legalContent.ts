import { API_CONFIG } from '../config/api.config';
import type { LegalDocumentSlug } from '../config/legal';

/** Value of `type` in the backend `/content?type=...` endpoint for each legal document. */
const CONTENT_TYPES: Record<LegalDocumentSlug, string> = {
  privacy: 'privacy-policy',
  terms: 'terms',
  disclaimer: 'disclaimer',
  cookies: 'cookies',
  refunds: 'refunds',
};

/** Returns the document as Markdown. Throws on network or HTTP errors. */
export async function fetchLegalContent(slug: LegalDocumentSlug, signal?: AbortSignal): Promise<string> {
  const type = CONTENT_TYPES[slug];
  const response = await fetch(`${API_CONFIG.GATEWAY_URL}/content?type=${encodeURIComponent(type)}`, {
    method: 'GET',
    headers: { Accept: 'text/markdown, text/plain' },
    signal,
  });
  if (!response.ok) throw new Error(`Failed to load ${type} (HTTP ${response.status}).`);
  return response.text();
}
