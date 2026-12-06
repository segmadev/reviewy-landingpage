import { API_CONFIG } from '../config/api.config';
import type { LegalDocumentSlug } from '../config/legal';

/** Documents served by the backend `/content?type=...` endpoint. Others keep their placeholder copy. */
const REMOTE_CONTENT_TYPES: Partial<Record<LegalDocumentSlug, string>> = {
  privacy: 'privacy-policy',
  terms: 'terms',
  disclaimer: 'disclaimer',
};

export function hasRemoteLegalContent(slug: LegalDocumentSlug): boolean {
  return slug in REMOTE_CONTENT_TYPES;
}

/** Returns the document as Markdown. Throws on network or HTTP errors. */
export async function fetchLegalContent(slug: LegalDocumentSlug, signal?: AbortSignal): Promise<string> {
  const type = REMOTE_CONTENT_TYPES[slug];
  if (!type) throw new Error(`No remote content for "${slug}".`);

  const response = await fetch(`${API_CONFIG.GATEWAY_URL}/content?type=${encodeURIComponent(type)}`, {
    method: 'GET',
    headers: { Accept: 'text/markdown, text/plain' },
    signal,
  });
  if (!response.ok) throw new Error(`Failed to load ${type} (HTTP ${response.status}).`);
  return response.text();
}
