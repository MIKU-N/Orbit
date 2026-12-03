# 开发教程

## 1. 技术栈

| 层级 | 技术选型 |
| :--- | :--- |
| **后端** | Go 1.27（`net/http`、`embed.FS`、无 CGO 静态编译） |
| **存储** | SQLite（纯 Go `modernc.org/sqlite`，WAL 模式、用户隔离 KV） |
| **通信与安全** | `gorilla/websocket`、`golang.org/x/crypto`（bcrypt）、JWT、4 通道 WebRTC P2P |
| **前端** | React 19、TypeScript 7、Vite 8（Rolldown）、Tailwind CSS 4、Lucide React |
| **容器** | `node:26-alpine` → `golang:1.27-alpine` → `alpine:3.24` 多架构构建 |

---

## 2. 安全原则

- **不做宿主机控制**：不提供 Docker 管理、服务启停、Shell 执行等能力，不依赖 `docker.sock`。
- **只读遥测**：节点监控仅只读采集 `/proc`、`/sys` 与 `/etc/os-release`，无外部子进程调用。
- **本地优先**：核心前端资源全量本地自托管，内置拦截高危投毒 CDN（BootCDN / Staticfile）。
- **权限隔离**：外部插件须显式声明 `kv` / `http:proxy` 权限，`secret` 配置对非管理员自动脱敏，禁止覆盖内置插件 ID。

---

## 3. 插件架构与分级

