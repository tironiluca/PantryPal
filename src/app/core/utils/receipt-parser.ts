import type { Unit } from '../models/inventory.model';

export interface ReceiptItem {
  name: string;
  quantity: number;
  unit: Unit;
  source: string;
}

export const RECEIPT_UNITS: readonly Unit[] = ['pcs', 'g', 'kg', 'ml', 'l'];
export const MAX_RECEIPT_ITEMS = 200;
export const MAX_RECEIPT_TEXT = 50_000;
export const MAX_RECEIPT_NAME = 200;

// A price at the end of a purchase line, optionally followed by currency or a tax code.
// Prices are used only to identify candidate lines; they are never imported as quantities.
const PRICE = /(?:^|\s)([€$£]?\s*-?\d+[.,]\d{2})(?:\s*(?:€|\$|£|EUR|USD|GBP))?(?:\s+[A-Z])?$/i;
const METADATA = /^(?:sub\s*total(?:e)?|totale?|totali|grand total|imponibile|iva|vat|tax|cash|contanti|carta|card|credit(?:o)?|debit(?:o)?|visa|mastercard|amex|bancomat|pos|pagamento|payment|resto|change|sconto|discount|coupon|risparmio|savings|saldo|balance|tender|res(o|i)|refund|arrotondamento|rounding|documento|receipt|scontrino|codice fiscale|partita iva|p[.\s]*iva|p[.\s]*i[.\s]*v[.\s]*a|data|date|ora|time)\b/i;
const AMOUNT = /^(?:([0-9]+(?:[.,][0-9]+)?)\s*(kg|g|ml|l|pcs|pz)\b\s+|([0-9]+)\s*[x×]\s*)(.+)$/i;
const MULTIPLIER = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|pcs|pz)?\s*[x×]\s*[€$£]?\s*\d+[.,]\d{2}$/i;

function unitOf(value?: string): Unit {
  const unit = value?.toLowerCase();
  return unit === 'pz' || !unit ? 'pcs' : (unit as Unit);
}

export function validReceiptItem(item: ReceiptItem): boolean {
  return (
    !!item.name.trim() &&
    item.name.trim().length <= MAX_RECEIPT_NAME &&
    Number.isFinite(item.quantity) &&
    item.quantity > 0 &&
    RECEIPT_UNITS.includes(item.unit)
  );
}

export function normalizedReceiptName(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Conservative English/Italian receipt heuristic, not a product classifier.
 * All candidates must be checked by the user. Package sizes embedded in a
 * product name are left alone; only explicit purchase quantities are read.
 */
export function parseReceiptText(text: string): ReceiptItem[] {
  const items: ReceiptItem[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const source = raw.trim().replace(/\s+/g, ' ');
    if (!source || METADATA.test(source)) continue;
    const price = PRICE.exec(source);
    if (!price || price[1].includes('-')) continue;

    let name = source.slice(0, price.index).trim();
    let quantity = 1;
    let unit: Unit = 'pcs';

    const multiplier = MULTIPLIER.exec(name);
    const prefix = AMOUNT.exec(name);
    if (multiplier) {
      name = multiplier[1].trim();
      quantity = Number(multiplier[2].replace(',', '.'));
      unit = unitOf(multiplier[3]);
    } else if (prefix) {
      name = prefix[4].trim();
      quantity = Number((prefix[1] || prefix[3]).replace(',', '.'));
      unit = unitOf(prefix[2]);
    }

    // Ignore price-only, date/time and quantity-only lines, as well as common
    // fiscal/payment metadata even after removing a quantity prefix.
    if (!/\p{L}/u.test(name) || METADATA.test(name) || !/\p{L}{2,}/u.test(name)) continue;
    const item = { name, quantity, unit, source };
    if (validReceiptItem(item)) items.push(item);
  }
  return items;
}
