import { describe, expect, it } from 'vitest';
import { getActiveLyric, parseLyrics } from './lyricsParser';
import type { LyricCue } from '../types/studio';

describe('parseLyrics', () => {
  it('returns an empty array for empty, whitespace-only, or malformed text', () => {
    expect(parseLyrics('')).toEqual([]);
    expect(parseLyrics('   \r\n\t\n  ')).toEqual([]);
    expect(parseLyrics('Just plain text without timestamps\nAnother line')).toEqual([]);
    expect(parseLyrics('[00:99.00]Invalid seconds')).toEqual([]);
  });

  it('parses LRC timestamps in [mm:ss.xx], [mm:ss.xxx], [mm:ss:xx], and [mm:ss] formats', () => {
    const raw = [
      '[00:12.50]Centiseconds dot',
      '[00:15.125]Milliseconds dot',
      '[00:18:25]Centiseconds colon',
      '[00:20]Whole seconds',
      '[00:05.00]Out of order early cue',
    ].join('\r\n');

    expect(parseLyrics(raw)).toEqual([
      { startSec: 5, text: 'Out of order early cue' },
      { startSec: 12.5, text: 'Centiseconds dot' },
      { startSec: 15.125, text: 'Milliseconds dot' },
      { startSec: 18.25, text: 'Centiseconds colon' },
      { startSec: 20, text: 'Whole seconds' },
    ]);
  });

  it('expands multi-timestamp LRC lines into separate chronologically sorted cues', () => {
    const raw = [
      '[00:10.00][00:40.00]Chorus line',
      '[00:20.50]Verse line',
    ].join('\n');

    expect(parseLyrics(raw)).toEqual([
      { startSec: 10, text: 'Chorus line' },
      { startSec: 20.5, text: 'Verse line' },
      { startSec: 40, text: 'Chorus line' },
    ]);
  });

  it('skips LRC metadata tags and empty lyric lines', () => {
    const raw = [
      '[ti:Nightcore Anthem]',
      '[ar:WeRavens]',
      '[al:Phase 3]',
      '[by:Studio]',
      '[length:03:15]',
      '[00:00.00]',
      '[00:02.00]   ',
      '[00:04.50]Real lyric',
    ].join('\n');

    expect(parseLyrics(raw)).toEqual([{ startSec: 4.5, text: 'Real lyric' }]);
  });

  it('applies LRC [offset:+500] and [offset:-500] per LRC spec and clamps startSec at 0', () => {
    const positive = [
      '[offset:+500]',
      '[00:00.20]Clamped opening',
      '[00:10.00]Shifted earlier',
    ].join('\n');

    expect(parseLyrics(positive)).toEqual([
      { startSec: 0, text: 'Clamped opening' },
      { startSec: 9.5, text: 'Shifted earlier' },
    ]);

    const negative = [
      '[offset:-500]',
      '[00:00.20]Delayed opening',
      '[00:10.00]Shifted later',
    ].join('\n');

    expect(parseLyrics(negative)).toEqual([
      { startSec: 0.7, text: 'Delayed opening' },
      { startSec: 10.5, text: 'Shifted later' },
    ]);
  });

  it('parses SRT timing blocks with comma or dot decimals, multiline text, and markup stripping', () => {
    const raw = [
      '2',
      '00:00:05.000 --> 00:00:07.500',
      '<b>Second</b> cue line',
      '',
      '1',
      '00:00:01,500 --> 00:00:04,250',
      '<i>First line</i>',
      '<font color="#38bdf8">Second line</font>',
      '',
      '3',
      '00:00:08,000 --> 00:00:09,000',
      '<i>   </i>',
      '',
      '00:00:10,000 --> 00:00:09,500',
      'Reversed end clamped',
    ].join('\r\n');

    expect(parseLyrics(raw)).toEqual([
      { startSec: 1.5, endSec: 4.25, text: 'First line\nSecond line' },
      { startSec: 5, endSec: 7.5, text: 'Second cue line' },
      { startSec: 10, endSec: 10, text: 'Reversed end clamped' },
    ]);
  });

  it('does not confuse LRC lines containing arrows with SRT format', () => {
    const raw = '[00:03.00]Left --> Right';
    expect(parseLyrics(raw)).toEqual([{ startSec: 3, text: 'Left --> Right' }]);
  });
});