插件分为两类，本质统一的扩展机制如下：
- **Core（`tier: "core"`）**：5 个内置核心能力（导航、搜索、监控、剪贴板、快传），支持启停与策略配置，**不可卸载**。
- **Community（`tier: "community"`）**：全部非核心扩展（如数字时钟、实时天气、每日一言、施王智慧房东等），独立托管于社区插件市场仓库 [`MIKU-N/Orbit-Plugins`](https://github.com/MIKU-N/Orbit-Plugins)，支持在 **设置 → 插件扩展 → 插件市场** 一键安装、SHA-256 校验、无损升级、更新日志与卸载，同时也支持在 **设置 → 插件扩展 → 已安装组件** 通过 `.zip` / JSON 本地热安装（`iframe` / `ESM`）。

```mermaid
flowchart TB
    subgraph Client["前端 SPA (React 19 + TypeScript 7 + Vite 8 + Tailwind CSS 4)"]
        WebHub["Frontend Hub (web/src/core)"]
        WebSDK["Plugin SDK (web/src/sdk)"]
        WebPlugins["Core & Official-badged (web/src/plugins/*) / External Community (iframe / ESM)"]
        WebHub --> WebSDK --> WebPlugins
    end

    subgraph Server["后端单二进制 (Go 1.27 + Pure-Go SQLite)"]
        KernelHub["Backend Hub / Kernel (internal/kernel)"]
        PluginAPI["Plugin Contract (internal/plugin)"]
        GoPlugins["Core & Official Go 插件 (internal/plugins/*)"]
        ExtPlugins["External Community 插件 (data/plugins/*)"]
        KernelHub --> PluginAPI
        PluginAPI --> GoPlugins
        PluginAPI --> ExtPlugins
    end

    WebHub <-->|"HTTP / Chunk PUT / WebSocket / WebRTC Signaling"| KernelHub
```

### 目录结构

```text
Orbit/
├── cmd/orbit/         # 入口与内置插件装配
├── docs/              # 项目文档
├── deploy/            # Nginx / Caddy 反代示例
├── internal/
│   ├── auth/          # 密码哈希、JWT 与三网识别
│   ├── config/        # 环境变量与版本号
│   ├── db/            # SQLite 初始化与自动迁移
│   ├── kernel/        # Hub：路由守卫、认证、WSHub、KV、插件与代理
│   ├── plugin/        # Plugin / Host / Manifest 契约
│   ├── plugins/       # Core 与 Official 后端插件
│   └── webui/         # embed.FS 前端产物
└── web/src/
    ├── api/           # API 与并行分片上传客户端
    ├── core/          # 顶栏、自由布局、抽屉、弹窗、文件管理、组件中心
    ├── lib/           # 动效、字体、CDN、壁纸、WebRTC
    ├── sdk/           # 前端插件 SDK 与注册表
    └── plugins/       # Core 与 Official 前端插件
```

---

## 4. 本地开发

环境要求：**Go 1.27+**、**Node.js 26+**。

```bash
go run ./cmd/orbit                # 终端 1：后端（:8080）
cd web && npm install && npm run dev  # 终端 2：前端热重载（代理 /api 至 :8080）
```

测试与构建：

```bash
make test                         # 运行全部 Go 测试
cd web && npm run build           # 类型检查 + Vite 构建
make build                        # 编译静态二进制 bin/orbit
```

---

## 5. 开发社区插件（`.zip` 热安装）

打包 `manifest.json` + 入口文件（`widget.html` 或 `widget.mjs`）为 `.zip`，在 **设置 → 插件扩展 → 已安装组件** 上传即可生效。

```json
{
  "id": "community.hello",
  "name": "示例微件",
  "version": "1.0.0",
  "description": "样式托管、隔离 KV 与内网代理示例",
  "icon": "sparkles",
  "tier": "community",
  "defaultEnabled": true,
  "access": {
    "minRole": "user",
    "allowPublic": true,
    "guest": { "mode": "hidden" },
    "permissions": ["kv", "http:proxy"]
  },
  "style": { "managed": true, "supportsCardless": true },
  "contributes": {
    "widgets": [
      {
        "id": "main",
        "label": "示例",
        "minW": 240,
        "defaultW": 320,
        "resizable": true,
        "defaultVisible": true,
        "detail": {
          "enabled": true,
          "title": "示例详情大卡片",
          "subtitle": "点击桌面卡片后弹出居中大卡片展示更多信息",
          "size": "lg",
          "trigger": "both"
        }
      }
    ],
    "settings": {
      "tabId": "hello",
      "label": "示例设置",
      "icon": "sparkles",
      "group": "plugins"
    }
  },
  "external": {
    "entry": "widget.html",
    "renderMode": "iframe",
    "settingsEntry": "settings.html",
    "configFields": [
      { "key": "target_url", "label": "接口地址", "type": "url" },
      { "key": "api_key", "label": "API 密钥", "type": "password", "secret": true }
    ],
    "httpProxy": {
      "status": {
        "method": "GET",
        "url": "{{target_url}}",
        "headers": { "Authorization": "Bearer {{api_key}}" },
        "timeoutMs": 5000
      }
    }
  }
}
```

- **官方统一插件 SDK（推荐直接引用，禁止插件自行重复实现追光/倾斜动画）**：
  - `iframe` 插件直接在 `<head>` 中引入：
    ```html
    <link rel="stylesheet" href="/api/sdk/orbit-plugin.css" />
    <script src="/api/sdk/orbit-plugin.js"></script>
    ```
    宿主 `ExternalWidgetHost` 自动接管外层卡片的 3D 微倾与圆形追光（跨 `iframe` 边界无缝同步，并实时跟随「全局动画效果」与「3D 追光动效」开关）；若插件内部包含子卡片，直接添加 `.orbit-motion-card` 类或调用 `OrbitPluginSDK.bindCard(el)` 即可复用与宿主完全一致的追光动效。`window.OrbitPluginSDK` 同时提供 `ready()`、`onTheme(cb)`、`onKvChange(cb)`、`proxy(route, opts)`、`kv.get/set/delete`、`toast(msg, warn)`、`observeHeight(el)`，以及大卡片视图 API：`getView()`、`isDetail()`、`getDetailPayload()`、`openDetail(opts)`、`closeDetail()`、`configureDetail(opts)`。
  - **桌面卡片弹出大卡片详情（显式声明启用）**：
    - 在 `contributes.widgets[].detail` 中声明 `enabled: true`（可选字段：`title`、`subtitle`、`entry` 指定独立 `detail.html`/`detail.mjs` 或默认复用入口并以 `view=detail` 渲染、`size`: `"sm" | "md" | "lg" | "xl"`、`trigger`: `"both" | "click" | "button" | "manual"`）。
    - 单入口插件可直接使用 SDK 内置样式类 `.orbit-card-only` / `.orbit-detail-only` 或 `OrbitPluginSDK.isDetail()`（ESM 为 `ctx.isDetail`）区分桌面小卡片与居中大卡片内容；在卡片或大卡片中写入 KV 时，宿主自动通过 `onKvChange` 同步另一端状态。
    - 也可不写静态 `detail` 字段，直接由插件在运行时通过 `OrbitPluginSDK.configureDetail({ enabled: true, ... })` 或 `OrbitPluginSDK.openDetail({ title, subtitle, size, payload })` 主动唤起居中大卡片。
  - **设置中心二级菜单注册**：
    - 插件可在 `contributes.settings` 中通过 `group`（`"appearance" | "workspace" | "plugins" | "system"` 或自定义分组 + `groupLabel` / `groupIcon`）挂载为对应一级分类下的二级菜单项，或声明 `children: [{ id, label, icon?, sectionId?, searchKeywords? }]` 直接注册带二级子菜单的一级分类。
    - 外部插件可配置 `external.settingsEntry` 提供独立设置页面，宿主会注入 `view=settings` 及当前 `subTab`。
  - **原生 `ESM`（`widget.mjs`）**：导出 `mount(el, ctx)`，可选返回清理函数或导出 `unmount(el)`；`ctx` 提供 `theme`、`cardless`、`animations`、`spotlight`、`view`、`isDetail`、`detailPayload`、`openDetail`、`closeDetail`、`configureDetail`、`onKvChange`、`vars`、`onThemeChange`、`motion.bindCard(el)`（为内部子卡片绑定与宿主统一的追光动效）、`zone`、`config`、`toast`、`proxy`、`kv`。
  - **声明式代理 `httpProxy` 模板能力**：`url`、`headers`、`body` 均支持从插件配置、用户 KV 与请求 query 参数按 `{{key}}` 注入，支持回退链 `{{a|b}}` 与服务端变换（`{{trim:key}}`、`{{word:key}}`、`{{url:key}}`、`{{md5:key}}`、`{{MD5:key}}`、`{{sha256:key}}`、`{{base64:key}}`，支持链式如 `{{md5:word:password}}`）。`secret: true` 字段仅在服务端展开，永不下发至 `iframe` 或非管理员客户端。
  - **底层 `iframe` 桥接协议（`postMessage`）**：`orbit:ready`（获取 `orbit:theme` 变量、非敏感 `config`、`view`/`detailPayload` 与动效开关）、`orbit:detail:open` / `orbit:detail:close` / `orbit:detail:config`、`orbit:kv:changed`、`orbit:pointer`（`{ action: 'move' | 'leave', x?, y? }`，由 `orbit-plugin.js` 自动上报）、`orbit:resize`（`{ height }`）、`orbit:toast`（`{ msg, warn? }`）、`orbit:proxy`（`{ reqId, route, method?, query?, body? }`）、`orbit:kv:get|set|delete`。

> 可在 **设置 → 插件扩展 → 已安装组件** 安装「示例组件」查看完整大卡片与 SDK 参考源码。

---

## 6. 开发原生 Go + React 插件

1. **后端**：在 `internal/plugins/<name>/` 实现 [`internal/plugin/host.go`](../internal/plugin/host.go) 的 `Plugin` 接口，并在 [`cmd/orbit/main.go`](../cmd/orbit/main.go) 注册（设为 `Tier: "community", Source: "official"` 即可作为带 `Official` 标识的插件支持卸载与重装）。
2. **前端**：在 `web/src/plugins/<name>/index.tsx` 导出 `OrbitPlugin` 并在 [`web/src/plugins/index.ts`](../web/src/plugins/index.ts) 注册。
