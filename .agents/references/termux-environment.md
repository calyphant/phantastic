# Termux / Android Environment Guide

When running in Termux on Android (`uname -o` is `Android`, `process.platform === "android"`), native Termux Node.js cannot load `@cloudflare/workerd` (`Unsupported platform: android arm64 LE`), which blocks `vite.config.ts`, `vitest`, `wrangler`, and `playwright`.

Use the pre-configured `proot-distro` `ubuntu` (`linux-arm64`) container instead.

## Pre-configured Ubuntu proot environment

- **Node.js `v24.18.0`** (`linux-arm64`, matching `.node-version`) and **`pnpm@12.21.0`** are installed in `/usr/local/bin` inside `ubuntu`.
- **Playwright Chromium** (`linux-arm64`) and its Ubuntu shared libraries are installed in `/root/.cache/ms-playwright`.
- **`/etc/profile.d/dev-env.sh`** (also sourced in `/root/.bashrc`) sets:
  - `PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"` (ensures Ubuntu's Linux `node`/`pnpm` run instead of Termux's Android binaries)
  - `DISABLE_WORKERD=1` (skips `adapter-cloudflare` `platformProxy` in `vite.config.ts` and uses `vite dev` in `playwright.config.ts`, because the `workerd` binary's 48-bit TCMalloc allocator crashes on Android's 39-bit virtual address space)
  - `PW_NO_SANDBOX=1` (passes `--no-sandbox --disable-dev-shm-usage` to Chromium)
  - `pnpm_config_verify_deps_before_run=false` (skips slow lockfile re-checks on every `pnpm exec`)
  - `NODE_OPTIONS="--max-old-space-size=1536"` (bounds heap to reduce Android Phantom Process Killer / OOM kills)

## Running commands from Termux

Always invoke commands inside `proot-distro login ubuntu` with `/etc/profile.d/dev-env.sh` sourced:

```bash
proot-distro login ubuntu -- bash -c '
  source /etc/profile.d/dev-env.sh
  cd /data/data/com.termux/files/home/calyphant/phantastic
  ./node_modules/.bin/vitest --run --project server src/lib/server/session.spec.ts
'
```

## Practical rules on this device

1. **Run one heavy command at a time.** Concurrent Node/Vitest/lint processes under proot thrash CPU and risk Android killing Termux.
2. **Prefer targeted test files over full-suite or full-build runs.**
   - `vitest --run --project server <path>` and `vitest --run --project client <path>` run reliably (`vite.config.ts` caps `maxWorkers` to `2` when `DISABLE_WORKERD` is set).
   - `prettier --check <files>` and `eslint --max-warnings 0 <files>` are fast and reliable.
   - Full `pnpm build`, full `svelte-check`, and cold `vite dev` SSR compilation are very slow/memory-heavy under `proot` and can hit timeouts or OOM.
3. **Use `./node_modules/.bin/<tool>`** directly when possible to avoid `pnpm` wrapper overhead.
4. **Do not run `pnpm install` from native Termux**, or it will replace `linux-arm64` optional binaries with `android-arm64` ones. Always run `pnpm install` inside `proot-distro login ubuntu`.
