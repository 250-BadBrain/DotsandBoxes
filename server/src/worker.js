function getCorsHeaders(allowedOrigin) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin || "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
  };
}

function withCors(response, allowedOrigin = "*") {
  if (response.status === 101) {
    return response;
  }

  const headers = new Headers(response.headers);
  Object.entries(getCorsHeaders(allowedOrigin)).forEach(([key, value]) => headers.set(key, value));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function json(data, status = 200, allowedOrigin = "*") {
  return withCors(
    new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json"
      }
    }),
    allowedOrigin
  );
}

function isOriginAllowed(request, allowedOrigin) {
  if (!allowedOrigin) {
    return true;
  }

  const origin = request.headers.get("Origin");
  if (!origin) {
    return true;
  }

  return origin === allowedOrigin;
}

function randomCode(length = 6) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let output = "";
  const values = crypto.getRandomValues(new Uint8Array(length));
  for (let i = 0; i < length; i += 1) {
    output += chars[values[i] % chars.length];
  }
  return output;
}

function randomToken() {
  return crypto.randomUUID().replace(/-/g, "");
}

function parseBoardSpec(raw) {
  const text = String(raw || "").trim().toLowerCase().replace(/[^0-9x*]/g, "");
  const pair = text.match(/^(\d{1,2})[x*]?(\d{1,2})$/);
  if (!pair) {
    return null;
  }

  const rows = Number(pair[1]);
  const cols = Number(pair[2]);
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 2 || cols < 2 || rows > 12 || cols > 12) {
    return null;
  }

  return { rows, cols };
}

async function bodyJSON(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || "*";

    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }), allowedOrigin);
    }

    if (!isOriginAllowed(request, env.ALLOWED_ORIGIN)) {
      return json({ error: "Origin not allowed" }, 403, allowedOrigin);
    }

    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/api/room/create") {
      let roomId = "";
      let created = null;
      for (let i = 0; i < 5; i += 1) {
        roomId = randomCode(6);
        const id = env.ROOM.idFromName(roomId);
        const stub = env.ROOM.get(id);
        const response = await stub.fetch("https://room/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomId,
            hostToken: randomToken()
          })
        });

        if (response.ok) {
          created = await response.json();
          break;
        }
      }

      if (!created) {
        return json({ error: "创建房间失败，请重试" }, 500, allowedOrigin);
      }

      return json(created, 200, allowedOrigin);
    }

    if (request.method === "POST" && url.pathname === "/api/room/join") {
      const payload = await bodyJSON(request);
      const roomId = String(payload.roomId || "").trim().toUpperCase();
      if (!roomId) {
        return json({ error: "房间号不能为空" }, 400, allowedOrigin);
      }

      const id = env.ROOM.idFromName(roomId);
      const stub = env.ROOM.get(id);
      const response = await stub.fetch("https://room/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, guestToken: randomToken(), requesterToken: String(payload.token || "") })
      });

      return withCors(response, allowedOrigin);
    }

    if (request.method === "GET" && url.pathname === "/ws") {
      const roomId = String(url.searchParams.get("roomId") || "").trim().toUpperCase();
      const token = String(url.searchParams.get("token") || "").trim();
      if (!roomId || !token) {
        return json({ error: "缺少 roomId 或 token" }, 400, allowedOrigin);
      }

      const id = env.ROOM.idFromName(roomId);
      const stub = env.ROOM.get(id);
      const target = new URL("https://room/ws");
      target.searchParams.set("token", token);
      const response = await stub.fetch(new Request(target, request));
      return response;
    }

    return json({ error: "Not Found" }, 404, allowedOrigin);
  }
};

export class RoomDurableObject {
  constructor(state) {
    this.state = state;
    this.connections = new Map();
    this.room = {
      initialized: false,
      roomId: "",
      rows: 0,
      cols: 0,
      totalEdges: 0,
      tokens: {
        host: "",
        guest: ""
      },
      players: {
        host: { connected: false },
        guest: { connected: false }
      },
      status: "waiting",
      turn: "host",
      roundIndex: 1,
      lastMoveEdgeId: "",
      lastMoveBy: "",
      edgesClaimed: {},
      boxes: {},
      chatMessages: [],
      scores: {
        host: 0,
        guest: 0
      },
      matchScore: {
        host: 0,
        guest: 0
      },
      winner: null
    };

    this.ready = this.state.blockConcurrencyWhile(async () => {
      const saved = await this.state.storage.get("room");
      if (saved) {
        this.room = saved;
      }

      const sockets = this.state.getWebSockets();
      for (const ws of sockets) {
        const attachment = ws.deserializeAttachment();
        if (attachment?.role) {
          this.connections.set(attachment.role, ws);
          this.room.players[attachment.role].connected = true;
        }
      }
    });
  }

