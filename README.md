<div align="center">
  <img src="./assets/logo.png" alt="Orbit · 星轨 Logo" width="128" height="128" />
  <h1>Orbit · 星轨</h1>
  <p><strong>美观 · 轻量 · 快速 · 开箱即用的个人起始页</strong></p>
  <p>基于 <strong>Hub + Plugin</strong> 微内核架构，集成三网智能导航、聚合搜索、只读监控、跨端剪贴板与局域网快传</p>

  <p>
    <a href="https://github.com/MIKU-N/Orbit/releases/latest">
      <img src="https://img.shields.io/github/v/release/MIKU-N/Orbit?color=6366f1&label=Release" alt="Latest Release" />
    </a>
    <a href="https://github.com/MIKU-N/Orbit/actions/workflows/docker.yml">
      <img src="https://github.com/MIKU-N/Orbit/actions/workflows/docker.yml/badge.svg" alt="Build and Push Docker Image" />
    </a>
    <a href="https://github.com/MIKU-N/Orbit/pkgs/container/orbit">
      <img src="https://img.shields.io/badge/GHCR-amd64%20%7C%20arm64-3b82f6?logo=docker&logoColor=white" alt="GHCR Multi-Arch" />
    </a>
    <img src="https://img.shields.io/badge/Go-1.27+-00ADD8?logo=go&logoColor=white" alt="Go 1.27+" />
    <img src="https://img.shields.io/badge/Node.js-26+-339933?logo=nodedotjs&logoColor=white" alt="Node.js 26+" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-Apache--2.0-34d399" alt="Apache-2.0 License" />
    </a>
  </p>

  <p>
    <a href="./docs/quick-start.md">快速开始</a> ·
    <a href="./docs/deployment.md">部署教程</a> ·
    <a href="./docs/development.md">开发教程</a> ·
    <a href="https://github.com/MIKU-N/Orbit/wiki">GitHub Wiki</a>
  </p>
</div>

---

## 界面预览

<p align="center">
  <img src="./assets/demo-desktop.png" alt="Orbit PC 端日夜模式界面预览" width="100%" />
</p>
<p align="center">
  <img src="./assets/demo-mobile.png" alt="Orbit 移动端自适应与快传抽屉预览" width="100%" />
</p>

---

## 项目由来

受到 [hslr-s/sun-panel](https://github.com/hslr-s/sun-panel) 启发。因其在 `1.4.0` 后对免费版增加了限制，且部分设计不符合个人需求，故另起炉灶重新构建。支持导入 **Sun-Panel 导出的配置 JSON** 一键迁移。

---

## 核心特性

- **美观**：默认启用 **Bing 每日壁纸**（服务端本地缓存，离线平滑回退内置渐变预设），提供毛玻璃卡片 / 无卡片双风格、日夜切换动效、自由 2D 布局与移动端自适应。
- **轻量**：纯 Go 单一静态二进制内嵌 React SPA 与纯 Go SQLite，无 CGO、无外部数据库，内存约 **10–25 MB**。
- **快速**：前端默认本地自托管；书签按 `LAN / Tailscale / WAN` 自动路由；支持 4 通道 WebRTC P2P 与 4 路并行分片快传。
- **插件化与大卡片**：内置 **GitHub 插件市场**（[`MIKU-N/Orbit-Plugins`](https://github.com/MIKU-N/Orbit-Plugins)），支持 SHA-256 校验安装、更新检测、更新日志与批量更新；桌面插件卡片支持显式声明弹出居中大卡片展示更多信息与交互；设置中心采用左侧树形可折叠二级菜单并支持插件注册二级项。

---

## 安全边界

> **不提供对服务器自身的控制功能（如 Docker 管理、服务启停、宿主机终端等）。**

个人起始页常面向高频访问或公网反代，授予宿主机控制权或挂载 `docker.sock` 不够安全。Orbit 仅做只读遥测，坚持最小权限原则。

---

## 技术栈

| 模块 | 技术选型 |
| :--- | :--- |
| **后端** | Go 1.27、`net/http`、`embed.FS`、无 CGO 单二进制 |
| **存储** | SQLite（纯 Go `modernc.org/sqlite`，WAL 模式、用户隔离 KV） |
| **通信与安全** | `gorilla/websocket`、`golang.org/x/crypto`（bcrypt）、JWT、WebRTC P2P |
| **前端** | React 19、TypeScript 7、Vite 8（Rolldown）、Tailwind CSS 4、Lucide React |
| **容器** | `node:26-alpine` → `golang:1.27-alpine` → `alpine:3.24`，GHCR 多架构 |

---

## 插件分类

| 分类 | 卸载支持 | 插件 |
| :--- | :--- | :--- |
| **Core** | 不可卸载 | `orbit.bookmarks`（导航）、`orbit.search`（搜索）、`orbit.monitor`（只读监控，支持点击弹出遥测大卡片）、`orbit.clipboard`（剪贴板）、`orbit.transfer`（快传） |
| **Community** | 支持卸载 | 托管于插件市场 [`MIKU-N/Orbit-Plugins`](https://github.com/MIKU-N/Orbit-Plugins) 的社区扩展（时钟、天气、一言、施王智慧房东等），支持首次引导一键安装、市场在线升级与 `.zip` / JSON 本地热安装（`iframe` / `ESM`） |

---

## 快速体验

```bash
mkdir -p /opt/orbit/data && cd /opt/orbit
curl -fsSLO https://raw.githubusercontent.com/MIKU-N/Orbit/main/docker-compose.prod.yml
docker compose -f docker-compose.prod.yml up -d
```

访问 `http://<服务器IP>:8080` 按向导创建管理员即可使用。

---

## 文档

| 文档 | 说明 |
| :--- | :--- |
| [**快速开始**](./docs/quick-start.md) | 启动初始化、Sun-Panel JSON 迁移、核心功能与快捷键 |
| [**部署教程**](./docs/deployment.md) | Docker / 二进制 / 源码部署、环境变量、反代、备份升级 |
| [**开发教程**](./docs/development.md) | 技术栈、Hub + Plugin 架构、本地联调与插件开发 |

---

## 开源协议

[Apache License 2.0](./LICENSE)
