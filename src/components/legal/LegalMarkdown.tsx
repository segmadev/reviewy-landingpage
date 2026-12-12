import { Fragment } from 'react';
import { parseInline, parseLegalMarkdown, type InlineToken, type LegalBlock } from '../../services/legalMarkdown';

interface LegalMarkdownProps {
  source: string;
}

function renderInline(text: string) {
  return parseInline(text).map((token: InlineToken, index) => {
    switch (token.type) {
      case 'strong':
        return <strong key={index} className="font-semibold text-gray-900">{token.value}</strong>;
      case 'code':
        return (
          <code key={index} className="rounded bg-gray-100 px-1 py-0.5 font-mono text-[0.8em] text-gray-800 break-all">
            {token.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={index}
            href={token.href}
            className="font-medium text-primary underline underline-offset-2 hover:text-primary-hover"
            {...(token.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {token.label}
          </a>
        );
      default:
        return <Fragment key={index}>{token.value}</Fragment>;
    }
  });
}

function renderBlock(block: LegalBlock, index: number) {
  switch (block.type) {
    case 'heading':
      if (block.level === 1) return null; // The page header already shows the document title.
      if (block.level === 2) {
        return (
          <h2 key={index} className="mt-10 text-lg font-bold tracking-tight text-gray-950 first:mt-0">
            {renderInline(block.text)}
          </h2>
        );
      }
      return (
        <h3 key={index} className="mt-6 text-base font-semibold text-gray-900">
          {renderInline(block.text)}
        </h3>
      );
    case 'paragraph':
      return (
        <p key={index} className="mt-3 text-sm leading-7 text-gray-700">
          {block.lines.map((line, lineIndex) => (
            <Fragment key={lineIndex}>
              {lineIndex > 0 && <br />}
              {renderInline(line)}
            </Fragment>
          ))}
        </p>
      );
    case 'list':
      return (
        <ul key={index} className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7 text-gray-700">
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    case 'table':
      return (
        <div key={index} className="mt-4 overflow-x-auto rounded-lg border border-gray-200">
          <table className="min-w-full divide-y divide-gray-200 text-left text-xs leading-5 text-gray-700">
            <thead className="bg-gray-50">
              <tr>
                {block.header.map((cell, cellIndex) => (
                  <th key={cellIndex} scope="col" className="px-3 py-2 font-semibold text-gray-900">
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-2 align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'rule':
      return <hr key={index} className="my-8 border-gray-100" />;
  }
}

/** Renders the legal Markdown as React elements (no raw HTML). */
export default function LegalMarkdown({ source }: LegalMarkdownProps) {
  return <div className="legal-markdown">{parseLegalMarkdown(source).map(renderBlock)}</div>;
}
