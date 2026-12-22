import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import { isItemCode, isLabelCode, newLabelCode, qrPath } from './item-code';

/** Draw the path as pixels and read it with the reader the scanner uses. */
function read({ path, size }: { path: string; size: number }): string {
  const scale = 4;
  const width = size * scale;
  const pixels = new Uint8ClampedArray(width * width).fill(255);
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let dy = 0; dy < scale; dy++) {
      const start = (+y * scale + dy) * width + +x * scale;
      pixels.fill(0, start, start + scale);
    }
  }
  return new QRCodeReader()
    .decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, width, width))))
    .getText();
}

describe('item codes', () => {
  it('makes codes that no product can have and nobody misreads', () => {
    const codes = Array.from({ length: 200 }, newLabelCode);
    expect(codes.every(code => /^PP-[2-9A-HJKMNP-Z]{8}$/.test(code))).toBe(true);
    expect(new Set(codes).size).toBe(200);
    expect(isLabelCode(codes[0])).toBe(true);
    expect(isLabelCode('8001234567890')).toBe(false);
    expect(isLabelCode(null)).toBe(false);
  });

  it.each(['PP-7K3M9Q2X', '8001234567890'])(
    'draws a QR code that the scanner reads as %s',
    code => {
      expect(read(qrPath(code))).toBe(code);
    }
  );

  it('ignores the web addresses on packages, but only in QR codes', () => {
    expect(isItemCode('PP-7K3M9Q2X', true)).toBe(true);
    expect(isItemCode('8001234567890', true)).toBe(true);
    expect(isItemCode('https://example.com/pasta', true)).toBe(false);
    expect(isItemCode('WIFI:S:home;;', true)).toBe(false);
    expect(isItemCode('LOT 12/26', false)).toBe(true);
  });
});
