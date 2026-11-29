# 快速开始

## 1. 一键启动

```bash
mkdir -p /opt/orbit/data && cd /opt/orbit
curl -fsSLO https://raw.githubusercontent.com/MIKU-N/Orbit/main/docker-compose.prod.yml
docker compose -f docker-compose.prod.yml up -d
```

> macOS / Windows 或端口映射场景见 [部署教程 · 桥接模式](./deployment.md#方式-2docker-compose-桥接模式)。

---

## 2. 初始化

1. 访问 `http://<服务器IP>:8080`，按引导创建管理员账号（密码 ≥ 6 位）。
2. 无界面初始化可通过环境变量 `ORBIT_ADMIN_USER` 与 `ORBIT_ADMIN_PASS` 预设。

---

## 3. 从 Sun-Panel 迁移

1. 在 Sun-Panel 导出配置 JSON。
2. 进入 **设置 → 导航书签 → 导入书签**，选择 **Sun-Panel JSON** 导入（自动保留分组、内/外网与 TS 地址、图标和底色；同页支持浏览器 HTML 导入）。

---

## 4. 核心功能

- **极简导航（Core）**：`LAN / Tailscale / WAN` 自动路由，卡片/图标双视图、拖拽排序与批量操作。
- **统一搜索（Core）**：支持设置默认搜索引擎与前缀快捷切换（`g `、`b `、`gh `、`bl `、`s `），支持站内书签/剪贴板/文件实时检索。
- **跨端剪贴板（Core）**：WebSocket 同步、`Ctrl+V` 截图、定向推送、取件码；默认保留 **200 条**（`ORBIT_MAX_CLIPS`），置顶条目默认置顶且不参与上限/过期清理（滚动上限 = 总上限 - 置顶数）。
  ```bash
  curl -X POST https://orbit.example.com/api/clips \
    -H "Authorization: Bearer orb_你的Token" \
    -H "Content-Type: application/json" \
    -d '{"content":"来自终端的文本"}'
  ```
- **极速快传（Core）**：4 通道 WebRTC P2P 直传、4 路并行分片暂存箱（局域网单文件默认不限）与 6 位阅后即焚取件码（`/s/XXXXXX`）。
- **只读监控（Core）**：展示 CPU、内存、Swap、多盘挂载点、温度与网速，不做宿主机控制。
- **社区插件（Community）**：含带 `Official` 标识的时钟、天气、一言及外部 `.zip` / JSON 扩展；在 **设置 → 组件中心** 统一管理，除 Core 外均支持卸载（`Official` 扩展卸载后可随时重装）。
- **自由布局与多账号**：桌面端自由拖拽/缩放卡片；支持子账号与按模块细粒度共享。

---

## 5. 快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `/` | 聚焦搜索框 |
| `C` | 开关剪贴板 |
| `F` | 开关快传 |
| `Ctrl / Cmd + Enter` | 发送剪贴板内容 |
| `Esc` | 关闭抽屉或弹窗 |