describe('getActiveLyric', () => {
  const lrcCues: LyricCue[] = [
    { startSec: 10, text: 'First' },
    { startSec: 14, text: 'Second' },
    { startSec: 20, text: 'Last' },
  ];

  const srtCues: LyricCue[] = [
    { startSec: 2, endSec: 5, text: 'Intro' },
    { startSec: 8, endSec: 12, text: 'Hook' },
  ];

  it('handles empty cues and before-first-cue preview', () => {
    expect(getActiveLyric([], 5)).toEqual({
      current: null,
      next: null,
      progress: 0,
    });

    expect(getActiveLyric(lrcCues, 2)).toEqual({
      current: null,
      next: lrcCues[0],
      progress: 0,
    });
  });

  it('auto-scales lookup time for Nightcore 1.25x speed by default', () => {
    const result = getActiveLyric(lrcCues, 8.0, { speed: 1.25 });
    expect(result).toEqual({
      current: lrcCues[0],
      next: lrcCues[1],
      progress: 0,
    });

    // At playbackTimeSec = 9.6s and 1.25x -> lookupTime = 12.0s (halfway from 10 to 14)
    const mid = getActiveLyric(lrcCues, 9.6, { speed: 1.25 });
    expect(mid.current).toEqual(lrcCues[0]);
    expect(mid.next).toEqual(lrcCues[1]);
    expect(mid.progress).toBeCloseTo(0.5, 5);
  });

  it('auto-scales lookup time for Slowed 0.82x speed', () => {
    // At playbackTimeSec = 15.0s and 0.82x -> lookupTime = 12.3s (inside [10, 14))
    const result = getActiveLyric(lrcCues, 15.0, { speed: 0.82 });
    expect(result.current).toEqual(lrcCues[0]);
    expect(result.next).toEqual(lrcCues[1]);
    expect(result.progress).toBeCloseTo(2.3 / 4, 5);
  });

  it('disables speed scaling when syncToSpeed is false', () => {
    // Without scaling, playbackTimeSec = 8.0s stays before 10.0s cue
    const before = getActiveLyric(lrcCues, 8.0, { speed: 1.25, syncToSpeed: false });
    expect(before).toEqual({
      current: null,
      next: lrcCues[0],
      progress: 0,
    });

    const active = getActiveLyric(lrcCues, 14.0, { speed: 1.25, syncToSpeed: false });
    expect(active).toEqual({
      current: lrcCues[1],
      next: lrcCues[2],
      progress: 0,
    });
  });

  it('applies manual positive and negative offsetSec', () => {
    const positive = getActiveLyric(lrcCues, 9.5, { offsetSec: 0.5 });
    expect(positive.current).toEqual(lrcCues[0]);
    expect(positive.progress).toBeCloseTo(0, 5);

    const negative = getActiveLyric(lrcCues, 10.4, { offsetSec: -0.5 });
    expect(negative).toEqual({
      current: null,
      next: lrcCues[0],
      progress: 0,
    });
  });

  it('uses a 6.0s default duration for the final LRC cue and clears after it expires', () => {
    const active = getActiveLyric(lrcCues, 23.0);
    expect(active.current).toEqual(lrcCues[2]);
    expect(active.next).toBeNull();
    expect(active.progress).toBeCloseTo(0.5, 5);

    const ended = getActiveLyric(lrcCues, 26.0);
    expect(ended).toEqual({
      current: null,
      next: null,
      progress: 0,
    });
  });

  it('respects explicit SRT endSec including gaps between cues', () => {
    const during = getActiveLyric(srtCues, 3.5);
    expect(during.current).toEqual(srtCues[0]);
    expect(during.next).toEqual(srtCues[1]);
    expect(during.progress).toBeCloseTo(0.5, 5);

    const gap = getActiveLyric(srtCues, 6.0);
    expect(gap).toEqual({
      current: null,
      next: srtCues[1],
      progress: 0,
    });

    const ended = getActiveLyric(srtCues, 12.0);
    expect(ended).toEqual({
      current: null,
      next: null,
      progress: 0,
    });
  });

  it('picks the latest active cue when cues overlap and falls back on invalid speed/offset', () => {
    const overlapping: LyricCue[] = [
      { startSec: 1, endSec: 6, text: 'Outer' },
      { startSec: 3, endSec: 5, text: 'Inner' },
    ];

    const result = getActiveLyric(overlapping, 4, { speed: -2, offsetSec: Number.NaN });
    expect(result.current).toEqual(overlapping[1]);
    expect(result.next).toBeNull();
    expect(result.progress).toBeCloseTo(0.5, 5);

    const invalidTime = getActiveLyric(lrcCues, Number.NaN);
    expect(invalidTime).toEqual({
      current: null,
      next: lrcCues[0],
      progress: 0,
    });
  });
});
