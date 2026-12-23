import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { qrPath } from '../utils/item-code';

/**
 * Print and export colours. Paper is always light, so these are the light
 * values of the theme tokens in src/styles/_tokens.scss (U9).
 */
export const PRINT_COLORS = {
  text: '#3b3b3b',
  textStrong: '#1f1f1f',
  muted: '#616161',
  border: '#e5e5e5',
  borderStrong: '#cecece',
  surface: '#f8f8f8',
  accent: '#005fb8',
  accentHover: '#004a8f',
  onAccent: '#ffffff',
  accentSubtle: '#e1ecf8',
} as const;

/** What a printed label says about an item. */
export interface ItemLabel {
  name: string;
  /** The item's barcode. The label shows it as a QR code. */
  code: string;
  /** Short lines under the name, such as the quantity and the expiry date. */
  details: string[];
}

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/** Printing from a window of its own. Apart from ExportService, which brings the large PDF library with it. */
@Injectable({ providedIn: 'root' })
export class PrintService {
  private transloco = inject(TranslocoService);

  print(html: string): void {
    const printWindow = window.open('', '_blank', 'width=800,height=600');
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
      // Auto-print after a short delay to ensure content is loaded
      setTimeout(() => {
        printWindow.print();
      }, 250);
    } else {
      alert(this.transloco.translate('export.allowPopups'));
    }
  }

  /** Print one label, on its own small page or at the top of a sheet (F8). */
  printLabel(label: ItemLabel): void {
    const { path, size } = qrPath(label.code);
    this.print(`
      <!DOCTYPE html>
      <html lang="${this.transloco.getActiveLang()}">
      <head>
        <meta charset="UTF-8">
        <title>${escapeHtml(label.name)}</title>
        <style>
          @page { margin: 2mm; }
          body { margin: 0; font-family: system-ui, sans-serif; font-size: 9pt; color: ${PRINT_COLORS.textStrong}; }
          .label { display: flex; align-items: center; gap: 2mm; max-width: 70mm; break-inside: avoid; }
          .label svg { flex: 0 0 24mm; width: 24mm; height: 24mm; }
          .label div { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
          .label strong { font-size: 12pt; }
          .label code { font-size: 8pt; }
        </style>
      </head>
      <body>
        <div class="label">
          <svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path d="${path}" fill="black" /></svg>
          <div>
            <strong>${escapeHtml(label.name)}</strong>
            ${label.details.map(line => `<span>${escapeHtml(line)}</span>`).join('\n            ')}
            <code>${escapeHtml(label.code)}</code>
          </div>
        </div>
      </body>
      </html>
    `);
  }
}
