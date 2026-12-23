import { webcrypto } from 'node:crypto';
import { File as NodeFile } from 'node:buffer';
import {
  fileFingerprint,
  receiptFileKind,
  receiptIdPatterns,
  receiptInventoryId,
  textFingerprint,
} from './receipt-fingerprint';

describe('receipt fingerprints', () => {
  beforeEach(() => vi.stubGlobal('crypto', webcrypto));
  afterEach(() => vi.unstubAllGlobals());

  it('matches identical file bytes despite a changed filename', async () => {
    const first = new NodeFile(['receipt'], 'one.pdf') as unknown as File;
    const renamed = new NodeFile(['receipt'], 'two.pdf') as unknown as File;
    const different = new NodeFile(['other receipt'], 'one.pdf') as unknown as File;
    expect(await fileFingerprint(first)).toBe(await fileFingerprint(renamed));
    expect(await fileFingerprint(first)).not.toBe(await fileFingerprint(different));
  });

  it('matches equivalent receipt layout while keeping dates and totals significant', async () => {
    expect(await textFingerprint('DOCUMENTO 12/12/2026\nLATTE   1,20')).toBe(
      await textFingerprint('documento 12/12/2026 latte1,20')
    );
    expect(await textFingerprint('DOCUMENTO 13/12/2026\nLATTE 1,20')).not.toBe(
      await textFingerprint('DOCUMENTO 12/12/2026\nLATTE 1,20')
    );
    expect(await textFingerprint('   ')).toBeUndefined();
  });

  it('scopes deterministic receipt IDs by account and validates fingerprint patterns', () => {
    const fingerprint = { file: 'a'.repeat(64), text: 'b'.repeat(64) };
    const id = receiptInventoryId(fingerprint, 'owner', 0);
    expect(id).toBe(receiptInventoryId(fingerprint, 'owner', 0));
    expect(id).not.toBe(receiptInventoryId(fingerprint, 'other', 0));
    expect(id).not.toBe(receiptInventoryId(fingerprint, 'owner', 1));
    expect(receiptIdPatterns(fingerprint)).toEqual([
      `inv-rcpt-${fingerprint.file}-%`,
      `inv-rcpt-%-${fingerprint.text}-%`,
    ]);
    expect(() => receiptIdPatterns({ file: '%' })).toThrow();
  });

  it('accepts supported files and rejects misleading non-generic MIME types', () => {
    expect(receiptFileKind({ type: 'application/pdf', name: 'receipt.pdf' })).toBe('pdf');
    expect(receiptFileKind({ type: 'application/octet-stream', name: 'receipt.PDF' })).toBe('pdf');
    expect(receiptFileKind({ type: '', name: 'receipt.txt' })).toBe('text');
    expect(receiptFileKind({ type: 'image/png', name: 'receipt.png' })).toBe('image');
    expect(receiptFileKind({ type: 'application/zip', name: 'receipt.pdf' })).toBeNull();
  });
});
