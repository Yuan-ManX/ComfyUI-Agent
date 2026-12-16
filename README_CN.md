<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="92" height="92" alt="ComfyUI-Agent">
</picture>

# ComfyUI-Agent

**一句话搭建或修改 ComfyUI 工作流，在画布上精调每个节点。**

ComfyUI-Agent 是一个开源创作工作台。左侧 Agent 和右侧画布共用一份工作流。<br>
在画布上保存修改，下一轮对话就从这个版本继续。

<img src="docs/brand/badges.svg" width="316" alt="Node.js 22.19+、npm 10+、GPL-3.0">

[快速开始](#快速开始)　[创作示例](#创作示例)　[连接服务](#连接服务)　[常见问题](#常见问题)

<sub><a href="README.md">English</a>　·　<strong>简体中文</strong></sub>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="web/screenshots/studio.webp">
  <img src="web/screenshots/workflow.webp" width="100%" alt="选择落日行星示例，将 K 采样器交给 Agent，把步数从 30 调到 40">
</picture>

<sub>在画布上选中 K 采样器，回到对话把采样步数从 30 改为 40。　<a href="web/screenshots/studio.webp">查看静态图</a></sub>

</div>

## 快速开始

准备 **Node.js 22.19+**、**npm 10+**，以及 **uv** 或 **Python 3.11**。在项目根目录执行以下命令。

```sh
npm ci
npm start
```

打开[创作工作台](http://localhost:4000)，API 运行在 `7000` 端口。**工作台会自动启动本地 ComfyUI 引擎。** 首次启动会联网下载并校验 [ComfyUI v0.49.0 源码](https://github.com/Comfy-Org/ComfyUI/tree/v0.49.0)，在 `data/engine/` 安装独立的 Python 环境。安装期间可以继续编辑，无需大模型密钥。

**macOS 桌面版**　在安装 Xcode 命令行工具和 uv 后，运行 `npm run desktop:build` 生成 `desktop/dist/ComfyUI-Agent.app`。独立启动时数据保存在应用支持目录，按 ⌘D 打开。已启动本机工作台时，应用会复用正在运行的服务。

新建对话，依次发送以下三条消息。

| 发送内容 | 画布变化 |
| --- | --- |
| `一列红色小火车穿过开满野花的山丘` | 搭建出包含 7 个节点的文生图工作流。 |
| `改成 768×1024 竖图，32 步` | 画幅变为竖版，K 采样器改为 32 步，种子保持不变。 |
| `/check` | Agent 检查连线并报告问题，当前工作流保持不变。 |

## 创作示例

以下是[官网预览](website/preview.webp)中的三个场景。接入大模型后，可以试着用这样的指令继续修改。

<table>
<tr>
<td width="33%" valign="top"><img src="website/public/assets/echo.webp" width="100%" alt="霓虹灯下的银发飞行员"><br><strong>人像</strong><br>保留种子，把人物脸上的光线调柔和一些。</td>
<td width="33%" valign="top"><img src="website/public/assets/dusk.webp" width="100%" alt="旅人站在山巅望向落日"><br><strong>风景</strong><br>改成宽银幕构图，保留原来的提示词。</td>
<td width="33%" valign="top"><img src="website/public/assets/tide.webp" width="100%" alt="深海中的紫色发光水母"><br><strong>微距</strong><br>压暗海水，保留水母的紫色辉光。</td>
</tr>
</table>

### 在工作台中创作

- **从已有作品开始**　用输入框内的文件图标导入 ComfyUI API 工作流。引擎就绪后，也可以上传原图进行图生图创作。
- **修改指定节点**　切换到[工作流画布](web/screenshots/canvas.png)，选中 K 采样器，点击「交给 Agent 修改」。输入框会自动填入节点编号和当前步数，改好数字即可发送。
- **运行前排错**　点击「诊断」开启只读检查。引擎就绪后，还能核对已安装的节点、必填输入、端口类型和可用模型。
- **从作品找回工作流**　工作台和内嵌原生画布的任务都能在「任务队列」中跟踪。在「作品库」点击版本号，可检查当时的节点和参数，或将旧版另存为新版本。

## 连接服务

在项目根目录创建 `.env`，也可以复制 `.env.example`。按需配置后重启工作台。

- **图片生成**　将自行准备的兼容模型放入 `data/comfyui/models/checkpoints/`，刷新后在加载器节点中选择。可用 `COMFY_DEVICE=cpu` 强制使用 CPU。
- **自然语言编辑**　配置 `LLM_BASE_URL`、`LLM_MODEL` 和 `LLM_API_KEY`，接入兼容 OpenAI 接口、支持流式输出和工具调用的模型。Agent 可以检索自定义节点、修改输入参数和调整连线。
- **原生编辑器**　本地引擎就绪后默认打开原生画布。Agent 的节点修改和连线会自动同步。手动编辑后，点击「读取到 Agent」保存为新版本。
- **本地资源**　将 `.safetensors`、单文件 `.py` 节点或含 `__init__.py` 的插件目录放入 `data/comfyui/inbox/`，在「模型与节点 → 待安装」中扫描并安装。仅启用信任的代码。插件依赖需自行安装，变更后重启引擎。
- **可选模式**　设置 `COMFY_MODE=editor` 可跳过安装，仅使用编辑功能。已有服务可直接设置 `COMFY_URL`。需要同步外部画布时，将 [agent_bridge](comfyui/agent_bridge) 复制到外部服务的 `custom_nodes/` 目录后重启。

## 常见问题

<details>
<summary><strong>没有下载模型权重，能测试出图吗？</strong></summary>

可以。引擎就绪后，在新对话中发送 `/demo` 并确认运行。这个双节点工作流会生成一张纯色图片，可用来检查任务队列和图片回传。

</details>

<details>
<summary><strong>支持导入哪种工作流文件？</strong></summary>

请在 ComfyUI 中导出 **API 格式 JSON**，并保留原始编辑器文件中的分组、注释和布局。工作台也支持导出修改后的 API 工作流。

</details>

<details>
<summary><strong>对话、工作流和图片保存在哪里？</strong></summary>

工作台将对话、工作流版本和任务记录保存在 SQLite 中。上传的图片和生成结果由 ComfyUI 保存。启用大模型后，服务商会收到相关对话和工具返回的结果，其中可能包含工作流数据。

</details>
