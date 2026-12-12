/**
 * Small, dependency-free parser for the Markdown subset the legal documents use:
 * `#`/`##`/`###` headings, `-` bullets, `---` rules, pipe tables, paragraphs,
 * `**bold**`, `` `code` ``, `[label](url)`, bare `https://` URLs and `<email>`.
 * Output is plain data; the renderer turns it into React elements, so no HTML is ever injected.
 */

export type LegalBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'list'; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] }
  | { type: 'rule' };

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'strong'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; href: string };

/** Splits one `| a | b |` row into trimmed cells. */
function splitTableRow(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** Turns collected `|` lines into a table block. The second row is the header separator (`|---|`). */
function buildTable(rows: string[]): LegalBlock | null {
  const parsed = rows.map(splitTableRow);
  const [header, ...rest] = parsed;
  if (!header) return null;
  const isSeparator = (cells: string[]) => cells.every((cell) => /^:?-{3,}:?$/.test(cell));
  const body = rest.length > 0 && isSeparator(rest[0]) ? rest.slice(1) : rest;
  return { type: 'table', header, rows: body };
}

export function parseLegalMarkdown(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;
  let table: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', lines: paragraph });
      paragraph = [];
    }
    if (list) {
      blocks.push({ type: 'list', items: list });
      list = null;
    }
    if (table.length > 0) {
      const built = buildTable(table);
      if (built) blocks.push(built);
      table = [];
    }
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();

    if (!line) {
      flush();
      continue;
    }

    if (line.startsWith('|')) {
      if (paragraph.length > 0 || list) flush();
      table.push(line);
      continue;
    }

    if (table.length > 0) flush();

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

// Groups: 1 bold text, 2 code text, 3 link label, 4 link href, 5 email, 6 bare URL.
// A bare URL never takes a trailing full stop, comma or closing bracket.
const INLINE_PATTERN =
  /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|<([^<>\s]+@[^<>\s]+)>|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g;

const SAFE_HREF = /^(https?:\/\/|mailto:|\/(?!\/))/i;

export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let cursor = 0;

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > cursor) tokens.push({ type: 'text', value: text.slice(cursor, index) });

    if (match[1] !== undefined) {
      tokens.push({ type: 'strong', value: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'code', value: match[2] });
    } else if (match[3] !== undefined && match[4] !== undefined) {
      if (SAFE_HREF.test(match[4])) {
        tokens.push({ type: 'link', label: match[3], href: match[4] });
      } else {
        tokens.push({ type: 'text', value: match[3] });
      }
    } else if (match[5] !== undefined) {
      tokens.push({ type: 'link', label: match[5], href: `mailto:${match[5]}` });
    } else if (match[6] !== undefined) {
      tokens.push({ type: 'link', label: match[6], href: match[6] });
    }

    cursor = index + match[0].length;
  }

  if (cursor < text.length) tokens.push({ type: 'text', value: text.slice(cursor) });
  return tokens;
}
