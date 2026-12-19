import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

describe('WeRavens launch readiness', () => {
  it('configures canonical, OpenGraph, Twitter, manifest, and icon tags in index.html', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('https://nightcore.weravens.com/');
    expect(html).toContain('rel="canonical"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('name="twitter:card"');
    expect(html).toContain('href="/manifest.webmanifest"');
    expect(html).toContain('href="/favicon.svg"');
    expect(html).toContain('href="/apple-touch-icon.png"');
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  });

  it('tightens Tauri CSP without external font origins', () => {
    const tauriConfig = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as {
      version: string;
      app: { security: { csp: string } };
    };
    expect(tauriConfig.version).toBe('1.1.0');
    expect(tauriConfig.app.security.csp).not.toContain('fonts.googleapis.com');
    expect(tauriConfig.app.security.csp).not.toContain('fonts.gstatic.com');
  });

  it('includes all required public launch assets without dominant purple in 404.html', () => {
    const requiredFiles = [
      'public/favicon.svg',
      'public/manifest.webmanifest',
      'public/robots.txt',
      'public/sitemap.xml',
      'public/404.html',
      'public/_headers',
      'public/og-image.png',
      'public/apple-touch-icon.png',
      'public/icon-512.png',
      '.github/workflows/ci-deploy.yml',
    ];
    for (const file of requiredFiles) {
      expect(existsSync(file), `Missing ${file}`).toBe(true);
    }

    const notFoundHtml = readFileSync('public/404.html', 'utf8').toLowerCase();
    expect(notFoundHtml).not.toMatch(/#(a855f7|9333ea|7e22ce|8b5cf6)/);

    const headers = readFileSync('public/_headers', 'utf8');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('/sw.js');
    expect(headers).toContain('must-revalidate');
    expect(headers).not.toContain('Cross-Origin-Embedder-Policy');
  });

  it('includes a Play Store ready Privacy Policy without purple hex values', () => {
    expect(existsSync('public/privacy.html'), 'Missing public/privacy.html').toBe(true);
    const privacyHtml = readFileSync('public/privacy.html', 'utf8');
    expect(privacyHtml).toContain('WeRavens');
    expect(privacyHtml).toContain('dev.weravens@gmail.com');
    expect(privacyHtml).toContain('December 19, 2026');
    expect(privacyHtml.toLowerCase()).not.toMatch(/#(a855f7|9333ea|7e22ce|8b5cf6|c084fc|d946ef|6d28d9|5b21b6|7c3aed)/);
  });
});
