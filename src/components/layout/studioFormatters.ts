import type { LibraryItemRecord } from '../../types/studio';

const INVALID_FILENAME_CHARS_RE = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Format a byte count into human-readable B / KB / MB / GB text. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Format a signed numeric readout (e.g. `+3.86 st`, `+3 dB`, `-2 dB`) without `-0`. */
export function formatSignedNumber(value: number, decimals: number, unit = ''): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(decimals));
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  const prefix = normalized > 0 ? '+' : '';
  const body = decimals > 0 ? normalized.toFixed(decimals) : String(normalized);
  return unit ? `${prefix}${body} ${unit}` : `${prefix}${body}`;
}

/** Format a playback speed multiplier cleanly (`1.25×`). */
export function formatSpeed(speed: number): string {
  const safe = Number.isFinite(speed) ? speed : 1;
  return `${safe.toFixed(2)}×`;
}

/** Format a epoch-ms timestamp as a concise calendar date. */
export function formatShortDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return '—';
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(timestamp));
}

/** Resolve download filename and MIME type for an exported library record. */
export function getLibraryDownloadMeta(
  item: Pick<LibraryItemRecord, 'title' | 'format'>,
): { fileName: string; mimeType: string } {
  const mimeMap: Record<LibraryItemRecord['format'], string> = {
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    flac: 'audio/flac',
    mp4: 'video/mp4',
    webm: 'video/webm',
  };

  const sanitizedTitle = item.title
    .trim()
    .replace(INVALID_FILENAME_CHARS_RE, '_');
  const extPattern = new RegExp(`\\.${item.format}$`, 'i');
  const baseTitle = sanitizedTitle || `nightcore-export`;
  const fileName = extPattern.test(baseTitle)
    ? baseTitle
    : `${baseTitle}.${item.format}`;

  return {
    fileName,
    mimeType: mimeMap[item.format],
  };
}
