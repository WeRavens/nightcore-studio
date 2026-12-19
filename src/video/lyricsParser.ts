import type { LyricCue } from '../types/studio';

export interface ActiveLyricResult {
  current: LyricCue | null;
  next: LyricCue | null;
  progress: number;
}

export interface LyricLookupOptions {
  speed?: number;
  syncToSpeed?: boolean;
  offsetSec?: number;
}

const DEFAULT_LRC_DURATION_SEC = 6.0;
const MIN_DURATION_SEC = 0.01;

const SRT_TIMING_CAPTURE =
  /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})(?:\s+.*)?$/;
const SRT_TIMING_DETECT_RE =
  /^\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}(?:\s+.*)?$/m;
const SRT_INDEX_RE = /^\d+$/;
const SRT_TAG_RE = /<\/?[^>]+>/g;

const LRC_OFFSET_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const LRC_METADATA_RE = /^\[(ti|ar|al|by|length|offset):[^\]]*\]$/i;
const LRC_TIMESTAMP_PREFIX_RE = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function msToSec(ms: number): number {
  return Math.round(ms) / 1000;
}

function parseSrtTimestampMs(
  hoursStr: string,
  minutesStr: string,
  secondsStr: string,
  fracStr: string,
): number | null {
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);
  const seconds = Number(secondsStr);
  if (minutes >= 60 || seconds >= 60) {
    return null;
  }
  const ms = Number(fracStr.padEnd(3, '0'));
  return (hours * 3600 + minutes * 60 + seconds) * 1000 + ms;
}

function parseSrt(normalized: string): LyricCue[] {
  const cues: LyricCue[] = [];
  const blocks = normalized.split(/\n[ \t]*\n+/);

  for (const block of blocks) {
    const lines = block.split('\n');
    while (lines.length > 0 && lines[0].trim() === '') {
      lines.shift();
    }
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
      lines.pop();
    }
    if (lines.length === 0) {
      continue;
    }

    let timingLineIndex = -1;
    const firstTrimmed = lines[0].trim();
    if (SRT_TIMING_CAPTURE.test(firstTrimmed)) {
      timingLineIndex = 0;
    } else if (
      lines.length >= 2 &&
      SRT_INDEX_RE.test(firstTrimmed) &&
      SRT_TIMING_CAPTURE.test(lines[1].trim())
    ) {
      timingLineIndex = 1;
    }

    if (timingLineIndex === -1) {
      continue;
    }

    const timingMatch = lines[timingLineIndex].trim().match(SRT_TIMING_CAPTURE);
    if (!timingMatch) {
      continue;
    }

    const startMs = parseSrtTimestampMs(
      timingMatch[1],
      timingMatch[2],
      timingMatch[3],
      timingMatch[4],
    );
    const rawEndMs = parseSrtTimestampMs(
      timingMatch[5],
      timingMatch[6],
      timingMatch[7],
      timingMatch[8],
    );
    if (startMs === null || rawEndMs === null) {
      continue;
    }

    const endMs = Math.max(startMs, rawEndMs);
    const text = lines
      .slice(timingLineIndex + 1)
      .map((line) => line.replace(SRT_TAG_RE, '').trim())
      .filter((line) => line.length > 0)
      .join('\n');

    if (text.length === 0) {
      continue;
    }

    cues.push({
      startSec: msToSec(startMs),
      endSec: msToSec(endMs),
      text,
    });
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

function parseLrc(normalized: string): LyricCue[] {
  const lines = normalized.split('\n');
  let offsetMs = 0;

  for (const line of lines) {
    const offsetMatch = line.trim().match(LRC_OFFSET_RE);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]);
    }
  }

  const cues: LyricCue[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || LRC_METADATA_RE.test(trimmed)) {
      continue;
    }

    let rest = trimmed;
    const timestampsMs: number[] = [];

    while (true) {
      const match = rest.match(LRC_TIMESTAMP_PREFIX_RE);
      if (!match) {
        break;
      }
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      if (seconds >= 60) {
        break;
      }
      const fracMs = match[3] ? Number(match[3].padEnd(3, '0')) : 0;
      timestampsMs.push((minutes * 60 + seconds) * 1000 + fracMs);
      rest = rest.slice(match[0].length).trimStart();
    }

    const text = rest.trim();
    if (timestampsMs.length === 0 || text.length === 0) {
      continue;
    }

    for (const timestampMs of timestampsMs) {
      // Standard LRC spec: positive [offset:+ms] shifts lyrics earlier; negative shifts later.
      const startSec = Math.max(0, msToSec(timestampMs - offsetMs));
      cues.push({ startSec, text });
    }
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

function ensureSortedCues(cues: readonly LyricCue[]): readonly LyricCue[] {
  for (let i = 1; i < cues.length; i += 1) {
    if (cues[i].startSec < cues[i - 1].startSec) {
      return [...cues].sort((a, b) => a.startSec - b.startSec);
    }
  }
  return cues;
}

export function parseLyrics(rawText: string): LyricCue[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (normalized.trim().length === 0) {
    return [];
  }

  if (SRT_TIMING_DETECT_RE.test(normalized)) {
    return parseSrt(normalized);
  }

  return parseLrc(normalized);
}

export function getActiveLyric(
  cues: readonly LyricCue[],
  playbackTimeSec: number,
  options?: LyricLookupOptions,
): ActiveLyricResult {
  if (cues.length === 0) {
    return { current: null, next: null, progress: 0 };
  }

  const sorted = ensureSortedCues(cues);

  if (!Number.isFinite(playbackTimeSec)) {
    return { current: null, next: sorted[0], progress: 0 };
  }

  const syncToSpeed = options?.syncToSpeed ?? true;
  const speed =
    typeof options?.speed === 'number' && Number.isFinite(options.speed) && options.speed > 0
      ? options.speed
      : 1;
  const offsetSec =
    typeof options?.offsetSec === 'number' && Number.isFinite(options.offsetSec)
      ? options.offsetSec
      : 0;
  const lookupTime = (syncToSpeed ? playbackTimeSec * speed : playbackTimeSec) + offsetSec;

  let activeIndex = -1;
  let activeEndSec = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const cue = sorted[i];
    const effectiveEnd =
      cue.endSec !== undefined
        ? cue.endSec
        : sorted[i + 1]
          ? sorted[i + 1].startSec
          : cue.startSec + DEFAULT_LRC_DURATION_SEC;

    if (lookupTime >= cue.startSec && lookupTime < effectiveEnd) {
      activeIndex = i;
      activeEndSec = effectiveEnd;
    }
  }

  if (activeIndex === -1) {
    const next = sorted.find((cue) => cue.startSec > lookupTime) ?? null;
    return { current: null, next, progress: 0 };
  }

  const current = sorted[activeIndex];
  const next = sorted[activeIndex + 1] ?? null;
  const duration = Math.max(MIN_DURATION_SEC, activeEndSec - current.startSec);
  const progress = clamp((lookupTime - current.startSec) / duration, 0, 1);

  return { current, next, progress };
}
