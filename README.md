# Harbor Documentation (`docs` branch)

This orphan branch hosts both the **VitePress source (`src/`)** and the **pre-built GitHub Pages static site (`docs/` with `.nojekyll`)** for **[Harbor (`frank6com.harbor`)](https://github.com/frank6com/orca-harbor/tree/main)**, keeping `main` 100% zero-dependency for instant Git-URL installation inside Orca.

- **Live Documentation Site**: https://frank6com.github.io/orca-harbor/
- **GitHub Pages Configuration**: Works out of the box with **`Deploy from a branch` → Branch: `docs` → Folder: `/docs`** (as well as `GitHub Actions`).

## Local Development & Rebuilding

```bash
pnpm install
pnpm docs:dev      # Live preview at http://localhost:5173/
pnpm docs:build    # Rebuild static site into ./docs (base: /orca-harbor/)
```
