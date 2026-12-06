/**
 * Small, dependency-free parser for the Markdown subset the legal documents use:
 * `#`/`##`/`###` headings, `-` bullets, `---` rules, paragraphs, `**bold**`, `[label](url)` and `<email>`.
 * Output is plain data; the renderer turns it into React elements, so no HTML is ever injected.
 */

export type LegalBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'list'; items: string[] }
  | { type: 'rule' };

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'strong'; value: string }
  | { type: 'link'; label: string; href: string };

export function parseLegalMarkdown(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;

  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', lines: paragraph });
      paragraph = [];
    }
    if (list) {
      blocks.push({ type: 'list', items: list });
      list = null;
    }
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();

    if (!line) {
      flush();
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() });
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line)) {
      flush();
      blocks.push({ type: 'rule' });
      continue;
    }

    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (paragraph.length > 0) flush();
      list = list ?? [];
      list.push(bullet[1]);
      continue;
    }

    if (list) flush();
    paragraph.push(line);
  }

  flush();
  return blocks;
}

const INLINE_PATTERN = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|<([^<>\s]+@[^<>\s]+)>/g;

const SAFE_HREF = /^(https?:\/\/|mailto:|\/(?!\/))/i;

export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let cursor = 0;

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > cursor) tokens.push({ type: 'text', value: text.slice(cursor, index) });

    if (match[1] !== undefined) {
      tokens.push({ type: 'strong', value: match[1] });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      if (SAFE_HREF.test(match[3])) {
        tokens.push({ type: 'link', label: match[2], href: match[3] });
      } else {
        tokens.push({ type: 'text', value: match[2] });
      }
    } else if (match[4] !== undefined) {
      tokens.push({ type: 'link', label: match[4], href: `mailto:${match[4]}` });
    }

    cursor = index + match[0].length;
  }

  if (cursor < text.length) tokens.push({ type: 'text', value: text.slice(cursor) });
  return tokens;
}
