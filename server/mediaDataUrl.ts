import { DomainError } from './domain.ts';

/**
 * Parses a base64 data URL and enforces the allowed mime types and byte cap.
 *
 * Accepts optional parameters before ";base64" — browsers record audio as
 * "data:audio/webm;codecs=opus;base64,..." and the codec suffix must not
 * invalidate the payload (a stricter regex previously caused a spurious 400
 * on every Chrome voice recording).
 */
export function parseDataUrl(
  dataUrl: string,
  allowedMimes: string[],
  maxBytes: number
): { buffer: Buffer; mime: string } {
  const match = /^data:([^;,]+(?:;[^;,]+)*);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) {
    throw new DomainError('Invalid media payload format.', 400);
  }
  const mime = match[1].split(';')[0].trim().toLowerCase();
  if (!allowedMimes.includes(mime)) {
    throw new DomainError(`Unsupported file type (${mime}).`, 400);
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > maxBytes) {
    const limitKb = Math.round(maxBytes / 1024);
    throw new DomainError(
      `File is too large (${Math.round(buffer.length / 1024)} KB). Uploads must stay under ${limitKb} KB — images are auto-compressed on upload, so try a shorter recording or a different photo.`,
      400
    );
  }
  return { buffer, mime };
}
