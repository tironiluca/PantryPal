import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { resolveDateLocale } from './locale-date-adapter';
import { PluralService } from './plural.service';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ShoppingListItem } from './meal-plan.service';
import { qrPath } from '../utils/item-code';

export interface ExportOptions {
  title?: string;
  groupBy?: 'category' | 'recipe' | 'none';
  includeChecked?: boolean;
  showInventory?: boolean;
  showRecipes?: boolean;
}

/**
 * Print and export colours. Paper is always light, so these are the light
 * values of the theme tokens in src/styles/_tokens.scss (U9).
 */
const PRINT_COLORS = {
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

@Injectable({
  providedIn: 'root',
})
export class ExportService {
  private transloco = inject(TranslocoService);
  private plural = inject(PluralService);

  /** Export text follows the app language, like the screen it was exported from (U7). */
  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`export.${key}`, params);
  }

  private locale(): string {
    return resolveDateLocale(this.transloco.getActiveLang());
  }

  /**
   * Export shopping list to PDF
   */
  exportToPdf(items: ShoppingListItem[], options: ExportOptions = {}): void {
    const {
      title = this.t('shoppingList'),
      groupBy = 'none',
      includeChecked = false,
      showInventory = true,
      showRecipes = true,
    } = options;

    // Create PDF document
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    // Add title
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.text(title, pageWidth / 2, 20, { align: 'center' });

    // Add date
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    const dateStr = new Date().toLocaleDateString(this.locale(), {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    doc.text(dateStr, pageWidth / 2, 28, { align: 'center' });

    // Prepare table data
    const headers = [this.t('item'), this.t('quantity')];
    if (showInventory) headers.push(this.t('inStock'));
    if (showRecipes) headers.push(this.t('forRecipes'));

    const tableData = items.map(item => {
      const row: any[] = [
        item.ingredientName,
        `${this.formatQuantity(item.needed > 0 ? item.needed : item.totalQuantity, item.unit)}`,
      ];

      if (showInventory) {
        row.push(
          item.inventoryQuantity > 0
            ? this.formatQuantity(item.inventoryQuantity, item.unit)
            : '-'
        );
      }

      if (showRecipes) {
        row.push(item.mealPlans.slice(0, 2).join(', ') + (item.mealPlans.length > 2 ? '...' : ''));
      }

      return row;
    });

    // Generate table
    autoTable(doc, {
      head: [headers],
      body: tableData,
      startY: 35,
      theme: 'grid',
      headStyles: {
        fillColor: [67, 160, 71], // Primary green
        textColor: 255,
        fontStyle: 'bold',
      },
      styles: {
        fontSize: 10,
        cellPadding: 4,
      },
      alternateRowStyles: {
        fillColor: [245, 245, 245],
      },
      columnStyles: {
        0: { cellWidth: 60 },
        1: { cellWidth: 30, halign: 'right' },
      },
      didDrawPage: (data) => {
        // Footer
        const pageCount = (doc as any).internal.getNumberOfPages();
        const pageNumber = (doc as any).internal.getCurrentPageInfo().pageNumber;
        doc.setFontSize(8);
        doc.setTextColor(128);
        doc.text(
          this.t('page', { page: pageNumber, count: pageCount }),
          pageWidth / 2,
          doc.internal.pageSize.getHeight() - 10,
          { align: 'center' }
        );
      },
    });

    // Add summary
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`${this.t('summary')}:`, 14, finalY);
    doc.setFont('helvetica', 'normal');
    doc.text(`${this.t('totalItems')} ${items.length}`, 14, finalY + 6);
    doc.text(`${this.t('needToBuyLabel')} ${items.filter(i => i.needed > 0).length}`, 14, finalY + 12);
    doc.text(`${this.t('alreadyInStock')} ${items.filter(i => i.needed === 0).length}`, 14, finalY + 18);

    // Save PDF
    const fileName = `shopping-list-${this.formatDateForFilename()}.pdf`;
    doc.save(fileName);
  }

  /**
   * Export shopping list to CSV
   */
  exportToCsv(items: ShoppingListItem[], options: ExportOptions = {}): void {
    const {
      title = this.t('shoppingList'),
      showInventory = true,
      showRecipes = true,
    } = options;

    // Build CSV content
    let csv = `${title}\n`;
    csv += `${this.t('generated', { date: new Date().toLocaleString(this.locale()) })}\n\n`;

    // Headers
    const headers = [this.t('item'), this.t('totalQuantity'), this.t('unit'), this.t('needToBuy')];
    if (showInventory) headers.push(this.t('inStock'));
    if (showRecipes) headers.push(this.t('forRecipes'));
    csv += headers.map(h => this.escapeCsv(h)).join(',') + '\n';

    // Data rows
    for (const item of items) {
      const row: string[] = [
        this.escapeCsv(item.ingredientName),
        item.totalQuantity.toString(),
        this.escapeCsv(item.unit),
        item.needed.toString(),
      ];

      if (showInventory) {
        row.push(item.inventoryQuantity.toString());
      }

      if (showRecipes) {
        row.push(this.escapeCsv(item.mealPlans.join('; ')));
      }

      csv += row.join(',') + '\n';
    }

    // Download CSV
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `shopping-list-${this.formatDateForFilename()}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /**
   * Generate print-ready HTML for shopping list
   */
  generatePrintHtml(items: ShoppingListItem[], options: ExportOptions = {}): string {
    const {
      title = this.t('shoppingList'),
      showInventory = true,
      showRecipes = true,
    } = options;

    const dateStr = new Date().toLocaleDateString(this.locale(), {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    let html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>${this.escapeHtml(title)}</title>
        <style>
          @media print {
            body { margin: 0; padding: 20px; }
            .no-print { display: none; }
            @page { margin: 1cm; }
          }

          body {
            font-family: Arial, sans-serif;
            max-width: 800px;
            margin: 0 auto;
            padding: 20px;
          }

          h1 {
            text-align: center;
            color: ${PRINT_COLORS.textStrong};
            margin-bottom: 5px;
          }

          .date {
            text-align: center;
            color: ${PRINT_COLORS.muted};
            font-size: 14px;
            margin-bottom: 30px;
          }

          table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 30px;
          }

          th, td {
            padding: 12px;
            text-align: left;
            border-bottom: 1px solid ${PRINT_COLORS.border};
          }

          th {
            background-color: ${PRINT_COLORS.surface};
            color: ${PRINT_COLORS.textStrong};
            border-bottom: 2px solid ${PRINT_COLORS.borderStrong};
            font-weight: bold;
          }

          tr:nth-child(even) {
            background-color: ${PRINT_COLORS.surface};
          }

          tr:hover {
            background-color: ${PRINT_COLORS.accentSubtle};
          }

          .checkbox {
            width: 20px;
            height: 20px;
            border: 2px solid ${PRINT_COLORS.borderStrong};
            display: inline-block;
            margin-right: 10px;
            vertical-align: middle;
          }

          .summary {
            background-color: ${PRINT_COLORS.surface};
            border: 1px solid ${PRINT_COLORS.border};
            padding: 15px;
            border-radius: 4px;
            margin-top: 20px;
          }

          .summary h3 {
            margin-top: 0;
            color: ${PRINT_COLORS.textStrong};
          }

          .summary p {
            margin: 5px 0;
          }

          .print-button {
            background-color: ${PRINT_COLORS.accent};
            color: ${PRINT_COLORS.onAccent};
            padding: 10px 20px;
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 16px;
            margin-bottom: 20px;
          }

          .print-button:hover {
            background-color: ${PRINT_COLORS.accentHover};
          }
        </style>
      </head>
      <body>
        <button class="print-button no-print" onclick="window.print()">🖨️ ${this.escapeHtml(this.t('print'))}</button>

        <h1>${this.escapeHtml(title)}</h1>
        <div class="date">${dateStr}</div>

        <table>
          <thead>
            <tr>
              <th style="width: 40px;">☐</th>
              <th>${this.escapeHtml(this.t('item'))}</th>
              <th style="width: 120px;">${this.escapeHtml(this.t('quantity'))}</th>
              ${showInventory ? `<th style="width: 100px;">${this.escapeHtml(this.t('inStock'))}</th>` : ''}
              ${showRecipes ? `<th>${this.escapeHtml(this.t('forRecipes'))}</th>` : ''}
            </tr>
          </thead>
          <tbody>
    `;

    for (const item of items) {
      const needToBuy = item.needed > 0;
      html += `
        <tr>
          <td><span class="checkbox"></span></td>
          <td><strong>${this.escapeHtml(item.ingredientName)}</strong></td>
          <td>${this.formatQuantity(needToBuy ? item.needed : item.totalQuantity, item.unit)}</td>
          ${
            showInventory
              ? `<td>${
                  item.inventoryQuantity > 0
                    ? this.formatQuantity(item.inventoryQuantity, item.unit)
                    : '-'
                }</td>`
              : ''
          }
          ${
            showRecipes
              ? `<td style="font-size: 12px; color: ${PRINT_COLORS.muted};">${this.escapeHtml(
                  item.mealPlans.slice(0, 3).join(', ')
                )}</td>`
              : ''
          }
        </tr>
      `;
    }

    html += `
          </tbody>
        </table>

        <div class="summary">
          <h3>${this.escapeHtml(this.t('summary'))}</h3>
          <p><strong>${this.escapeHtml(this.t('totalItems'))}</strong> ${items.length}</p>
          <p><strong>${this.escapeHtml(this.t('needToBuyLabel'))}</strong> ${items.filter(i => i.needed > 0).length}</p>
          <p><strong>${this.escapeHtml(this.t('alreadyInStock'))}</strong> ${items.filter(i => i.needed === 0).length}</p>
        </div>
      </body>
      </html>
    `;

    return html;
  }

  /**
   * Open print dialog with shopping list
   */
  printShoppingList(items: ShoppingListItem[], options: ExportOptions = {}): void {
    this.print(this.generatePrintHtml(items, options));
  }

  /** Print one label, on its own small page or at the top of a sheet (F8). */
  printLabel(label: ItemLabel): void {
    const { path, size } = qrPath(label.code);
    this.print(`
      <!DOCTYPE html>
      <html lang="${this.transloco.getActiveLang()}">
      <head>
        <meta charset="UTF-8">
        <title>${this.escapeHtml(label.name)}</title>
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
            <strong>${this.escapeHtml(label.name)}</strong>
            ${label.details.map(line => `<span>${this.escapeHtml(line)}</span>`).join('\n            ')}
            <code>${this.escapeHtml(label.code)}</code>
          </div>
        </div>
      </body>
      </html>
    `);
  }

  private print(html: string): void {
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
      alert(this.t('allowPopups'));
    }
  }

  /**
   * Export meal plan summary to PDF
   */
  exportMealPlanToPdf(
    mealPlans: Array<{ date: string; mealType: string; recipeName: string; servings: number }>,
    dateRange: { start: string; end: string }
  ): void {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    // Title
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.text(this.t('mealPlan'), pageWidth / 2, 20, { align: 'center' });

    // Date range
    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');
    doc.text(this.t('dateRange', dateRange), pageWidth / 2, 28, { align: 'center' });

    // Table
    const tableData = mealPlans.map(plan => [
      plan.date,
      plan.mealType,
      plan.recipeName,
      plan.servings.toString(),
    ]);

    autoTable(doc, {
      head: [[this.t('date'), this.t('meal'), this.t('recipe'), this.t('servings')]],
      body: tableData,
      startY: 35,
      theme: 'grid',
      headStyles: {
        fillColor: [67, 160, 71],
        textColor: 255,
        fontStyle: 'bold',
      },
    });

    doc.save(`meal-plan-${this.formatDateForFilename()}.pdf`);
  }

  /**
   * Helper: Format quantity with unit
   */
  private formatQuantity(quantity: number, unit: string): string {
    return this.plural.quantity(quantity, unit);
  }

  /**
   * Helper: Format date for filename
   */
  private formatDateForFilename(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Helper: Escape CSV field
   */
  private escapeCsv(value: string): string {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  /**
   * Helper: Escape HTML
   */
  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}
