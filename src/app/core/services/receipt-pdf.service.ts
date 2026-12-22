import { Injectable, inject } from '@angular/core';
import type { PDFPageProxy } from 'pdfjs-dist';
import { OcrService } from './ocr.service';
import { MAX_RECEIPT_PDF_PAGES } from '../utils/receipt-fingerprint';
import { MAX_RECEIPT_TEXT } from '../utils/receipt-parser';

export class ReceiptPdfLimitError extends Error {}

/** PDF text fragments are often positioned independently (item at left, price at right).
 * Reconstruct lines visually rather than assuming PDF content-stream order. */
export function pdfTextLines(fragments: readonly { text: string; x: number; y: number }[]): string {
  const lines: { y: number; parts: { text: string; x: number }[] }[] = [];
  const sorted = [...fragments]
    .filter(part => part.text.trim())
    .sort((a, b) => a.y - b.y || a.x - b.x);
  for (const fragment of sorted) {
    const last = lines.at(-1);
    if (last && Math.abs(last.y - fragment.y) <= 2) {
      last.parts.push(fragment);
    } else {
      lines.push({ y: fragment.y, parts: [fragment] });
    }
  }
  return lines
    .map(line =>
      line.parts
        .sort((a, b) => a.x - b.x)
        .map(part => part.text.trim())
        .join(' ')
    )
    .join('\n');
}

@Injectable({ providedIn: 'root' })
export class ReceiptPdfService {
  private ocr = inject(OcrService);

  /** Lazy-load PDF.js. Both the worker and its resources are served by PantryPal. */
  async extractText(file: File, signal?: AbortSignal): Promise<string> {
    const pdfjs = await import('pdfjs-dist');
    const base = new URL('assets/pdfjs/', document.baseURI).href;
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    const task = pdfjs.getDocument({
      data: await file.arrayBuffer(),
      cMapUrl: base + 'cmaps/',
      standardFontDataUrl: base + 'standard_fonts/',
      wasmUrl: base + 'wasm/',
      iccUrl: base + 'iccs/',
      maxImageSize: 16_000_000,
      enableXfa: false,
      stopAtErrors: true,
    });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > MAX_RECEIPT_PDF_PAGES) throw new ReceiptPdfLimitError();
      const pages: string[] = [];
      let length = 0;
      for (let index = 1; index <= pdf.numPages; index++) {
        signal?.throwIfAborted();
        const page = await pdf.getPage(index);
        try {
          const viewport = page.getViewport({ scale: 1 });
          const content = await page.getTextContent();
          let text = pdfTextLines(
            content.items.flatMap(item => {
              if (!('str' in item)) return [];
              const [, , , , x, y] = pdfjs.Util.transform(viewport.transform, item.transform);
              return [{ text: item.str, x, y }];
            })
          );
          // A scanned/image-only page has no usable text layer. Render it
          // at a bounded size and pass it through the existing local OCR.
          if (!/\p{L}{2,}/u.test(text)) {
            text = await this.ocrPage(page, signal);
          }
          length += text.length + 1;
          if (length > MAX_RECEIPT_TEXT) throw new ReceiptPdfLimitError();
          pages.push(text);
        } finally {
          page.cleanup();
        }
      }
      return pages.join('\n');
    } finally {
      await task.destroy();
    }
  }

  private async ocrPage(page: PDFPageProxy, signal?: AbortSignal): Promise<string> {
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(
      3,
      2500 / Math.max(original.width, original.height),
      Math.sqrt(4_000_000 / (original.width * original.height))
    );
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    try {
      await page.render({ canvas, viewport }).promise;
      signal?.throwIfAborted();
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          value => (value ? resolve(value) : reject(new Error('Cannot render PDF'))),
          'image/png'
        )
      );
      return await this.ocr.extractReceiptText(
        new File([blob], 'receipt-page.png', { type: 'image/png' })
      );
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
}