  async persist() {
    await this.state.storage.put("room", this.room);
  }

  statePayload() {
    return {
      roomId: this.room.roomId,
      rows: this.room.rows,
      cols: this.room.cols,
      totalEdges: this.room.totalEdges,
      status: this.room.status,
      turn: this.room.turn,
      roundIndex: this.room.roundIndex,
      lastMoveEdgeId: this.room.lastMoveEdgeId,
      lastMoveBy: this.room.lastMoveBy,
      scores: this.room.scores,
      matchScore: this.room.matchScore,
      players: this.room.players,
      edgesClaimed: this.room.edgesClaimed,
      boxes: this.room.boxes,
      chatMessages: this.room.chatMessages,
      winner: this.room.winner
    };
  }

  send(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      ws.close(1011, "发送失败");
    }
  }

  sendRole(role, payload) {
    const ws = this.connections.get(role);
    if (ws) {
      this.send(ws, payload);
    }
  }

  broadcast(payload) {
    for (const [role, ws] of this.connections.entries()) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        this.connections.delete(role);
      }
    }
  }

  broadcastState() {
    this.broadcast({ type: "state", state: this.statePayload() });
  }

  edgeToBoxes(edgeId) {
    const [kind, rRaw, cRaw] = edgeId.split("-");
    const r = Number(rRaw);
    const c = Number(cRaw);

    const boxes = [];
    if (kind === "h") {
      if (r > 0) boxes.push(`b-${r - 1}-${c}`);
      if (r < this.room.rows) boxes.push(`b-${r}-${c}`);
    }

    if (kind === "v") {
      if (c > 0) boxes.push(`b-${r}-${c - 1}`);
      if (c < this.room.cols) boxes.push(`b-${r}-${c}`);
    }

    return boxes;
  }

  isBoxClosed(boxId) {
    const [, rRaw, cRaw] = boxId.split("-");
    const r = Number(rRaw);
    const c = Number(cRaw);

    const top = `h-${r}-${c}`;
    const bottom = `h-${r + 1}-${c}`;
    const left = `v-${r}-${c}`;
    const right = `v-${r}-${c + 1}`;
    return Boolean(
      this.room.edgesClaimed[top] &&
        this.room.edgesClaimed[bottom] &&
        this.room.edgesClaimed[left] &&
        this.room.edgesClaimed[right]
    );
  }

  isValidEdge(edgeId) {
    const match = edgeId.match(/^([hv])-(\d+)-(\d+)$/);
    if (!match) {
      return false;
    }

    const kind = match[1];
    const r = Number(match[2]);
    const c = Number(match[3]);

    if (kind === "h") {
      return r >= 0 && r <= this.room.rows && c >= 0 && c < this.room.cols;
    }

    return r >= 0 && r < this.room.rows && c >= 0 && c <= this.room.cols;
  }

  applyEdge(role, edgeId) {
    if (this.room.status !== "active") {
      return { ok: false, message: "对局未开始或已结束" };
    }

    if (this.room.turn !== role) {
      return { ok: false, message: "非本人回合" };
    }

    if (!this.isValidEdge(edgeId)) {
      return { ok: false, message: "非法边" };
    }

    if (this.room.edgesClaimed[edgeId]) {
      return { ok: false, message: "重复边" };
    }

    this.room.edgesClaimed[edgeId] = role;
    this.room.lastMoveEdgeId = edgeId;
    this.room.lastMoveBy = role;
    const affectedBoxes = this.edgeToBoxes(edgeId);
    const completed = [];

    for (const boxId of affectedBoxes) {
      if (!this.room.boxes[boxId] && this.isBoxClosed(boxId)) {
        this.room.boxes[boxId] = role;
        this.room.scores[role] += 1;
        completed.push(boxId);
      }
    }

    if (completed.length === 0) {
      this.room.turn = role === "host" ? "guest" : "host";
    }

    const half = (this.room.rows * this.room.cols) / 2;
    if (this.room.scores.host > half) {
      this.finishRound("host");
      return { ok: true, completed };
    }

    if (this.room.scores.guest > half) {
      this.finishRound("guest");
      return { ok: true, completed };
    }

    if (Object.keys(this.room.edgesClaimed).length >= this.room.totalEdges) {
      if (this.room.scores.host === this.room.scores.guest) {
        this.finishRound("draw");
      } else {
        this.finishRound(this.room.scores.host > this.room.scores.guest ? "host" : "guest");
      }
    }

    return { ok: true, completed };
  }

  roleByToken(token) {
    if (token === this.room.tokens.host) {
      return "host";
    }

    if (token && token === this.room.tokens.guest) {
      return "guest";
    }

    return "";
  }

  resetRound() {
    this.room.roundIndex += 1;
    this.room.status = "active";
    this.room.turn = "host";
    this.room.lastMoveEdgeId = "";
    this.room.lastMoveBy = "";
    this.room.edgesClaimed = {};
    this.room.boxes = {};
    this.room.scores = { host: 0, guest: 0 };
    this.room.winner = null;
  }

  finishRound(winner) {
    if (this.room.status === "finished") {
      return;
    }

    this.room.status = "finished";
    this.room.winner = winner;
    if (winner === "draw") {
      this.room.matchScore.host += 1;
      this.room.matchScore.guest += 1;
      return;
    }

    this.room.matchScore[winner] += 1;
  }

  setBoard(rows, cols) {
    this.room.rows = rows;
    this.room.cols = cols;
    this.room.totalEdges = (rows + 1) * cols + rows * (cols + 1);
    this.room.turn = "host";
    this.room.lastMoveEdgeId = "";
    this.room.lastMoveBy = "";
    this.room.edgesClaimed = {};
    this.room.boxes = {};
    this.room.scores = { host: 0, guest: 0 };
    this.room.winner = null;
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/init") {
      const payload = await request.json().catch(() => ({}));
      if (this.room.initialized) {
        return json({ error: "房间已存在" }, 409);
      }

      this.room.initialized = true;
      this.room.roomId = String(payload.roomId || "").toUpperCase();
      this.room.rows = 4;
      this.room.cols = 6;
      this.room.totalEdges = (this.room.rows + 1) * this.room.cols + this.room.rows * (this.room.cols + 1);
      this.room.tokens.host = String(payload.hostToken || "");
      this.room.players.host.connected = false;
      this.room.players.guest.connected = false;
      this.room.status = "waiting";
      this.room.turn = "host";
      this.room.roundIndex = 1;
      this.room.lastMoveEdgeId = "";
      this.room.lastMoveBy = "";
      this.room.edgesClaimed = {};
      this.room.boxes = {};
      this.room.chatMessages = [];
      this.room.scores = { host: 0, guest: 0 };
      this.room.matchScore = { host: 0, guest: 0 };
      this.room.winner = null;
      await this.persist();

      return json({
        roomId: this.room.roomId,
        role: "host",
        token: this.room.tokens.host,
        rows: this.room.rows,
        cols: this.room.cols
      });
    }

    if (request.method === "POST" && url.pathname === "/join") {
      if (!this.room.initialized) {
        return json({ error: "房间不存在" }, 404);
      }

      if (this.room.tokens.guest) {
        return json({ error: "房间已满" }, 409);
      }

      const payload = await request.json().catch(() => ({}));
      const requesterToken = String(payload.requesterToken || "");
      if (requesterToken && requesterToken === this.room.tokens.host) {
        return json({ error: "主机不能以客机身份加入自己的房间" }, 409);
      }

      this.room.tokens.guest = String(payload.guestToken || "");
      this.room.status = "waiting_start";
      await this.persist();

      this.broadcast({ type: "info", message: "客机已加入，请设置棋盘并开始游戏" });
      this.broadcastState();

      return json({
        roomId: this.room.roomId,
        role: "guest",
        token: this.room.tokens.guest,
        rows: this.room.rows,
        cols: this.room.cols
      });
    }

    if (request.method === "GET" && url.pathname === "/ws") {
      const upgrade = request.headers.get("Upgrade");
      if (upgrade !== "websocket") {
        return json({ error: "需要 WebSocket 升级" }, 426);
      }

      if (!this.room.initialized) {
        return json({ error: "房间不存在" }, 404);
      }

      const token = String(url.searchParams.get("token") || "");
      const role = this.roleByToken(token);
      if (!role) {
        return json({ error: "鉴权失败" }, 401);
      }

      const current = this.connections.get(role);
      if (current) {
        current.close(1000, "新的连接已建立");
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];

      this.state.acceptWebSocket(server);
      server.serializeAttachment({ role });
      this.connections.set(role, server);
      this.room.players[role].connected = true;
      await this.persist();

      this.send(server, { type: "info", message: `已连接为${role === "host" ? "主机" : "客机"}` });
      this.send(server, { type: "state", state: this.statePayload() });
      this.broadcast({
        type: "player_status",
        message: `${role === "host" ? "主机" : "客机"}已连接`,
        role,
        connected: true
      });
      this.broadcastState();

      return new Response(null, {
        status: 101,
        webSocket: client
      });
    }

    return json({ error: "Not Found" }, 404);
  }

  async webSocketMessage(ws, message) {
    await this.ready;
    const role = ws.deserializeAttachment()?.role;
    if (!role) {
      ws.close(1008, "未知身份");
      return;
    }

    let payload = null;
    try {
      payload = JSON.parse(message);
    } catch {
      this.send(ws, { type: "error", message: "消息格式错误" });
      return;
    }

    if (payload.type === "claim_edge") {
      const edgeId = String(payload.edgeId || "").trim();
      const result = this.applyEdge(role, edgeId);
      if (!result.ok) {
        this.send(ws, { type: "error", message: result.message });
        return;
      }

      await this.persist();
      this.broadcastState();
      return;
    }

    if (payload.type === "chat") {
      const text = String(payload.text || "").trim();
      if (!text) {
        this.send(ws, { type: "error", message: "消息不能为空" });
        return;
      }

      if (text.length > 140) {
        this.send(ws, { type: "error", message: "消息长度不能超过 140" });
        return;
      }

      this.room.chatMessages.push({
        role,
        text,
        ts: Date.now()
      });

      if (this.room.chatMessages.length > 80) {
        this.room.chatMessages = this.room.chatMessages.slice(-80);
      }

      await this.persist();
      this.broadcastState();
      return;
    }

    if (payload.type === "rematch") {
      if (this.room.status !== "finished") {
        this.send(ws, { type: "error", message: "当前对局尚未结束" });
        return;
      }

      this.resetRound();
      await this.persist();
      this.broadcast({ type: "info", message: "已开始下一局" });
      this.broadcastState();
      return;
    }

    if (payload.type === "start_game") {
      const board = parseBoardSpec(payload.board || "");
      if (!board) {
        this.send(ws, { type: "error", message: "棋盘规格无效，请输入 2-12 的 m*n" });
        return;
      }

      if (!this.room.tokens.guest) {
        this.send(ws, { type: "error", message: "客机未加入，无法开始" });
        return;
      }

      if (this.room.status === "active") {
        this.send(ws, { type: "error", message: "当前对局进行中" });
        return;
      }

      if (this.room.status === "finished") {
        this.room.roundIndex += 1;
      }

      this.setBoard(board.rows, board.cols);
      this.room.status = "active";
      await this.persist();
      this.broadcast({ type: "info", message: "游戏已开始" });
      this.broadcastState();
      return;
    }

    this.send(ws, { type: "error", message: "不支持的消息类型" });
  }

  async webSocketClose(ws) {
    await this.ready;
    const role = ws.deserializeAttachment()?.role;
    if (!role) {
      return;
    }

    this.connections.delete(role);
    this.room.players[role].connected = false;
    await this.persist();

    this.broadcast({
      type: "player_status",
      message: `${role === "host" ? "主机" : "客机"}已断开连接`,
      role,
      connected: false
    });
    this.broadcastState();
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
