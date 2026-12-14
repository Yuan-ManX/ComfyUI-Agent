<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="128" height="128" alt="ComfyUI-Agent · CA">
</picture>

# ComfyUI-Agent

**用对话搭建工作流，用画布打磨每个节点。**

[English](README.md) · **简体中文**

[快速开始](#快速开始) · [创作示例](#从一张人像到三个版本) · [工作流画廊](#工作流画廊) · [常见问题](#常见问题) · [开发文档](#开发文档)

</div>

ComfyUI-Agent 是一个开源的 ComfyUI 创作工作台。你可以从一句画面描述开始，也可以带着已经调好的工作流继续创作。**对话和画布编辑的是同一套工作流**，手动保存的节点改动会成为下一轮对话的起点。

[![ComfyUI-Agent 创作工作台，包含对话输入、生成参数和灵感卡片](web/screenshots/studio.webp)](web/screenshots/studio.webp)

## 在创作中使用 Agent

- **从文字、图片或已有工作流开始。** 输入描述搭建文生图工作流，上传图片做图生图，或导入 ComfyUI 的 API 格式 JSON，沿用自己的节点组合。
- **左侧对话，右侧编辑节点。** 用一句话调整尺寸、步数和种子。想精确控制某条连线时，打开画布选择来源节点和输出端口，也可以直接编辑 JSON。
- **先诊断，再决定是否运行。** 只读诊断可以找出循环连接和失效的连线。接入 ComfyUI 后，还能按实际加载的节点核对必填输入、端口类型和可选模型。只有你确认后，工作流才会进入队列。
- **从结果追溯创作过程。** 每个任务都记录提交时的工作流版本。在作品库预览、下载结果，再从对应版本继续修改，后续尝试也会保留。

## 快速开始

安装 Node.js 22.19+ 和 npm 10+，在项目根目录运行以下命令。

```sh
npm ci
npm start
```

打开 [创作工作台](http://localhost:4000)。启动命令会同时运行 Web（4000）和 API（7000）。第一次使用可以直接试试下方的人像示例。

| 想做什么 | 需要准备什么 |
| --- | --- |
| 本地搭建、修改、保存和导出草稿 | 启动工作台即可。内置规则支持基础模板和常用参数指令，无需 API 密钥。 |
| 用自然语言分析或改写自定义工作流 | 将 [.env.example](.env.example) 复制为根目录的 `.env`，填写 `LLM_BASE_URL`、`LLM_MODEL` 和 `LLM_API_KEY`。模型需支持流式 Chat Completions 和工具调用。 |
| 运行工作流并查看作品 | 单独启动 ComfyUI，默认地址为 `http://127.0.0.1:8188`，可用 `COMFY_URL` 修改。按工作流准备模型和节点。 |

右侧「原生 ComfyUI」可打开实例自带的编辑器。安装 [画布扩展](comfyui/agent_bridge) 后，可双向传递工作流并存为新版本。[连接说明](docs/guide.md#使用原生-comfyui)

修改 `.env` 后重启工作台。大模型服务和 ComfyUI 可以分别接入。

> **还没下载模型？** 连接 ComfyUI 后，在新对话的 Agent 模式下输入 `/demo`，点击「运行工作流」并确认提交。作品库中出现一张 256 × 256 的纯色图，就说明任务提交和图片回传都已打通。

## 从一张人像到三个版本

在新对话中试试下面的步骤。使用默认本地模式即可完成，整个过程无需出图。

**v1 · 建立构图**　点击「查看全部」并选择「电影感人像」灵感卡片，或直接发送这段描述。

> 日落时分，穿着橙色冲锋衣的短发女孩望向远方，逆光勾勒发丝，暖色胶片质感，电影人像特写。

**v2 · 试试竖幅**　在同一段对话里继续发送。

> 改成 768×1024，30 步

在右侧画布选择 `EmptyLatentImage` 查看宽高，再选择 `KSampler` 查看步数。原来的正向提示词和种子都保留在图中。

[![人像工作流 v2，七个节点从模型加载、提示词编码连接到采样、解码与保存](web/screenshots/canvas.png)](web/screenshots/canvas.png)

**v3 · 回到最初的构图**　打开「版本」，选择 v1 预览，点击「保存版本」。此时 v3 保存了最初的构图，v2 的竖幅方案仍可随时打开。

接入大模型后，可以切换到「只读诊断」，试着问「哪个节点决定了画幅？如果只想换背景，需要改哪里？」确认修改方案后再切回 Agent 模式。

## 工作流画廊

[官网预览](website/preview.webp) · [本地运行官网](website/README.md)

在官网选择作品，调整画幅和采样步数，点击「使用此工作流」即可带着参数进入工作台。你可以继续修改描述再发送，也可以直接下载配置好的 API 格式 JSON。

三套七节点文生图草稿都包含英文正负提示词、固定种子和采样参数。点击下方文件名查看 JSON，也可以直接从仓库的 [docs/examples](docs/examples) 目录导入。封面展示创作方向，实际画面取决于使用的模型和参数。

| 霓虹回声 | 落日行星 | 潮汐之心 |
| :---: | :---: | :---: |
| ![青色夜雾中的银发飞行员](website/public/assets/echo.webp) | ![红披风旅人与落日下的群山](website/public/assets/dusk.webp) | ![深海中的紫色发光水母](website/public/assets/tide.webp) |
| 电影人像 · [echo.json](docs/examples/echo.json) | 广角风景 · [dusk.json](docs/examples/dusk.json) | 水下微距 · [tide.json](docs/examples/tide.json) |

1. 在新对话里点击「+」→「导入工作流」，选择一个 JSON 文件。
2. 在画布中选择节点 `#1 CheckpointLoaderSimple`，把留空的 `ckpt_name` 填成已安装的模型文件名。示例适用于自带 CLIP 和 VAE 的常规 SD 或 SDXL Checkpoint。
3. 点击「校验」，处理提示的问题并保存版本。确认工作流可信后，点击「运行工作流」→「确认提交」，在任务队列查看进度。

## 常见问题

<details>
<summary><strong>为什么已有的 ComfyUI JSON 无法导入？</strong></summary>

请在 ComfyUI 中导出 **API 格式**。打开文件后，应该能看到以节点 ID 为键、包含 `class_type` 和 `inputs` 的对象。带有 `nodes` 和 `links` 数组的画布文件需要先转换。可对照 [示例文件](docs/examples/echo.json) 检查。

</details>

<details>
<summary><strong>如何排查缺少模型或节点的问题？</strong></summary>

在对话中输入 `/models` 查看当前 ComfyUI 提供的 Checkpoint，再用 `/check` 检查工作流。若提示节点未加载，先在目标 ComfyUI 环境中安装或启用对应节点，再重新校验。Agent 不会安装软件或自动提交任务。

</details>

<details>
<summary><strong>工作流、图片和对话保存在哪里？</strong></summary>

对话、工作流版本和任务索引默认保存在本地 `data/studio.db`。上传的原图和生成文件由 ComfyUI 保存，恢复工作流版本不会恢复已删除的图片。使用外部大模型时，近期对话和工具读取的工作流数据可能发送给模型服务。当前文本模型只读取图片路径，不接收图片像素。

</details>

## 开发文档

| 模块 | 从这里开始 |
| --- | --- |
| [Agent](agent) | 扩展指令、工作流模板、图校验与工具调用 |
| [Web 工作台](web/src) | 修改对话编辑器、节点画布、任务队列和作品库 · [移动端预览](web/screenshots/mobile.webp) |
| [后端服务](api) | 查看会话与版本存储、流式响应、ComfyUI 通信 · [架构与 API](docs/architecture.md) |
| [独立官网](website/README.md) | 在 5000 端口单独运行场景演示和灵感画廊 · [官网预览](website/preview.webp) |

欢迎提交可复现的工作流问题或贡献新的创作场景。提交前请移除密钥、私人素材路径和敏感提示词。修改代码后可用 `npm run check` 检查类型、构建和自动化测试。

[配置与部署指南](docs/guide.md) · [验证记录](docs/verification.md) · [GPL-3.0 许可证](LICENSE)
