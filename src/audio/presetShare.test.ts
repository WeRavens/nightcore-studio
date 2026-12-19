import { describe, expect, it } from 'vitest';
import {
  buildPresetShareUrl,
  decodeShareablePreset,
  encodeShareablePreset,
} from './presetShare';
import { BUILTIN_PRESETS } from './presets';
import type { EditorParams } from '../types/studio';

describe('presetShare codec & URL builder', () => {
  it('round-trips a Linked preset accurately including UTF-8 name', () => {
    const classic = BUILTIN_PRESETS[0];
    const token = encodeShareablePreset('Classic ✨ Nightcore', classic.params);

    expect(token.startsWith('v1.')).toBe(true);
    expect(token).not.toMatch(/[+/=]/);

    const decoded = decodeShareablePreset(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Classic ✨ Nightcore');
    expect(decoded?.params).toEqual(classic.params);
  });

  it('round-trips an Unlinked preset preserving independent speed and pitch', () => {
    const params: Omit<EditorParams, 'activePresetId'> = {
      linked: false,
      speed: 1.22,
      pitchSemitones: 5.4,
      volume: 115,
      bassDb: -3,
      trebleDb: 5,
      reverbMix: 28,
      reverbDecay: 2.7,
      eqEnabled: false,
      eqBands: [-4, 2, 6, 3, -1],
    };

    const token = encodeShareablePreset('Vocal Experiment', params);
    const decoded = decodeShareablePreset(token);

    expect(decoded).toEqual({
      name: 'Vocal Experiment',
      params,
    });
  });

  it('clamps out-of-range numeric fields on encode and decode', () => {
    const wildParams: Omit<EditorParams, 'activePresetId'> = {
      linked: false,
      speed: 9.5,
      pitchSemitones: -48,
      volume: 999,
      bassDb: 42,
      trebleDb: -42,
      reverbMix: 250,
      reverbDecay: 0.1,
      eqEnabled: true,
      eqBands: [100, -100, 13, -13, 2],
    };

    const token = encodeShareablePreset('Overdriven', wildParams);
    const decoded = decodeShareablePreset(token);

    expect(decoded?.params).toEqual({
      linked: false,
      speed: 2.0,
      pitchSemitones: -12,
      volume: 150,
      bassDb: 12,
      trebleDb: -12,
      reverbMix: 100,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [12, -12, 12, -12, 2],
    });

    // Also verify raw unencoded v1 payload with out-of-range & linked inconsistency gets clamped cleanly
    const rawPayload = {
      v: 1,
      n: 'Tampered Linked',
      l: true,
      s: 0.1,
      p: 11,
      vol: -50,
      b: -30,
      t: 30,
      rm: -10,
      rd: 9.9,
      ee: 0,
      eq: [-99, 99, 0, 5, -5],
    };
    const b64url = Buffer.from(JSON.stringify(rawPayload), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const decodedTampered = decodeShareablePreset(`v1.${b64url}`);

    expect(decodedTampered).toEqual({
      name: 'Tampered Linked',
      params: {
        linked: true,
        speed: 0.5,
        pitchSemitones: -12,
        volume: 0,
        bassDb: -12,
        trebleDb: 12,
        reverbMix: 0,
        reverbDecay: 3.8,
        eqEnabled: false,
        eqBands: [-12, 12, 0, 5, -5],
      },
    });
  });

  it('sanitizes XSS/control chars, trims, truncates to 60 chars, and falls back to Shared Preset', () => {
    const baseParams = BUILTIN_PRESETS[0].params;

    const xssToken = encodeShareablePreset('  <script>alert(1)</script>\u0007\u001b  ', baseParams);
    const xssDecoded = decodeShareablePreset(xssToken);
    expect(xssDecoded?.name).toBe('scriptalert(1)/script');
    expect(xssDecoded?.name).not.toContain('<');
    expect(xssDecoded?.name).not.toContain('>');

    const longName = 'A'.repeat(80);
    const longDecoded = decodeShareablePreset(encodeShareablePreset(longName, baseParams));
    expect(longDecoded?.name).toHaveLength(60);

    const emptyDecoded = decodeShareablePreset(encodeShareablePreset('<> \n\t ', baseParams));
    expect(emptyDecoded?.name).toBe('Shared Preset');

    const emojiName = `🎵${'A'.repeat(58)}✨EXTRA`;
    const emojiDecoded = decodeShareablePreset(encodeShareablePreset(emojiName, baseParams));
    expect(Array.from(emojiDecoded!.name)).toHaveLength(60);
    expect(emojiDecoded?.name.endsWith('✨')).toBe(true);
  });

  it('rejects oversized tokens above 4096 chars early', () => {
    expect(decodeShareablePreset(`v1.${'A'.repeat(4094)}`)).toBeNull();
  });

  it('returns null for invalid, unknown version, or malformed tokens', () => {
    expect(decodeShareablePreset('')).toBeNull();
    expect(decodeShareablePreset('v2.abc')).toBeNull();
    expect(decodeShareablePreset('v1.')).toBeNull();
    expect(decodeShareablePreset('v1.not!valid*base64')).toBeNull();
    expect(decodeShareablePreset('not-prefixed')).toBeNull();

    const wrongVersion = Buffer.from(JSON.stringify({ v: 2, eq: [0, 0, 0, 0, 0] }), 'utf8')
      .toString('base64url');
    expect(decodeShareablePreset(`v1.${wrongVersion}`)).toBeNull();

    const badEqLength = Buffer.from(JSON.stringify({ v: 1, eq: [0, 0, 0] }), 'utf8')
      .toString('base64url');
    expect(decodeShareablePreset(`v1.${badEqLength}`)).toBeNull();

    const badJson = Buffer.from('{not valid json', 'utf8').toString('base64url');
    expect(decodeShareablePreset(`v1.${badJson}`)).toBeNull();
  });

  it('builds a full preset share URL using provided baseUrl and decodes back cleanly', () => {
    const vocal = BUILTIN_PRESETS[3];
    const urlStr = buildPresetShareUrl(vocal.name, vocal.params, 'https://nightcore.weravens.com/');
    const url = new URL(urlStr);

    expect(url.origin).toBe('https://nightcore.weravens.com');
    const token = url.searchParams.get('preset');
    expect(token).toBeTruthy();

    const decoded = decodeShareablePreset(token!);
    expect(decoded).toEqual({
      name: vocal.name,
      params: vocal.params,
    });
  });

  it('falls back to production base URL when window.location.origin is "null"', () => {
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { origin: 'null', pathname: '/local.html' } },
    });
    try {
      const classic = BUILTIN_PRESETS[0];
      const url = new URL(buildPresetShareUrl(classic.name, classic.params));
      expect(url.origin).toBe('https://nightcore.weravens.com');
      expect(url.searchParams.get('preset')).toBeTruthy();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          value: originalWindow,
        });
      }
    }
  });
});
