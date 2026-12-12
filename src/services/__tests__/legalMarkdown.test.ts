import { describe, expect, it } from 'vitest';
import { parseInline, parseLegalMarkdown } from '../legalMarkdown';

describe('parseLegalMarkdown', () => {
  it('reads headings, paragraphs, bullets and rules', () => {
    const blocks = parseLegalMarkdown(
      '# Title\r\n\r\n**Effective Date:** 6 Sept\r\n**Last Updated:** 6 Sept\r\n\r\n## 1. Section\r\n- First\r\n- Second\r\n\r\n---\r\n### A. Sub',
    );
    expect(blocks).toEqual([
      { type: 'heading', level: 1, text: 'Title' },
      { type: 'paragraph', lines: ['**Effective Date:** 6 Sept', '**Last Updated:** 6 Sept'] },
      { type: 'heading', level: 2, text: '1. Section' },
      { type: 'list', items: ['First', 'Second'] },
      { type: 'rule' },
      { type: 'heading', level: 3, text: 'A. Sub' },
    ]);
  });

  it('reads a pipe table, dropping the separator row', () => {
    const [block] = parseLegalMarkdown('| Item | Name |\n|---|---|\n| Sign-in | `rym_access_token` |\n');
    expect(block).toEqual({
      type: 'table',
      header: ['Item', 'Name'],
      rows: [['Sign-in', '`rym_access_token`']],
    });
  });

  it('does not treat bold lines as bullets', () => {
    const [block] = parseLegalMarkdown('**Bold start** continues');
    expect(block).toEqual({ type: 'paragraph', lines: ['**Bold start** continues'] });
  });
});

describe('parseInline', () => {
  it('splits bold text, markdown links and email autolinks', () => {
    expect(parseInline('Email <support@reviewyme.com> or **read** [this](/privacy)')).toEqual([
      { type: 'text', value: 'Email ' },
      { type: 'link', label: 'support@reviewyme.com', href: 'mailto:support@reviewyme.com' },
      { type: 'text', value: ' or ' },
      { type: 'strong', value: 'read' },
      { type: 'text', value: ' ' },
      { type: 'link', label: 'this', href: '/privacy' },
    ]);
  });

  it('keeps inline code and turns bare URLs into links without trailing punctuation', () => {
    expect(parseInline('Key `rym_user`, see https://policies.google.com/privacy.')).toEqual([
      { type: 'text', value: 'Key ' },
      { type: 'code', value: 'rym_user' },
      { type: 'text', value: ', see ' },
      { type: 'link', label: 'https://policies.google.com/privacy', href: 'https://policies.google.com/privacy' },
      { type: 'text', value: '.' },
    ]);
  });

  it('drops links with unsafe schemes and keeps their label as text', () => {
    expect(parseInline('[click](javascript:void0)')).toEqual([{ type: 'text', value: 'click' }]);
  });
});
