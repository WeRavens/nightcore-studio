import { describe, it, expect } from 'vitest';
import {
  clampSpeed,
  clampPitch,
  speedToPitch,
  pitchToSpeed,
  clampSourceTime,
  computeTransformedDuration,
  computeTransformedBpm,
  recommendNightcoreSpeed,
  formatTimecode,
} from './math';

describe('audio varispeed math utilities', () => {
  describe('clampSpeed', () => {
    it('clamps speed to [0.5, 2.0] and rounds to 2 decimals', () => {
      expect(clampSpeed(0.2)).toBe(0.5);
      expect(clampSpeed(2.5)).toBe(2.0);
      expect(clampSpeed(1.254)).toBe(1.25);
      expect(clampSpeed(1.256)).toBe(1.26);
      expect(clampSpeed(0.5)).toBe(0.5);
      expect(clampSpeed(2.0)).toBe(2.0);
    });

    it('falls back to 1.0 for NaN and non-finite inputs', () => {
      expect(clampSpeed(Number.NaN)).toBe(1.0);
      expect(clampSpeed(Number.POSITIVE_INFINITY)).toBe(1.0);
      expect(clampSpeed(Number.NEGATIVE_INFINITY)).toBe(1.0);
    });
  });

  describe('clampPitch', () => {
    it('clamps pitch to [-12, 12] and rounds to 1 decimal', () => {
      expect(clampPitch(-15)).toBe(-12);
      expect(clampPitch(15)).toBe(12);
      expect(clampPitch(3.86)).toBe(3.9);
      expect(clampPitch(-3.44)).toBe(-3.4);
      expect(clampPitch(-0.01)).toBe(0);
    });

    it('falls back to 0 for NaN and non-finite inputs', () => {
      expect(clampPitch(Number.NaN)).toBe(0);
      expect(clampPitch(Number.POSITIVE_INFINITY)).toBe(0);
      expect(clampPitch(Number.NEGATIVE_INFINITY)).toBe(0);
    });
  });

  describe('speedToPitch and pitchToSpeed', () => {
    it('converts between varispeed ratio and semitones', () => {
      expect(speedToPitch(1.25)).toBeCloseTo(3.863, 2);
      expect(pitchToSpeed(3.863)).toBeCloseTo(1.25, 2);
      expect(speedToPitch(1.0)).toBe(0);
      expect(pitchToSpeed(0)).toBe(1);
      expect(speedToPitch(2.0)).toBeCloseTo(12, 5);
      expect(speedToPitch(0.5)).toBeCloseTo(-12, 5);
      expect(pitchToSpeed(12)).toBeCloseTo(2.0, 5);
      expect(pitchToSpeed(-12)).toBeCloseTo(0.5, 5);
    });

    it('handles invalid inputs safely', () => {
      expect(speedToPitch(0)).toBe(0);
      expect(speedToPitch(-1)).toBe(0);
      expect(speedToPitch(Number.NaN)).toBe(0);
      expect(pitchToSpeed(Number.NaN)).toBe(1.0);
    });
  });

  describe('clampSourceTime', () => {
    it('clamps time to [0, durationSeconds] and handles NaN/negatives', () => {
      expect(clampSourceTime(-2, 120)).toBe(0);
      expect(clampSourceTime(150, 120)).toBe(120);
      expect(clampSourceTime(45.5, 120)).toBe(45.5);
      expect(clampSourceTime(Number.NaN, 120)).toBe(0);
      expect(clampSourceTime(10, 0)).toBe(0);
      expect(clampSourceTime(10, -5)).toBe(0);
      expect(clampSourceTime(10, Number.NaN)).toBe(0);
    });
  });

  describe('computeTransformedDuration', () => {
    it('divides duration by speed', () => {
      expect(computeTransformedDuration(100, 1.25)).toBe(80);
      expect(computeTransformedDuration(100, 0.5)).toBe(200);
      expect(computeTransformedDuration(100, 2.0)).toBe(50);
      expect(computeTransformedDuration(0, 1.25)).toBe(0);
      expect(computeTransformedDuration(-10, 1.25)).toBe(0);
      expect(computeTransformedDuration(Number.NaN, 1.25)).toBe(0);
    });
  });

  describe('computeTransformedBpm', () => {
    it('multiplies original BPM by speed and rounds, or returns null when unknown', () => {
      expect(computeTransformedBpm(128, 1.25)).toBe(160);
      expect(computeTransformedBpm(null, 1.25)).toBeNull();
      expect(computeTransformedBpm(0, 1.25)).toBeNull();
      expect(computeTransformedBpm(Number.NaN, 1.25)).toBeNull();
    });
  });

  describe('recommendNightcoreSpeed', () => {
    it('targets 165 BPM clamped to [1.15, 1.35] and defaults to 1.25 when null', () => {
      expect(recommendNightcoreSpeed(132)).toBe(1.25);
      expect(recommendNightcoreSpeed(null)).toBe(1.25);
      expect(recommendNightcoreSpeed(60)).toBe(1.35);
      expect(recommendNightcoreSpeed(180)).toBe(1.15);
      expect(recommendNightcoreSpeed(128)).toBe(1.29);
      expect(recommendNightcoreSpeed(0)).toBe(1.25);
      expect(recommendNightcoreSpeed(Number.NaN)).toBe(1.25);
    });
  });

  describe('formatTimecode', () => {
    it('formats seconds as MM:SS and handles invalid values', () => {
      expect(formatTimecode(0)).toBe('00:00');
      expect(formatTimecode(125.9)).toBe('02:05');
      expect(formatTimecode(59.99)).toBe('00:59');
      expect(formatTimecode(-3)).toBe('00:00');
      expect(formatTimecode(Number.NaN)).toBe('00:00');
      expect(formatTimecode(Number.POSITIVE_INFINITY)).toBe('00:00');
    });
  });
});
