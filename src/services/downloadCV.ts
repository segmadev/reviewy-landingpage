import html2canvas from 'html2canvas';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href     = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * PDF — clones the CV into the SAME document (so all Tailwind styles work),
 * temporarily hides everything else via @media print CSS, triggers print dialog.
 * No new window needed — avoids all cross-origin/blank page issues.
 */
export function downloadAsPDF(el: HTMLElement, filename: string) {
  const CLONE_ID = '__cv_pdf_clone__';
  const STYLE_ID = '__cv_pdf_style__';

  // Remove any leftover clone from a previous call
  document.getElementById(CLONE_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();

  const clone = el.cloneNode(true) as HTMLElement;
  clone.id = CLONE_ID;
  // Override the off-screen positioning that the source element has
  clone.style.cssText = `
    position: static !important;
    left: 0 !important;
    top: 0 !important;
    width: 794px;
    z-index: auto !important;
    pointer-events: none;
    background: white;
  `;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    @page { margin: 0; size: A4 portrait; }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; background: white !important; }
      body > *:not(#${CLONE_ID}) { display: none !important; visibility: hidden !important; }
      #${CLONE_ID} { display: block !important; visibility: visible !important; position: static !important; width: 210mm !important; margin: 0 !important; }
      /* Keep the template's colour blocks (sidebar, header bands, pills) when the
         print dialog has "Background graphics" turned off, which is the default. */
      #${CLONE_ID}, #${CLONE_ID} * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      /* Templates set min-height: 297mm plus padding. With content-box sizing that
         is taller than one A4 page, which adds a blank second page. Border-box
         makes the padding part of the 297mm, so a short CV stays on one page. */
      #${CLONE_ID} [style*="min-height"] { box-sizing: border-box !important; min-height: 296.5mm !important; }
      /* CVPreview wraps the template in an inline-block, which adds a few px of
         line-box gap below it and can push a short CV onto a second page. */
      #${CLONE_ID} div[style*="inline-block"] { display: block !important; }
    }
  `;

  document.title = filename;
  document.head.appendChild(style);
  document.body.appendChild(clone);

  // Give the browser one frame to render, then print
  requestAnimationFrame(() => {
    setTimeout(() => {
      window.print();
      // Clean up after the print dialog is dismissed (2 s grace period)
      setTimeout(() => {
        clone.remove();
        style.remove();
      }, 2000);
    }, 150);
  });
}

const LAYOUT_DISPLAYS = ['flex', 'inline-flex', 'grid', 'inline-grid'];
const LAYOUT_PROPS = [
  'display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content',
  'gap', 'row-gap', 'column-gap', 'grid-template-columns', 'grid-template-rows',
];

/**
 * Word ignores flexbox and grid, so it stacks a two-column CV into one column.
 * This returns a copy where each flex/grid box is a table with the same cells,
 * widths and gaps, which Word lays out correctly.
 */
export function flattenLayoutForWord(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  // Index-aligned pairs: each original element and its clone. Captured before
  // any DOM changes, so the pairs stay valid while we rewrite parents.
  const srcEls = [source, ...Array.from(source.querySelectorAll<HTMLElement>('*'))];
  const dstEls = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))];

  srcEls.forEach((src, i) => {
    const dst = dstEls[i];
    const cs = getComputedStyle(src);
    if (!LAYOUT_DISPLAYS.includes(cs.display) || !dst.parentNode) return;

    const items = Array.from(dst.children) as HTMLElement[];
    if (!items.length) return;

    const srcItems = Array.from(src.children) as HTMLElement[];
    const isGrid = cs.display.includes('grid');
    const isColumn = !isGrid && cs.flexDirection.startsWith('column');
    const colCount = isColumn
      ? 1
      : isGrid
        ? Math.max(1, cs.gridTemplateColumns.split(' ').filter(Boolean).length)
        : items.length;

    // Column widths come from the measured layout. If nothing is measured
    // (hidden or no layout), fall back to equal columns.
    const colW = Array.from({ length: colCount }, (_, c) =>
      isColumn ? 100 : srcItems[c]?.getBoundingClientRect().width ?? 0);
    const sum = colW.reduce((a, b) => a + b, 0);
    const pct = colW.map(w => (sum > 0 ? (w / sum) * 100 : 100 / colCount));

    const colGap = isColumn ? 0 : parseFloat(cs.columnGap) || 0;
    const rowGap = parseFloat(cs.rowGap) || 0;

    const table = document.createElement('table');
    table.setAttribute('cellpadding', '0');
    table.setAttribute('cellspacing', '0');
    table.setAttribute('width', '100%');
    table.style.cssText = 'width:100%;border-collapse:collapse;table-layout:fixed;';

    for (let r = 0; r < items.length; r += colCount) {
      if (r > 0 && rowGap) {
        const spacer = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = colCount;
        td.style.cssText = `height:${rowGap}px;font-size:1px;line-height:1px;padding:0;`;
        td.innerHTML = '&nbsp;';
        spacer.appendChild(td);
        table.appendChild(spacer);
      }
      const tr = document.createElement('tr');
      items.slice(r, r + colCount).forEach((item, c) => {
        const td = document.createElement('td');
        td.setAttribute('valign', 'top');
        td.setAttribute('width', `${pct[c].toFixed(2)}%`);
        td.style.cssText = `width:${pct[c].toFixed(2)}%;vertical-align:top;padding:0;`
          + (c > 0 && colGap ? `padding-left:${colGap}px;` : '');
        // The cell sets the width now, so the child fills it instead of keeping
        // its own fixed px width (which would overflow the cell).
        item.style.width = '100%';
        item.style.boxSizing = 'border-box';
        item.style.flexShrink = '';
        td.appendChild(item);
        tr.appendChild(td);
      });
      table.appendChild(tr);
    }

    // Keep the box's own look (background, padding, size) on a wrapper div.
    const wrapper = document.createElement('div');
    wrapper.setAttribute('style', dst.getAttribute('style') || '');
    LAYOUT_PROPS.forEach(p => wrapper.style.removeProperty(p));
    wrapper.appendChild(table);
    dst.replaceWith(wrapper);
  });

  return clone;
}

/**
 * DOC — Word-compatible HTML file downloaded directly.
 * Flex/grid layouts are converted to tables first, since Word cannot render them.
 */
/** Usable width of an A4 page in Word at 1.5 cm margins, in CSS px (96 dpi). */
const WORD_TEXT_WIDTH_PX = 680;

/**
 * Word lays out fixed-size boxes literally. Template roots are 794px wide and
 * have a min-height of a full A4 page, so Word splits and pushes content off
 * the page. Make wide boxes fill the page width and drop min-heights.
 */
export function fitForWord(root: HTMLElement): HTMLElement {
  root.querySelectorAll<HTMLElement>('*').forEach(node => {
    node.style.removeProperty('min-height');
    if (node.style.display === 'inline-block') node.style.display = 'block';
    const w = parseFloat(node.style.width);
    if (node.style.width.endsWith('px') && w > WORD_TEXT_WIDTH_PX) {
      node.style.width = '100%';
      // Keep padding inside the 100%, otherwise the box grows past the page.
      node.style.boxSizing = 'border-box';
    }
  });
  return root;
}

export function downloadAsDoc(el: HTMLElement, filename: string) {
  const body = fitForWord(flattenLayoutForWord(el)).innerHTML;
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <title>${filename}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    body  { font-family: Arial, sans-serif; font-size: 11pt; line-height: 1.4; }
    h1    { font-size: 18pt; font-weight: bold; margin-bottom: 4pt; }
    h2    { font-size: 13pt; font-weight: bold; margin-top: 10pt; margin-bottom: 3pt; }
    h3    { font-size: 11pt; font-weight: bold; }
    p, li { font-size: 10pt; margin: 2pt 0; }
    @page { margin: 1.5cm; size: A4; }
  </style>
</head>
<body>${body}</body>
</html>`;

  const blob = new Blob(['﻿', html], { type: 'application/msword' });
  triggerDownload(blob, `${filename}.doc`);
}

/**
 * PNG image — temporarily places a visible clone at position 0,0 at full scale,
 * captures with html2canvas at 2× resolution, then removes the clone.
 * This avoids the off-screen / z-index issues with the hidden print element.
 */
export async function downloadAsImage(el: HTMLElement, filename: string) {
  const CLONE_ID = '__cv_img_clone__';
  document.getElementById(CLONE_ID)?.remove();

  const clone = el.cloneNode(true) as HTMLElement;
  clone.id = CLONE_ID;
  clone.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 794px;
    z-index: 99999;
    background: white;
    pointer-events: none;
  `;

  document.body.appendChild(clone);

  // Allow one render frame so html2canvas sees the correct layout
  await new Promise<void>(r => setTimeout(r, 200));

  try {
    const canvas = await html2canvas(clone, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: 794,
      height: clone.scrollHeight,
      windowWidth: 794,
      // Without this, html2canvas clips to the browser window height, which cuts off long CVs.
      windowHeight: clone.scrollHeight,
    });

    canvas.toBlob(blob => {
      if (blob) triggerDownload(blob, `${filename}.png`);
    }, 'image/png');
  } finally {
    clone.remove();
  }
}
