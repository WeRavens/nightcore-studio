# Phase 1 Implementation Plan: PWA Offline & GitHub Actions CI/CD

**Spec:** `docs/superpowers/specs/2026-12-18-phase1-pwa-cicd-design.md`

- [x] **Step 1:** Branch `feat/phase1-pwa-cicd`, short design doc, and `vite-plugin-pwa` install.
- [ ] **Step 2:** Configure `vite.config.ts` (`VitePWA` prompt mode + Workbox runtime caching), `tsconfig.json`, `vitest.config.ts` + `src/pwa/virtualPwaStub.ts`, and `public/_headers` (`/sw.js` `must-revalidate`).
- [ ] **Step 3:** TDD `src/components/common/PwaUpdateBanner.test.tsx`, `src/pwa/registerPwa.ts`, `src/components/common/PwaUpdateBanner.tsx`, and wire into `src/App.tsx`.
- [ ] **Step 4:** Add `.github/workflows/ci-deploy.yml` and extend `src/launchReadiness.test.ts`.
- [ ] **Step 5:** Verify `vitest run`, `tsc --noEmit`, `npm run build` (`dist/sw.js`), merge PR to `main`, deploy to Cloudflare Pages, and run live smoke test at `https://nightcore.weravens.com/`.
