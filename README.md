<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="92" height="92" alt="ComfyUI-Agent">
</picture>

# ComfyUI-Agent

**Build and edit ComfyUI workflows in chat. See each change on the native canvas.**

The Agent identifies affected outputs. You choose which branches the built-in engine renders locally.

<sub><strong>English</strong>　·　<a href="README_CN.md">简体中文</a>　·　<a href="#quick-start">Quick start</a></sub>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="web/screenshots/studio.webp">
  <img src="web/screenshots/workflow.webp" width="100%" alt="Selecting KSampler on the canvas and changing its step count from 30 to 40 in chat">
</picture>

</div>

## Quick start

Install **Node.js 22.19+**, **npm 10+** and either **uv** or **Python 3.11**. Run both commands from the repository root.

```sh
npm ci
npm start
```

Open the [studio](http://localhost:6100). The first launch installs the engine dependencies and editor. Once the engine is ready, send `/demo`, then `/run`. Click **Confirm** to render a solid-color image without model weights or an API key.

The studio opens in English. Use the language menu in the top bar to switch to 简体中文, 日本語, 한국어 or Español. The browser remembers your choice.

## Render just the new branch

Continue in the same chat. You can preview the changes without a checkpoint.

| Send to the Agent | What to look for |
| --- | --- |
| `/new A red train at dawn` | The Agent builds a seven-node workflow with sampler `#5` and output `#7`. |
| `/compare 5 steps=40` | Click **Create comparison branch**. The new sampler uses 40 steps and keeps the original prompt and seed. |
| `/outputs` | Output `#7` is unchanged. Output `#10` is new. |
| `/run changed` | Only `#10` is selected. Review the nodes before you confirm. |

To **compare several settings**, send `Compare #5 20, 30 and 40 steps`. Preview 2–6 values for steps, CFG or seed. The original value reuses its output node. Save the series, then choose which outputs to run.

To change just one scene, right-click an output and choose **Agent · Branch prompt**, or send `/prompt 10 A station on a rainy night`. Review which shared nodes will split. Save a new version, then review the run with only that output selected.

**Edit a connection.** In the `/demo` workflow, send `/insert 2 images ImageInvert` to invert the image before it reaches node #2. Other consumers keep their original input. If a link breaks, use `/repair` to review compatible sources and affected outputs. Saving a repair creates a version without running it.

## Models

- To **render the train**, place a compatible checkpoint in `data/comfyui/models/checkpoints/`. Reopen the run dialog with `/run 10`, select the model if prompted, and confirm after validation.
- For **optional language model support**, copy [`.env.example`](.env.example) to `.env`, set `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`, then restart. Use an OpenAI-compatible model with streaming and tool calling. Its provider receives relevant messages and tool results, which may include workflow data.

Independent community project, unaffiliated with Comfy Org. [GPLv3](LICENSE) · [Engine modifications and third-party notices](comfyui/core/NOTICE.md)
