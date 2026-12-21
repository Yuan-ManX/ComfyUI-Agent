<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo.svg">
  <img src="docs/brand/graphite.svg" width="92" height="92" alt="ComfyUI-Agent">
</picture>

# ComfyUI-Agent

**用对话搭建和修改 ComfyUI 工作流，在原生画布上查看每一处变化。**

Agent 沿连线找出受影响的输出。你选定要运行的分支，内置引擎在本机出图。

<sub><a href="README.md">English</a>　·　<strong>简体中文</strong>　·　<a href="#快速开始">快速开始</a></sub>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="web/screenshots/studio.webp">
  <img src="web/screenshots/workflow.webp" width="100%" alt="在画布上选中 K 采样器，在对话中把采样步数从 30 改为 40">
</picture>

</div>

## 快速开始

准备 **Node.js 22.19+**、**npm 10+**，以及 **uv** 或 **Python 3.11**。在项目根目录运行以下命令。

```sh
npm ci
npm start
```

打开[创作工作台](http://localhost:6100)。界面默认使用英文，点击顶栏的 **EN** 可切换为简体中文、日语、韩语或西班牙语，浏览器会记住你的选择。

首次启动会自动安装引擎依赖和编辑器。引擎就绪后，依次发送 `/demo` 和 `/run`，点击「确认提交」即可生成一张纯色图，无需下载模型或配置 API 密钥。

## 只跑新增的分支

在同一段对话中继续。即使还没安装出图模型，也能预览改动、核对运行范围。

| 发给 Agent | 工作台中的变化 |
| --- | --- |
| `/new 晨光中的红色列车` | 画布上出现 7 个节点，采样器 `#5` 的结果由 `#7` 保存。 |
| `对照 40 步` | 点击「创建对照分支」。新采样器沿用原提示词和种子，原分支保持不变。 |
| `哪些输出有变化？` | 与上一版相比，`#7` 没有变化，`#10` 是新增输出。 |
| `只跑改动的分支` | 确认窗口只选中 `#10`。核对节点后再提交。 |

也可以发送 `比较 #5 20、30、40 步`，一次预览 2–6 组步数、CFG 或种子。每次只改变一项参数，原值复用已有输出节点。保存后可单独勾选要运行的分支。

要给其中一张图换场景，可以右键输出节点选择「Agent · 分支提示词」，或输入 `只改输出 #10 的提示词：雨夜车站`。工作台会标出需要拆开的共享节点。保存为新版本后，确认窗口只选中这一路输出。

**编辑连线**　在 `/demo` 工作流中输入「在节点 2 的 images 前插入 ImageInvert」，就能在保存前反转图像颜色，其他分支保持原样。遇到断线时，输入 `/repair` 核对来源和受影响的输出。保存修复会创建新版本，运行仍需确认。

## 模型配置

- **生成列车图**　将兼容的模型放入 `data/comfyui/models/checkpoints/`。发送 `/run 10` 重新打开确认窗口，按提示选择模型，校验通过后确认提交。
- **大模型（可选）**　把 [`.env.example`](.env.example) 复制为 `.env`，填写 `LLM_BASE_URL`、`LLM_MODEL` 和 `LLM_API_KEY` 后重启。请选择兼容 OpenAI 接口、支持流式输出和工具调用的模型。服务商会收到相关对话和工具结果，其中可能包含工作流数据。

独立社区项目，与 Comfy Org 无隶属关系。[GPLv3 许可](LICENSE) · [引擎改动与第三方声明](comfyui/core/NOTICE.md)
