<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="92" height="92" alt="ComfyUI-Agent">
</picture>

# ComfyUI-Agent

**Build or edit a ComfyUI workflow with one prompt. Fine-tune any node on the canvas.**

ComfyUI-Agent is an open-source studio where chat and canvas share one workflow.<br>
Save a change on the canvas and the Agent picks up where you left off.

<img src="docs/brand/badges.svg" width="316" alt="Node.js 22.19+, npm 10+, GPL-3.0">

[Quick start](#quick-start)　[Examples](#examples)　[Setup](#setup)　[FAQ](#faq)

<sub><strong>English</strong>　·　<a href="README_CN.md">简体中文</a></sub>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="web/screenshots/studio.webp">
  <img src="web/screenshots/workflow.webp" width="100%" alt="Selecting the sunset scene, sending KSampler to chat and changing its step count from 30 to 40">
</picture>

<sub>Select KSampler on the canvas, then change its step count from 30 to 40 in chat.　<a href="web/screenshots/studio.webp">Still image</a></sub>

</div>

## Quick start

Install **Node.js 22.19+**, **npm 10+** and **uv** or **Python 3.11**. Run from the repository root.

```sh
npm ci
npm start
```

Open the [studio](http://localhost:4000). The Chinese-language studio runs on port `4000` and the API on `7000`. **The studio starts its own ComfyUI engine.** On first launch it downloads and verifies the [ComfyUI v0.49.0 source](https://github.com/Comfy-Org/ComfyUI/tree/v0.49.0) and installs Python packages in `data/engine/`. You can edit while it installs. No model key is required.

**macOS desktop** Install Xcode Command Line Tools and uv, then run `npm run desktop:build` to create `desktop/dist/ComfyUI-Agent.app`. The app can reuse a running studio. When launched independently it keeps its own data under Application Support. Press ⌘D to open the data folder.

Try these messages in order in a new chat.

| Send | Watch the canvas |
| --- | --- |
| `A red train winding through hills of wildflowers` | A seven-node text-to-image workflow appears. |
| `768×1024, steps 32` | The frame turns vertical. KSampler changes to 32 steps and keeps the seed. |
| `/check` | The Agent reports connection issues without editing the graph. |

## Examples

With a language model connected, try these follow-up prompts on scenes from the [website preview](website/preview.webp).

<table>
<tr>
<td width="33%" valign="top"><img src="website/public/assets/echo.webp" width="100%" alt="Silver-haired pilot in neon light"><br><strong>Portrait</strong><br>Keep the seed. Soften the light on her face.</td>
<td width="33%" valign="top"><img src="website/public/assets/dusk.webp" width="100%" alt="Traveler looking toward a giant sun"><br><strong>Landscape</strong><br>Switch to a wide frame and keep the prompt.</td>
<td width="33%" valign="top"><img src="website/public/assets/tide.webp" width="100%" alt="Violet jellyfish drifting underwater"><br><strong>Macro</strong><br>Darken the water. Keep the violet glow.</td>
</tr>
</table>

### Inside the studio

- **Start with your own work.** Import a ComfyUI API workflow from the chat toolbar. Once the engine is ready, upload a source image for image-to-image generation.
- **Target a node.** Switch to **工作流**, select KSampler on the [canvas](web/screenshots/canvas.png) and choose **交给 Agent 修改**. The composer fills in the node ID and current step count. Edit the number and send.
- **Check before rendering.** Switch to **诊断** for read-only analysis. With the engine running, check installed nodes, required inputs, port types and available checkpoints.
- **Revisit a result.** Track studio and embedded native runs in **任务队列**. Click the revision in **作品库** to inspect its nodes, parameters and outputs. Restore an earlier version as a new revision.

## Setup

Create `.env` in the repository root or copy `.env.example` to get started. Set only the options you need and restart the studio.

- **Image generation** Place a compatible checkpoint in `data/comfyui/models/checkpoints/`, refresh the model list and select it in the loader node. Model weights are separate. Use `COMFY_DEVICE=cpu` to force CPU execution.
- **Natural-language editing** Set `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` for an OpenAI-compatible model with streaming and tool calling. The Agent can look up custom nodes, edit inputs and rewire connections.
- **Native ComfyUI editor** The native canvas opens by default when the local engine is ready. Agent edits appear automatically. Use **读取到 Agent** to save manual changes as a new revision.
- **Local resources** Place `.safetensors` models, single-file `.py` nodes or plugin folders with `__init__.py` in `data/comfyui/inbox/`. Scan and install them under **模型与节点 → 待安装**. Only enable trusted code. Install plugin dependencies separately and restart the engine.
- **Optional modes** Set `COMFY_MODE=editor` to skip engine setup, or set `COMFY_URL` to reuse an existing server. For external canvas sync, install [agent_bridge](comfyui/agent_bridge) in its `custom_nodes/` directory and restart it.

## FAQ

<details>
<summary><strong>Can I test a run without downloading model weights?</strong></summary>

Yes. When the engine is ready, send `/demo` in a new chat and confirm the run. A two-node workflow produces a solid-color image to test the queue and image return path.

</details>

<details>
<summary><strong>Which workflow files can I import?</strong></summary>

Export the workflow from ComfyUI in **API JSON** format. Keep the original editor file for groups, notes and layout. The studio can also export the edited API workflow.

</details>

<details>
<summary><strong>Where does my work go?</strong></summary>

The studio stores conversations, revisions and job records in SQLite. ComfyUI stores uploaded and rendered images. If you enable a language model, its provider receives relevant messages and tool results, which may include workflow data.

</details>
