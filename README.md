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

With **Node.js 22.19+** and **npm 10+**, run these commands from the repository root.

```sh
npm ci
npm start
```

Open the [studio](http://localhost:4000). The API runs on port `7000`. The studio interface is in Chinese. **Local mode works without a model key or a running ComfyUI server.**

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

- **Start with your own work.** Import a ComfyUI API workflow from the chat toolbar. Connect ComfyUI to upload a source image for image-to-image generation.
- **Target a node.** Select KSampler on the [canvas](web/screenshots/canvas.png) and choose **交给 Agent 修改**. The composer fills in the node ID and current step count. Edit the number and send.
- **Check before rendering.** Switch to **诊断** for read-only analysis. With ComfyUI connected, check installed nodes, required inputs, port types and available checkpoints.
- **Revisit a result.** Confirm each run and track it in **任务队列**. Find the revision number in **作品库**, open its conversation and select it under **版本**. Save it as a new revision to keep later edits intact.

## Setup

Create `.env` in the repository root or copy `.env.example` to get started. Set only the options you need and restart the studio.

- **Image generation** Start ComfyUI at `http://127.0.0.1:8188` or set `COMFY_URL`. Choose a compatible checkpoint and confirm the run.
- **Natural-language editing** Set `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` for an OpenAI-compatible model with streaming and tool calling. The Agent can look up custom nodes, edit inputs and rewire connections.
- **Native ComfyUI editor** Copy [agent_bridge](comfyui/agent_bridge) into ComfyUI’s `custom_nodes/` and restart ComfyUI. Use **发送到原生画布** to send the graph and **读取到 Agent** to bring your changes back.

## FAQ

<details>
<summary><strong>Can I test a run without downloading model weights?</strong></summary>

Yes. Connect ComfyUI, send `/demo` in a new chat and confirm the run. A two-node workflow produces a solid-color image to test the queue and image return path.

</details>

<details>
<summary><strong>Which workflow files can I import?</strong></summary>

Export the workflow from ComfyUI in **API JSON** format. Keep the original editor file for groups, notes and layout. The studio can also export the edited API workflow.

</details>

<details>
<summary><strong>Where does my work go?</strong></summary>

The studio stores conversations, revisions and job records in SQLite. ComfyUI stores uploaded and rendered images. If you enable a language model, its provider receives relevant messages and tool results, which may include workflow data.

</details>

## Development

| Project | Run locally | Verify |
| --- | --- | --- |
| [Agent](agent) · [API](api) · [Studio](web) | `npm run dev` from the repository root | `npm run check` |
| [Website](website) | `npm ci && npm start` in `website/` | `npm test` in `website/` |

The [browser demo](http://localhost:5000) offers 12 sample scenes in five languages. Connect the studio to ComfyUI to render your own images. [GitHub Pages](.github/workflows/deploy-website.yml) publishes only `website/public/`.

[Report an issue](https://github.com/Yuan-ManX/ComfyUI-Agent/issues)　/　[GPL-3.0 license](LICENSE)
