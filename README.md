<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="128" height="128" alt="ComfyUI-Agent · CA">
</picture>

# ComfyUI-Agent

**Build a workflow in chat. Fine-tune every node on the canvas.**

**English** · [简体中文](README_CN.md)

[Quick start](#quick-start) · [Walkthrough](#one-portrait-three-versions) · [Workflow gallery](#workflow-gallery) · [FAQ](#faq) · [Developer guide](#developer-guide)

</div>

ComfyUI-Agent is an open-source workspace for ComfyUI. Start with a scene description or bring a workflow you've already tuned. **Chat and canvas edit the same graph**, so the next conversation turn picks up the changes you saved by hand.

[![ComfyUI-Agent workspace with a prompt composer, generation controls and inspiration cards](web/screenshots/studio.webp)](web/screenshots/studio.webp)

## Creating with the agent

- **Start with text, an image or a workflow.** Describe a scene to build a text-to-image graph, upload a source image for image-to-image, or keep your own node setup by importing ComfyUI API JSON.
- **Chat on the left, edit nodes on the right.** Set dimensions, steps and seed in one message. For precise control over a connection, choose the source node and output port on the canvas or edit the JSON directly.
- **Inspect before you run.** Read-only diagnostics catch cycles and broken links. Connect ComfyUI to check required inputs, port types and model choices against the nodes it has loaded. You decide when to submit the workflow.
- **Trace a result back to its workflow.** Each job records the version it ran. Preview or download the result from the gallery, then return to that version and keep experimenting without losing later edits.

## Quick start

Install Node.js 22.19+ and npm 10+, then run these commands from the repository root.

```sh
npm ci
npm start
```

Open the [workspace](http://localhost:4000). The command starts both the web app (4000) and the API (7000). You can try the portrait walkthrough right away.

| What you want to do | What you need |
| --- | --- |
| Build, edit, save and export drafts locally | Just the workspace. Built-in rules handle basic templates and common parameter edits without an API key. |
| Analyze or rewrite custom workflows in natural language | Copy [.env.example](.env.example) to `.env` in the repository root. Set `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`. Choose a Chat Completions model with streaming and tool calling. |
| Run workflows and view results | Start ComfyUI separately at `http://127.0.0.1:8188` or set `COMFY_URL`. Install the models and nodes your workflow requires. |

Open **原生 ComfyUI** to use your instance's editor. For two-way graph transfer, copy [agent_bridge](comfyui/agent_bridge) into ComfyUI's `custom_nodes/` and restart ComfyUI. Send the current graph to the editor or read it back as a new version. Keep native workflow files for layout and extension data. The bridge accepts localhost and 127.0.0.1 on port 4000 over HTTP by default.

Restart the workspace after editing `.env`. You can connect the language model and ComfyUI independently.

> **No model weights yet?** Connect ComfyUI, start a new chat in Agent mode and send `/demo`. Click **Run workflow** (运行工作流) and confirm. A solid 256 × 256 image in the gallery verifies that ComfyUI received the job and returned the file.

## One portrait, three versions

Try this in a new chat using the default local mode. You can follow the entire exercise without rendering an image.

**v1 · Frame the shot.** Open **View all** (查看全部) and pick the cinematic portrait card (电影感人像) or send this description.

> Close-up of a woman with short hair in an orange jacket, looking into the distance at sunset. Warm film tones, sunlight catching the edges of her hair.

**v2 · Try a portrait crop.** Send the following in the same chat.

> 768×1024, steps 30

On the right canvas, select `EmptyLatentImage` to check the dimensions, then `KSampler` to see the step count. The original positive prompt and seed are still in the graph.

[![Version 2 of the portrait graph with seven nodes for model loading, prompts, latent size, sampling, decoding and saving](web/screenshots/canvas.png)](web/screenshots/canvas.png)

**v3 · Revisit the original framing.** Open **Versions** (版本), select v1 to preview it, then click **Save version** (保存版本). Now v3 holds your original framing and v2 keeps the portrait variation.

With a language model connected, switch to **Read-only diagnostics** (只读诊断) and ask “Which node controls the aspect ratio? What would I edit to change just the background?” Switch back to Agent mode when you're ready to make changes.

## Workflow gallery

[Preview the standalone website](website/preview.webp) · [Run it locally](website/README.md)

Pick a scene on the website, choose an aspect ratio and step count, then open it in the workspace to edit the prompt before sending. You can also download the configured workflow as API JSON.

Each seven-node text-to-image draft includes positive and negative prompts, a fixed seed and sampler settings. Click a filename to inspect the JSON or import it from [docs/examples](docs/examples) in your checkout. The covers illustrate the concepts. Your model and settings determine the output.

| Neon Echo | Setting Sun | Heart of the Tide |
| :---: | :---: | :---: |
| ![Silver-haired pilot in teal mist](website/public/assets/echo.webp) | ![Traveler in a red cloak facing a mountain sunset](website/public/assets/dusk.webp) | ![Luminous violet jellyfish in the deep ocean](website/public/assets/tide.webp) |
| Portrait · [echo.json](docs/examples/echo.json) | Landscape · [dusk.json](docs/examples/dusk.json) | Macro · [tide.json](docs/examples/tide.json) |

1. Start a new chat, choose **+ → Import workflow** (导入工作流) and select a JSON file.
2. On the canvas, select `#1 CheckpointLoaderSimple` and fill the empty `ckpt_name` with an installed model filename. These examples expect a standard SD or SDXL checkpoint with CLIP and VAE.
3. Click **Validate** (校验), resolve any issues and save the version. Review the nodes, then choose **Run workflow → Confirm** (运行工作流 → 确认提交). Follow progress in the task queue.

## FAQ

<details>
<summary><strong>Why won't my ComfyUI JSON import?</strong></summary>

Export the workflow in **API format** from ComfyUI. Look for an object keyed by node ID, with `class_type` and `inputs` on each node. A canvas file with `nodes` and `links` arrays needs conversion first. Compare your file with [this example](docs/examples/echo.json).

</details>

<details>
<summary><strong>How do I troubleshoot missing models or nodes?</strong></summary>

Send `/models` to list checkpoints available on the connected ComfyUI instance, then `/check` to inspect the graph. If a node is missing, install or enable it in that ComfyUI environment and validate again. The agent cannot install software or submit jobs on its own.

</details>

<details>
<summary><strong>Where do my workflows, images and messages go?</strong></summary>

The workspace stores conversations, workflow versions and job records locally in `data/studio.db` by default. ComfyUI keeps uploads and generated files. Restoring a graph cannot recover a deleted image. When you use an external language model, recent messages and workflow data read by tools may reach the provider. The text model can see image paths but receives no image pixels.

</details>

## Developer guide

| Module | Where to start |
| --- | --- |
| [Agent](agent) | Extend commands, workflow templates, graph validation and tools. |
| [Web workspace](web/src) | Work on chat, the node canvas, task queue and gallery. [Mobile preview](web/screenshots/mobile.webp) |
| [API service](api) | Explore session storage, versioning, streamed responses and ComfyUI requests. [Architecture & API (中文)](docs/architecture.md) |
| [Standalone website](website/README.md) | Run the interactive demo and inspiration gallery separately on port 5000. [Website preview](website/preview.webp) |

Contributions are welcome. Share a reproducible workflow issue or a new creative example. Remove keys, private file paths and sensitive prompts before sharing. After code changes, run `npm run check` for type checks, a production build and automated tests.

[Setup & deployment (中文)](docs/guide.md) · [Test report (中文)](docs/verification.md) · [GPL-3.0 license](LICENSE)
