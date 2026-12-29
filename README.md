# Harbor Documentation (`docs` branch)

This orphan branch hosts the bilingual **VitePress** documentation site and sanitized functional screenshots for **[Harbor (`frank6com.harbor`)](https://github.com/frank6com/orca-harbor/tree/main)**, keeping the `main` branch 100% zero-dependency for instant Git-URL installation inside Orca.

## Local Development

```bash
pnpm install
pnpm docs:dev
```

## Production Build

```bash
pnpm docs:build
pnpm docs:preview
```

## GitHub Pages Deployment

`.github/workflows/deploy-docs.yml` is pre-configured for GitHub Pages (`Source: GitHub Actions`). Once enabled in **Repository Settings → Pages**, pushes to `docs` automatically publish to `https://frank6com.github.io/orca-harbor/`.
