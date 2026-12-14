<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="128" height="128" alt="ComfyUI-Agent · CA">
</picture>

# ComfyUI-Agent

**用对话搭建工作流，用画布打磨每个节点。**

[English](README.md) · **简体中文**

[快速开始](#快速开始) · [工作流画廊](#工作流画廊) · [官网预览](website/preview.webp)

</div>

ComfyUI-Agent 是一个开源的 ComfyUI 创作工作台。你可以从一句画面描述开始，也可以带着已经调好的工作流继续创作。**对话和画布编辑的是同一套工作流**，手动保存的节点改动会成为下一轮对话的起点。

[![ComfyUI-Agent 创作工作台，包含对话输入、生成参数和灵感卡片](web/screenshots/studio.webp)](web/screenshots/studio.webp)

- **搭建与编辑**　从文字、图片或 ComfyUI API JSON 开始，在对话里调整参数，或直接在画布上修改节点和连线。
- **诊断与运行**　检查缺失输入、端口类型和模型，确认后再提交任务。
- **版本与作品**　从生成结果找回对应的工作流，恢复旧版时保留后续修改。

## 快速开始

在项目根目录使用 Node.js 22.19+ 和 npm 10+ 运行。

```sh
npm ci
npm start
```

打开 [工作台](http://localhost:4000)。API 运行在 7000 端口。本地编辑和导出无需密钥。

- **生成图片**　启动 ComfyUI，默认地址为 `http://127.0.0.1:8188`。其他地址通过 `COMFY_URL` 配置。
- **接入大模型**　将 [.env.example](.env.example) 复制为 `.env`，填写 `LLM_BASE_URL`、`LLM_MODEL` 和 `LLM_API_KEY` 后重启。外部模型会收到相关对话和工作流数据。
- **原生画布同步**　将 [agent_bridge](comfyui/agent_bridge) 复制到 ComfyUI 的 `custom_nodes/` 并重启 ComfyUI。

## 工作流画廊

导入下方 API JSON 后，在第一个节点选择本机可用的 SD 或 SDXL 模型。封面为示例图。

| 霓虹回声 | 落日行星 | 潮汐之心 |
| :---: | :---: | :---: |
| ![青色夜雾中的银发飞行员](website/public/assets/echo.webp) | ![红披风旅人与落日下的群山](website/public/assets/dusk.webp) | ![深海中的紫色发光水母](website/public/assets/tide.webp) |
| 电影人像 · [echo.json](docs/examples/echo.json) | 广角风景 · [dusk.json](docs/examples/dusk.json) | 水下微距 · [tide.json](docs/examples/tide.json) |

[独立官网](website) 在 `website/` 目录运行 `npm ci && npm start`，访问 [localhost:5000](http://localhost:5000)。部署时在 GitHub 的 Settings → Pages 选择 GitHub Actions，[发布流程](.github/workflows/deploy-website.yml) 仅上传 `website/public/`。

[GPL-3.0 许可证](LICENSE)
