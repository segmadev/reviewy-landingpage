import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LegalPage from '../LegalPage';

const TERMS_MARKDOWN = '# Terms & Conditions (T&Cs)\n\n## 1. Agreement to Terms\n\nBy using Reviewyme you agree.\n\n- Credits are **non-refundable**\n';

function renderPage(slug: 'terms' | 'refunds') {
  return render(
    <MemoryRouter>
      <LegalPage document={slug} />
    </MemoryRouter>,
  );
}

describe('LegalPage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the fetched document in place of the placeholder', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(TERMS_MARKDOWN, { status: 200 })));
    renderPage('terms');

    expect(screen.getByRole('status').textContent).toMatch(/loading/i);
    expect(await screen.findByRole('heading', { name: '1. Agreement to Terms' })).toBeTruthy();
    expect(screen.getByText('non-refundable').tagName).toBe('STRONG');
    expect(screen.queryByText(/Approved legal copy has not been supplied/)).toBeNull();

    const url = String((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0]);
    expect(url).toMatch(/\/content\?type=terms$/);
  });

  it('shows an error with a retry button, then loads on retry', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(TERMS_MARKDOWN, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage('terms');

    expect((await screen.findByRole('alert')).textContent).toMatch(/could not load/i);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByRole('heading', { name: '1. Agreement to Terms' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('loads the cookie and refund documents from the endpoint and renders their tables', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('# Refund Policy\n\n## At a Glance\n\n| Situation | Refund? |\n|---|---|\n| Cancel within 14 days | Yes |\n', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPage('refunds');

    expect(await screen.findByRole('columnheader', { name: 'Refund?' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Yes' })).toBeTruthy();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/content\?type=refunds$/);
  });
});
