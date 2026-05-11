总是用中文回复

# Chat

ChatGPT 风格的聊天 / 生图应用，前端是 React + Vite + TypeScript，后端是 Koa2 + TypeScript。

项目目标是通过第三方 OpenAI 兼容中转服务调用 GPT Image 2（`gpt-image-2`）生成或编辑图片。API Key 只放在后端环境变量里，浏览器前端不保存密钥。

## 启动

```bash
npm install
npm run dev
```

`npm run dev` 会同时启动：

- 后端 Koa 服务：`http://localhost:3001`
- 前端 Vite 服务：通常是 `http://localhost:5173`

前端开发环境会把 `/api` 代理到后端 Koa 服务。

## 环境变量

在项目根目录配置 `.env.local`，或直接配置环境变量：

```bash
OPENAI_BASE_URL=https://bmai.kun8.vip/v1
OPENAI_API_KEY=sk-...
PORT=3001
```

注意：

- `OPENAI_BASE_URL` 是 OpenAI SDK 的 baseURL，通常需要包含 `/v1`
- `OPENAI_API_KEY` 是第三方中转服务提供的 Key
- 旧的 `VITE_API_KEY` / `VITE_API_BASE_URL` 仅作为兼容兜底，不推荐继续使用

## 项目结构

```
frontend/
  src/
    App.tsx              # 根组件，管理全局状态
    types.ts             # ModelId / Message / Conversation 接口
    api.ts               # 调用后端 /api，不接触第三方 Key
    index.css            # 全部样式
    components/
      Sidebar.tsx
      ChatArea.tsx
      ChatInput.tsx
      MessageBubble.tsx
      ApiSettings.tsx    # 提示 API 已迁移到后端配置
  vite.config.ts         # /api 代理到 http://localhost:3001

backend/
  src/index.ts           # Koa 服务，使用 openai SDK 调第三方中转
  tsconfig.json
  package.json
```

## API 调用约定

前端只调用自己的后端：

- `POST /api/chat/stream`：聊天文本输出（路径沿用旧名，后端实际用 Responses API）
- `POST /api/images/generate`：图片生成或编辑
- `GET /api/health`：健康检查
- `GET /api/config`：查看后端实际 baseURL 和 key 是否已加载，不返回密钥
- `POST /api/debug/sdk-responses` / `POST /api/debug/fetch-responses`：对比 SDK 与原生 fetch 调 Responses API
- `POST /api/debug/sdk-chat` / `POST /api/debug/fetch-chat`：对比 SDK 与原生 fetch 调 Chat Completions API

后端调用 OpenAI 兼容接口：

- 文本 / 多模态聊天使用 `openai.responses.create({ model, input })`
- 没有参考图时使用 `openai.images.generate({ model: "gpt-image-2", prompt })`
- 有参考图时使用 `openai.images.edit({ model: "gpt-image-2", prompt, image })`
- GPT Image 2 默认返回 `b64_json`，不要额外传旧的 `response_format`
- 后端会用 `console.log` 输出 SDK 原始返回，方便调试中转响应
- SDK client 设置了 `maxRetries: 0`，避免调试时被默认重试干扰判断

## 主题与样式

- 主色以 CSS 变量为准：`--accent`（蓝）和 `--orange`（橙）
- 深色/浅色通过 `data-theme="light"` 切换 `html` 元素，CSS 变量自动响应
- 默认浅色主题，切换按钮在聊天区右上角
- **不要**在交互元素上使用渐变，统一用纯色 `var(--accent)`

## 布局要点

- 消息列表与输入框同宽：`.message-list` 和 `.chat-input-area` 都用 `padding: 0 24px`，内部容器 `max-width: 900px; margin: 0 auto`
- 消息行两端头像需与输入框左右边缘对齐：`.message-row` 不加额外横向 padding，`.message-row.user` 不设 `max-width` 或 `align-self`
- Sidebar 收起宽度 56px，展开 256px，CSS transition 动画
- 收起时对话列表折叠为单个图标，hover 弹出 flyout 面板
- 收起时展开按钮用 `position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)` 实现居中

## 交互要点

- 没有会话时首次发送会自动创建新会话
- 发送过程中禁用输入区，并显示 typing 状态
- 对话标题默认取用户首条消息前 20 个字符，也支持双击重命名
- 输入区支持多图上传；图片会由后端转换后提交给 OpenAI SDK
- API Key 不进入前端 bundle，也不写入 localStorage

## Markdown 渲染

`MessageBubble.tsx` 内置轻量渲染，支持：代码块（含语言标签）、表格、`# ## ###` 标题、无序/有序列表、`**bold**`、`*italic*`、`` `inline code` ``。不引入任何外部 Markdown 库。
