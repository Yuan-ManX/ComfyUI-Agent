<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="128" height="128" alt="ComfyUI-Agent · CA">
</picture>

# ComfyUI-Agent

**Build a workflow in chat. Fine-tune every node on the canvas.**

**English** · [简体中文](README_CN.md)

[Quick start](#quick-start) · [Workflow gallery](#workflow-gallery) · [Website preview](website/preview.webp)

</div>

ComfyUI-Agent is an open-source workspace for ComfyUI. Start with a scene description or bring a workflow you've already tuned. **Chat and canvas edit the same graph**, so the next conversation turn picks up the changes you saved by hand.

[![ComfyUI-Agent workspace with a prompt composer, generation controls and inspiration cards](web/screenshots/studio.webp)](web/screenshots/studio.webp)

- **Build and edit** — Start with text, an image or ComfyUI API JSON. Change parameters in chat or edit nodes and connections directly.
- **Check and run** — Inspect required inputs, port types and available models before confirming a run.
- **Revisit a result** — Open the workflow behind an image and restore an earlier version without losing later edits.

## Quick start

Run from the repository root with Node.js 22.19+ and npm 10+.

```sh
npm ci
npm start
```

Open the [studio](http://localhost:4000). The API runs on port 7000. Local editing and export work without an API key.

- **Rendering** — Start ComfyUI at `http://127.0.0.1:8188` or set `COMFY_URL`.
- **Language model** — Copy [.env.example](.env.example) to `.env`, set `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`, then restart. External models receive relevant chat and workflow data.
- **Native canvas sync** — Copy [agent_bridge](comfyui/agent_bridge) into ComfyUI’s `custom_nodes/` and restart ComfyUI.

## Workflow gallery

Import an API JSON file below and select an installed SD or SDXL checkpoint in the first node. Covers are illustrative.

| Neon Echo | Setting Sun | Heart of the Tide |
| :---: | :---: | :---: |
| ![Silver-haired pilot in teal mist](website/public/assets/echo.webp) | ![Traveler in a red cloak facing a mountain sunset](website/public/assets/dusk.webp) | ![Luminous violet jellyfish in the deep ocean](website/public/assets/tide.webp) |
| Portrait · [echo.json](docs/examples/echo.json) | Landscape · [dusk.json](docs/examples/dusk.json) | Macro · [tide.json](docs/examples/tide.json) |

To preview the [website](website), run `npm ci && npm start` in `website/` and open [localhost:5000](http://localhost:5000). For GitHub Pages, select GitHub Actions under Settings → Pages. The [deployment workflow](.github/workflows/deploy-website.yml) publishes only `website/public/`.

[GPL-3.0 license](LICENSE)
