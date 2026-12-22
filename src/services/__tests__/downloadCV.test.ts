import { describe, it, expect } from 'vitest';
import { flattenLayoutForWord } from '../downloadCV';

function makeCv(): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = `
    <div style="display:flex;flex-direction:row;background:#fff;">
      <div style="width:30%;background:#2c3e50;"><h1>Jane Sample</h1></div>
      <div style="width:70%;"><p>Main column</p></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;row-gap:6px;">
      <span>Skill A</span><span>Skill B</span><span>Skill C</span>
    </div>`;
  document.body.appendChild(host);
  return host;
}

describe('flattenLayoutForWord', () => {
  it('turns flex rows into a table so Word keeps the columns side by side', () => {
    const host = makeCv();
    const out = flattenLayoutForWord(host);
    const html = out.innerHTML;

    expect(html).not.toMatch(/display:\s*flex/);
    expect(out.querySelector('table')).not.toBeNull();
    const firstRow = out.querySelector('table tr');
    expect(firstRow?.querySelectorAll(':scope > td').length).toBe(2);
    expect(out.textContent).toContain('Jane Sample');
    expect(out.textContent).toContain('Main column');
    host.remove();
  });

  it('keeps the box background on a wrapper and does not change the live DOM', () => {
    const host = makeCv();
    flattenLayoutForWord(host);
    // The live element is untouched.
    expect(host.innerHTML).toContain('display:flex');
    host.remove();

    const again = makeCv();
    const out = flattenLayoutForWord(again);
    const wrapper = out.firstElementChild as HTMLElement;
    expect(wrapper.style.background).toContain('rgb(255, 255, 255)');
    again.remove();
  });

  it('lays grid cells into rows of the grid column count', () => {
    const host = makeCv();
    const out = flattenLayoutForWord(host);
    const gridTable = out.querySelectorAll('table')[1];
    // Skip the row-gap spacer cells (they have colspan); count content cells per row.
    const cellCounts = Array.from(gridTable.querySelectorAll('tr'))
      .map(tr => tr.querySelectorAll(':scope > td:not([colspan])').length)
      .filter(n => n > 0);
    // 3 items in a 2-column grid -> rows of 2 and 1
    expect(cellCounts).toEqual([2, 1]);
    host.remove();
  });
});
