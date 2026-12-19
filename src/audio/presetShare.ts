import { isCapacitorNative, isTauriRuntime } from '../platform/nativeBridge';
import type { EditorParams } from '../types/studio';
import { clampPitch, clampSpeed, speedToPitch } from './math';

const TOKEN_PREFIX = 'v1.';
const MAX_SHARE_TOKEN_LENGTH = 4096;
const MAX_PRESET_NAME_LENGTH = 60;
const FALLBACK_PRESET_NAME = 'Shared Preset';
const DEFAULT_SHARE_BASE_URL = 'https://nightcore.weravens.com/';

interface SharePayloadV1 {
  v: 1;
  n: string;
  l: boolean;
  s: number;
  p: number;
  vol: number;
  b: number;
  t: number;
  rm: number;
  rd: number;
  ee: boolean;
  eq: [number, number, number, number, number];
  sw?: number;
  fs?: number;
}

export interface DecodedShareablePreset {
  name: string;
  params: Omit<EditorParams, 'activePresetId'>;
}

function clampRange(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.min(max, Math.max(min, value));
  return clamped === 0 ? 0 : clamped;
}

function roundLinkedPitch(speed: number): number {
  const rounded = Math.round(speedToPitch(speed) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function sanitizePresetName(rawName: unknown): string {
  if (typeof rawName !== 'string') {
    return FALLBACK_PRESET_NAME;
  }
  let cleaned = '';
  for (const ch of rawName) {
    const code = ch.charCodeAt(0);
    if (
      ch === '<' ||
      ch === '>' ||
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      continue;
    }
    cleaned += ch;
  }
  const trimmed = Array.from(cleaned.trim()).slice(0, MAX_PRESET_NAME_LENGTH).join('').trim();
  return trimmed.length > 0 ? trimmed : FALLBACK_PRESET_NAME;
}

function sanitizeParams(raw: {
  linked: unknown;
  speed: unknown;
  pitchSemitones: unknown;
  volume: unknown;
  bassDb: unknown;
  trebleDb: unknown;
  reverbMix: unknown;
  reverbDecay: unknown;
  eqEnabled: unknown;
  eqBands: unknown[];
  stereoWidth?: unknown;
  formantShift?: unknown;
}): Omit<EditorParams, 'activePresetId'> {
  const linked = Boolean(raw.linked);
  const speed = clampSpeed(typeof raw.speed === 'number' ? raw.speed : 1.0);
  const pitchSemitones = linked
    ? roundLinkedPitch(speed)
    : clampPitch(typeof raw.pitchSemitones === 'number' ? raw.pitchSemitones : 0);

  const sanitized: Omit<EditorParams, 'activePresetId'> = {
    linked,
    speed,
    pitchSemitones,
    volume: clampRange(raw.volume, 0, 150, 100),
    bassDb: clampRange(raw.bassDb, -12, 12, 0),
    trebleDb: clampRange(raw.trebleDb, -12, 12, 0),
    reverbMix: clampRange(raw.reverbMix, 0, 100, 0),
    reverbDecay: clampRange(raw.reverbDecay, 1.5, 3.8, 1.5),
    eqEnabled: Boolean(raw.eqEnabled),
    eqBands: [
      clampRange(raw.eqBands[0], -12, 12, 0),
      clampRange(raw.eqBands[1], -12, 12, 0),
      clampRange(raw.eqBands[2], -12, 12, 0),
      clampRange(raw.eqBands[3], -12, 12, 0),
      clampRange(raw.eqBands[4], -12, 12, 0),
    ],
  };

  if (typeof raw.stereoWidth === 'number' && Number.isFinite(raw.stereoWidth)) {
    const sw = clampRange(raw.stereoWidth, 0, 200, 100);
    if (sw !== 100) {
      sanitized.stereoWidth = sw;
    }
  }
  if (typeof raw.formantShift === 'number' && Number.isFinite(raw.formantShift)) {
    const fs = clampRange(raw.formantShift, -100, 100, 0);
    if (fs !== 0) {
      sanitized.formantShift = fs;
    }
  }

  return sanitized;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(base64url: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(base64url)) {
    return null;
  }
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const paddingLength = (4 - (base64.length % 4)) % 4;
  if (paddingLength === 3) {
    return null;
  }
  const padded = base64 + '='.repeat(paddingLength);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Encode a preset name and DSP parameters into a compact `v1.<base64url>` share token. */
export function encodeShareablePreset(
  name: string,
  params: Omit<EditorParams, 'activePresetId'>,
): string {
  const safeName = sanitizePresetName(name);
  const safeParams = sanitizeParams({
    linked: params.linked,
    speed: params.speed,
    pitchSemitones: params.pitchSemitones,
    volume: params.volume,
    bassDb: params.bassDb,
    trebleDb: params.trebleDb,
    reverbMix: params.reverbMix,
    reverbDecay: params.reverbDecay,
    eqEnabled: params.eqEnabled,
    eqBands: params.eqBands,
    stereoWidth: params.stereoWidth,
    formantShift: params.formantShift,
  });

  const payload: SharePayloadV1 = {
    v: 1,
    n: safeName,
    l: safeParams.linked,
    s: safeParams.speed,
    p: safeParams.pitchSemitones,
    vol: safeParams.volume,
    b: safeParams.bassDb,
    t: safeParams.trebleDb,
    rm: safeParams.reverbMix,
    rd: safeParams.reverbDecay,
    ee: safeParams.eqEnabled,
    eq: safeParams.eqBands,
  };
  if (safeParams.stereoWidth !== undefined) {
    payload.sw = safeParams.stereoWidth;
  }
  if (safeParams.formantShift !== undefined) {
    payload.fs = safeParams.formantShift;
  }

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  return `${TOKEN_PREFIX}${bytesToBase64Url(jsonBytes)}`;
}

/** Decode and validate a `v1.<base64url>` share token, returning `null` if malformed. */
export function decodeShareablePreset(
  token: string,
): DecodedShareablePreset | null {
  if (
    typeof token !== 'string' ||
    token.length > MAX_SHARE_TOKEN_LENGTH ||
    !token.startsWith(TOKEN_PREFIX)
  ) {
    return null;
  }

  const encoded = token.slice(TOKEN_PREFIX.length);
  if (!encoded) {
    return null;
  }

  const bytes = base64UrlToBytes(encoded);
  if (!bytes) {
    return null;
  }

  let parsed: unknown;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (record.v !== 1) {
    return null;
  }
  if (!Array.isArray(record.eq) || record.eq.length !== 5) {
    return null;
  }

  return {
    name: sanitizePresetName(record.n),
    params: sanitizeParams({
      linked: record.l,
      speed: record.s,
      pitchSemitones: record.p,
      volume: record.vol,
      bassDb: record.b,
      trebleDb: record.t,
      reverbMix: record.rm,
      reverbDecay: record.rd,
      eqEnabled: record.ee,
      eqBands: record.eq,
      stereoWidth: record.sw,
      formantShift: record.fs,
    }),
  };
}

/** Build a full shareable URL with `?preset=<token>` targeting the current origin or production domain. */
export function buildPresetShareUrl(
  name: string,
  params: Omit<EditorParams, 'activePresetId'>,
  baseUrl?: string,
): string {
  const token = encodeShareablePreset(name, params);
  const resolvedBase =
    baseUrl ??
    (typeof window !== 'undefined' &&
    window.location.origin !== 'null' &&
    !isTauriRuntime() &&
    !isCapacitorNative()
      ? `${window.location.origin}${window.location.pathname}`
      : DEFAULT_SHARE_BASE_URL);
  const url = new URL(resolvedBase);
  url.searchParams.set('preset', token);
  return url.toString();
}

/** Copy text to the system clipboard with a `<textarea>` + `execCommand` fallback. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return (
      typeof document.execCommand === 'function' &&
      document.execCommand('copy')
    );
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}
