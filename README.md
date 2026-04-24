# Dots and Boxes (Vue + Cloudflare DO)

## 目录

- `DotsandBoxes/`：前端（Vue + Vite）
- `DotsandBoxes-server/`：后端（Cloudflare Worker + Durable Object + 原生 WebSocket）

## 功能清单

- 创建房间 / 加入房间
- 棋盘规格支持 `mn` 或 `m*n`，如 `46`、`4*6`
- 2 人实时同步（原生 WebSocket）
- 合法性校验（非法边、重复边、非本人回合）
- 方格归属与得分
- 对局结束与胜负判定
- 玩家断开提示
- 房间状态与逻辑由 Durable Object 维护并广播

## 本地运行

### 1) 启动后端

```powershell
cd DotsandBoxes-server
npm install
npm run dev
```

默认监听在 `http://127.0.0.1:8787`。

### 2) 启动前端

```powershell
cd ../DotsandBoxes
npm install
npm run dev
```

默认前端开发地址：`http://127.0.0.1:5173`。

Vite 已配置代理：
- `/api` -> `http://127.0.0.1:8787`
- `/ws` -> `ws://127.0.0.1:8787`

## Cloudflare 部署建议

- 后端：使用 `wrangler deploy` 部署 `DotsandBoxes-server`。
- 前端：可部署到 Cloudflare Pages（构建命令 `npm run build`，输出目录 `dist`）。
- 生产环境前端通过 `VITE_API_BASE` 指向 Worker 域名，例如：
  - `https://your-worker.your-subdomain.workers.dev`

## 协议说明

### HTTP

- `POST /api/room/create`
  - body: `{ "board": "46" }`
- `POST /api/room/join`
  - body: `{ "roomId": "ABC123" }`

### WebSocket

- `GET /ws?roomId=ABC123&token=...`
- 客户端发消息：
  - `{ "type": "claim_edge", "edgeId": "h-0-0" }`
- 服务端推送：
  - `state`：全量状态同步
  - `error`：非法操作提示
  - `info`：系统提示
  - `player_status`：玩家在线状态变化

## 边编码规则

- 水平边：`h-r-c`
  - `r` 范围 `0..rows`
  - `c` 范围 `0..cols-1`
- 垂直边：`v-r-c`
  - `r` 范围 `0..rows-1`
  - `c` 范围 `0..cols`
