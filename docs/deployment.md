# 部署教程

官方多架构镜像（`linux/amd64`、`linux/arm64`）：`ghcr.io/miku-n/orbit:latest`。单二进制无 CGO 与外部数据库依赖，运行内存约 10–25 MB。

---

## 方式对比

| 方式 | 适用场景 | 真实 IP 路由 | 宿主机监控 |
| :--- | :--- | :---: | :---: |
| **Docker Compose（`host`，推荐）** | Linux / NAS / 软路由 | 支持 | 完整 |
| **Docker Compose（桥接）** | macOS / Windows / 端口映射 | 需反代 | 容器视角 |
| **单文件二进制** | 无 Docker 环境 | 支持 | 完整 |
| **源码编译** | 自行定制 | 支持 | 完整 |

---

## 方式 1：Docker Compose 生产编排（推荐）

```bash
mkdir -p /opt/orbit/data && cd /opt/orbit
curl -fsSLO https://raw.githubusercontent.com/MIKU-N/Orbit/main/docker-compose.prod.yml
docker compose -f docker-compose.prod.yml up -d
```

- `network_mode: host` + `pid: host`（[`docker-compose.prod.yml`](../docker-compose.prod.yml)）：避免 NAT 改写客户端 IP，准确采集宿主机网卡、进程数与 `/etc/os-release`。
- **安全建议**：无需且请勿挂载 `/var/run/docker.sock` 或启用 `privileged`。

同目录新建 `.env` 覆盖默认配置：

```dotenv
ORBIT_ADDR=:18080
ORBIT_DATA_PATH=/opt/orbit/data
ORBIT_TRUST_PROXY=false
ORBIT_WAN_HOSTS=orbit.example.com
ORBIT_LAN_MAX_MB=0
ORBIT_TS_MAX_MB=2048
ORBIT_WAN_MAX_MB=100
ORBIT_MAX_STORAGE_MB=20480
ORBIT_MAX_CLIPS=200
```

监控额外数据盘只需在 `volumes` 追加只读挂载：`- /mnt/storage:/mnt/storage:ro`。

---

## 方式 2：Docker Compose 桥接模式

```yaml
services:
  orbit:
    image: ghcr.io/miku-n/orbit:latest
    container_name: orbit
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
    environment:
      - TZ=Asia/Shanghai
      - ORBIT_ADDR=:8080
      - ORBIT_DATA_DIR=/app/data
      - ORBIT_LAN_MAX_MB=0
      - ORBIT_TS_MAX_MB=2048
      - ORBIT_WAN_MAX_MB=100
      - ORBIT_MAX_STORAGE_MB=20480
      - ORBIT_MAX_CLIPS=200
```

```bash
docker compose up -d
```

---

## 方式 3：`docker run`

```bash
docker run -d \
  --name orbit \
  --restart unless-stopped \
  --network host \
  --pid host \
  -v /opt/orbit/data:/app/data \
  -v /etc/os-release:/etc/os-release:ro \
  -e TZ=Asia/Shanghai \
  -e ORBIT_ADDR=:8080 \
  -e ORBIT_TRUST_PROXY=false \
  -e ORBIT_MAX_CLIPS=200 \
  ghcr.io/miku-n/orbit:latest
```

---

## 方式 4：单文件二进制

从 [GitHub Releases](https://github.com/MIKU-N/Orbit/releases/latest) 下载对应平台文件：

```bash
chmod +x orbit-v0.3.1-linux-amd64
ORBIT_ADDR=:8080 ORBIT_DATA_DIR=./data ./orbit-v0.3.1-linux-amd64
```

---

## 方式 5：源码编译

依赖：**Go 1.27+**、**Node.js 26+**。

```bash
git clone https://github.com/MIKU-N/Orbit.git
cd Orbit
make build
./bin/orbit
```

源码构建镜像：`docker compose up -d --build`（[`docker-compose.yml`](../docker-compose.yml)）。

---

## 环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `ORBIT_ADDR` | `:8080` | 监听地址与端口（兼容 `ORBIT_PORT`） |
| `ORBIT_DATA_DIR` | `./data`（容器 `/app/data`） | 数据、数据库与外部插件目录 |
| `ORBIT_JWT_SECRET` | 自动生成 | JWT 密钥（留空存至 `ORBIT_DATA_DIR/.jwt_secret`） |
| `ORBIT_LAN_MAX_MB` | `0`（不限） | 局域网单文件上限（MB），`0` 不限 |
| `ORBIT_TS_MAX_MB` | `2048` | Tailscale 单文件上限（MB），`0` 不限 |
| `ORBIT_WAN_MAX_MB` | `100` | 外网单文件上限（MB），`0` 不限 |
| `ORBIT_MAX_STORAGE_MB` | `20480` | 暂存箱总容量上限（MB），`0` 不限 |
| `ORBIT_MAX_CLIPS` | `200` | 剪贴板条数上限（置顶豁免；`0` 不限） |
| `ORBIT_TRUST_PROXY` | `true`（`prod` 默认 `false`） | 是否信任反代内网头部；外网公网 IP 降级与 Tailscale 反代中转均自动识别 |
| `ORBIT_WAN_HOSTS` | 空 | 公网反代域名（逗号分隔，支持 `*.example.com`），匹配强制按 `wan` 限额 |
| `ORBIT_TS_HOSTS` | 空 | 自定义直连 Tailscale 域名白名单（逗号分隔，仅用于非反代 Split-DNS 场景） |
| `ORBIT_SITE_NAME` / `ORBIT_SITE_LOGO` | 空 | 默认自定义网站名称与 Logo URL（优先级低于网页端「设置中心 → 外观定制 → 站点品牌」配置） |
| `ORBIT_ADMIN_USER` / `ORBIT_ADMIN_PASS` | 空 | 无用户时自动初始化管理员 |
| `TZ` | `Asia/Shanghai` | 时区 |

---

## 反代与 HTTPS

- **Tailscale + 公网反代**：转发 `X-Forwarded-For`、`X-Real-IP`、`X-Forwarded-Proto` 与 WebSocket `Upgrade/Connection`，开启 `ORBIT_TRUST_PROXY=true` 并配置 `ORBIT_WAN_HOSTS`。示例：[`deploy/Caddyfile.example`](../deploy/Caddyfile.example)、[`deploy/nginx.conf.example`](../deploy/nginx.conf.example)。
- **内网一键复制**：`navigator.clipboard` 仅在 `https://` 或 `localhost` 可写入，高频使用建议配置内网 HTTPS。

---

## 升级与备份

```bash
# 平滑升级（自动迁移数据库）
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d

# 备份（WAL 模式建议停机后打包）
docker compose -f docker-compose.prod.yml stop
tar -czf orbit-backup-$(date +%Y%m%d).tar.gz data/
docker compose -f docker-compose.prod.yml start
```
