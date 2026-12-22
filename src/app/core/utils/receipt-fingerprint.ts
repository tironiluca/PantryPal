/** Only irreversible fingerprints are stored, never receipt files or raw text. */
export interface ReceiptFingerprint {
  file?: string;
  text?: string;
}

export const MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_RECEIPT_PDF_PAGES = 12;
const HASH = /^[a-f0-9]{64}$/;

export const RECEIPT_ID_PREFIX = 'inv-rcpt-';

export function receiptFileKind(
  file: Pick<File, 'type' | 'name'>
): 'pdf' | 'image' | 'text' | null {
  const unknownType = !file.type || file.type === 'application/octet-stream';
  if (file.type === 'application/pdf' || (unknownType && /\.pdf$/i.test(file.name))) return 'pdf';
  if (file.type === 'text/plain' || (unknownType && /\.txt$/i.test(file.name))) return 'text';
  if (
    /^image\/(?:jpeg|png|webp)$/.test(file.type) ||
    (unknownType && /\.(?:jpe?g|png|webp)$/i.test(file.name))
  )
    return 'image';
  return null;
}

async function sha256(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function fileFingerprint(file: File): Promise<string> {
  return sha256(await file.arrayBuffer());
}

/** The whole receipt (including date/reference), insensitive to layout and case. */
export async function textFingerprint(text: string): Promise<string | undefined> {
  const normalized = text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
  return normalized ? sha256(new TextEncoder().encode(normalized)) : undefined;
}

export function validFingerprint(fingerprint: ReceiptFingerprint): boolean {
  return (
    (!fingerprint.file || HASH.test(fingerprint.file)) &&
    (!fingerprint.text || HASH.test(fingerprint.text))
  );
}

/** The fingerprints ride on inventory IDs, so regular inventory sync includes duplicate
 * markers and soft-deleted items still count as imported. No schema migration is required.
 * The owner suffix prevents PK conflicts for different accounts on a shared device.
 */
export function receiptInventoryId(
  fingerprint: ReceiptFingerprint,
  owner: string | null,
  line: number
): string {
  if (!fingerprint.file && !fingerprint.text) return `inv-${crypto.randomUUID()}`;
  return `${RECEIPT_ID_PREFIX}${fingerprint.file ?? 'none'}-${fingerprint.text ?? 'none'}-${encodeURIComponent(owner ?? 'guest')}-${line}`;
}

/** Patterns only use validated, fixed-length hexadecimal hashes. */
export function receiptIdPatterns(fingerprint: ReceiptFingerprint): string[] {
  if (!validFingerprint(fingerprint)) throw new Error('Invalid receipt fingerprint');
  const patterns: string[] = [];
  if (fingerprint.file) patterns.push(`${RECEIPT_ID_PREFIX}${fingerprint.file}-%`);
  if (fingerprint.text) patterns.push(`${RECEIPT_ID_PREFIX}%-${fingerprint.text}-%`);
  return patterns;
}
