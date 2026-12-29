import { MAX_AUDIO_SECONDS, MAX_MEDIA_BYTES, MAX_PHOTO_DIMENSION } from '../../shared/types.ts';

/** Longest data-URL string the server accepts (base64 inflates raw bytes by ~33%). */
const MAX_DATA_URL_CHARS = Math.ceil((MAX_MEDIA_BYTES * 4) / 3);

/**
 * Downscale and re-encode an image to a JPEG data URL that fits Firestore's 1 MiB
 * document cap (the server stores media base64-encoded in its own document).
 * Tries progressively smaller dimensions and lower quality until it fits, so a
 * 10-megapixel phone photo still uploads fine.
 */
export async function compressImageToDataUrl(
  file: Blob,
  opts?: { maxDim?: number; quality?: number }
): Promise<string> {
  const maxDim = opts?.maxDim ?? MAX_PHOTO_DIMENSION;
  const startQuality = opts?.quality ?? 0.72;

  const bitmap = await loadImageBitmap(file);
  if (!bitmap) {
    // Environment without createImageBitmap: send the original (server validates size).
    return blobToDataUrl(file);
  }

  try {
    let scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    for (const quality of [startQuality, 0.55, 0.4, 0.28]) {
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(bitmap, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_DATA_URL_CHARS) return dataUrl;
      scale *= 0.75;
    }
    // Last resort: smallest acceptable pass.
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blobToDataUrl(file);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.2);
  } finally {
    bitmap.close?.();
  }
}

async function loadImageBitmap(file: Blob): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    return await createImageBitmap(file);
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(blob);
  });
}

/** Human-readable upload size limits for UI hints. */
export const MEDIA_LIMIT_HINT = {
  photo: `Photos are auto-compressed to ${MAX_PHOTO_DIMENSION}px to stay under ${Math.round(MAX_MEDIA_BYTES / 1024)} KB.`,
  audio: `Recordings up to ${MAX_AUDIO_SECONDS}s are compressed automatically (max ${Math.round(MAX_MEDIA_BYTES / 1024)} KB).`,
} as const;
