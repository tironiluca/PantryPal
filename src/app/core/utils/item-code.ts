import { QRCodeDecoderErrorCorrectionLevel, QRCodeEncoder } from '@zxing/library';

/**
 * Codes for things without a barcode: homemade food, bulk goods, leftovers (F8).
 *
 * Barcodes on products are digits only, so a code that starts with letters can never belong to one.
 * Labels show it as a QR code, which the scanner reads and phones find easily on a small label.
 */
const LABEL_PREFIX = 'PP-';
/** Without 0/O and 1/I/L, for when someone has to type it. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LENGTH = 8;

export function newLabelCode(): string {
  let code = '';
  while (code.length < LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH))) {
      // Skip what does not divide evenly, so every character is as likely.
      if (byte < 256 - (256 % ALPHABET.length) && code.length < LENGTH)
        code += ALPHABET[byte % ALPHABET.length];
    }
  }
  return LABEL_PREFIX + code;
}

export function isLabelCode(code: string | null | undefined): boolean {
  return !!code?.startsWith(LABEL_PREFIX);
}

/** Whether a product can have this barcode: digits only, as EAN, UPC and GTIN are. */
export function isProductBarcode(code: string | null | undefined): boolean {
  return /^\d+$/.test(code?.trim() ?? '');
}

/**
 * Whether a scanned code can name an item. Packaging often carries a second, QR code with a web
 * address, which is not what the user means to scan.
 */
export function isItemCode(text: string, isQr: boolean): boolean {
  return !isQr || !/[:/\s]/.test(text);
}

/** A QR code as an SVG path on a `size` by `size` grid, with the empty margin that scanners need. */
export function qrPath(text: string): { path: string; size: number } {
  const margin = 4;
  const matrix = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.Q).getMatrix();
  let path = '';
  for (let y = 0; y < matrix.getHeight(); y++) {
    for (let x = 0; x < matrix.getWidth(); x++) {
      if (matrix.get(x, y) === 1) path += `M${x + margin} ${y + margin}h1v1h-1z`;
    }
  }
  return { path, size: matrix.getWidth() + margin * 2 };
}
