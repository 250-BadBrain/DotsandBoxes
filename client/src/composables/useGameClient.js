import { computed, reactive } from "vue";

const DEFAULT_API_BASE = "https://relay-dotsandboxes.game.h2seo4.win";

function toWebSocketBase(apiBase) {
  if (!apiBase) {
    return window.location.origin.replace(/^http/, "ws");
  }

  if (apiBase.startsWith("ws://") || apiBase.startsWith("wss://")) {
    return apiBase;
  }

  return apiBase.replace(/^http/, "ws");
}

async function postJSON(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "请求失败");
  }

  return data;
}

export function useGameClient() {
  const apiBase = (import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_URL || DEFAULT_API_BASE).trim();
  const httpBase = apiBase;
  const wsBase = toWebSocketBase(apiBase);

  const state = reactive({
    boardRowsInput: "4",
    boardColsInput: "6",
    roomInput: "",
    roomId: "",
    token: "",
    role: "",
    chatInput: "",
    wsStatus: "disconnected",
    notice: "",
    game: {
      roomId: "",
      rows: 4,
      cols: 6,
      status: "waiting",
      turn: "host",
      roundIndex: 1,
      lastMoveEdgeId: "",
      lastMoveBy: "",
      scores: {
        host: 0,
        guest: 0
      },
      matchScore: {
        host: 0,
        guest: 0
      },
      edgesClaimed: {},
      boxes: {},
      chatMessages: [],
      players: {
        host: { connected: false },
        guest: { connected: false }
      },
      winner: null
    }
  });

  let ws = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let manualClose = false;

  const canPlay = computed(() => {
    if (!state.role) {
      return false;
    }

    return state.wsStatus === "connected" && state.game.status === "active" && state.game.turn === state.role;
  });

  function setNotice(message) {
    state.notice = message;
  }

  function getBoardSpec() {
    const rows = Number(state.boardRowsInput);
    const cols = Number(state.boardColsInput);
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 2 || cols < 2 || rows > 12 || cols > 12) {
      return "";
    }

    return `${rows}*${cols}`;
  }

  function mergeState(next) {
    state.game = {
      ...state.game,
      ...next,
      scores: {
        ...state.game.scores,
        ...(next.scores || {})
      },
      matchScore: {
        ...state.game.matchScore,
        ...(next.matchScore || {})
      },
      players: {
        ...state.game.players,
        ...(next.players || {})
      },
      edgesClaimed: {
        ...(next.edgesClaimed || {})
      },
      boxes: {
        ...(next.boxes || {})
      },
      chatMessages: Array.isArray(next.chatMessages) ? [...next.chatMessages] : [...(state.game.chatMessages || [])]
    };

    if (state.game.chatMessages.length > 80) {
      state.game.chatMessages = state.game.chatMessages.slice(-80);
    }

    if (next.roomId) {
      state.roomId = next.roomId;
      state.roomInput = next.roomId;
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function scheduleReconnect() {
    if (!state.roomId || !state.token || reconnectTimer) {
      return;
    }

    reconnectAttempts += 1;
    const delay = Math.min(1500 * reconnectAttempts, 7000);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectSocket();
    }, delay);
    setNotice(`连接中断，${Math.round(delay / 1000)} 秒后重连...`);
  }

  function closeSocket(intentional = true) {
    clearReconnectTimer();
    if (!ws) {
      return;
    }

    if (intentional) {
      manualClose = true;
    }

    ws.close();
    ws = null;
  }

  function sendMessage(type, payload) {
    if (!ws || state.wsStatus !== "connected" || ws.readyState !== WebSocket.OPEN) {
      setNotice("连接异常，请稍后重试");
      return false;
    }

    ws.send(JSON.stringify({ type, ...payload }));
    return true;
  }

  function connectSocket() {
    if (!state.roomId || !state.token) {
      return;
    }

    closeSocket(false);
    state.wsStatus = "connecting";

    const socketUrl = `${wsBase}/ws?roomId=${encodeURIComponent(state.roomId)}&token=${encodeURIComponent(state.token)}`;
    ws = new WebSocket(socketUrl);

    ws.onopen = () => {
      state.wsStatus = "connected";
      reconnectAttempts = 0;
      clearReconnectTimer();
      setNotice("连接成功");
    };

    ws.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      if (payload.type === "state") {
        mergeState(payload.state);
      }

      if (payload.type === "error") {
        setNotice(payload.message || "操作失败");
      }

      if (payload.type === "info" || payload.type === "player_status") {
        setNotice(payload.message || "");
      }
    };

    ws.onclose = () => {
      state.wsStatus = "disconnected";
      const wasManual = manualClose;
      manualClose = false;
      if (!wasManual) {
        scheduleReconnect();
      }
    };

    ws.onerror = () => {
      setNotice("连接异常");
    };
  }

  async function createRoom() {
    try {
      const data = await postJSON(`${httpBase}/api/room/create`, {});

      state.roomId = data.roomId;
      state.roomInput = data.roomId;
      state.role = data.role;
      state.token = data.token;
      mergeState({
        roomId: data.roomId,
        rows: data.rows,
        cols: data.cols
      });
      setNotice("房间创建成功，等待玩家加入");
      connectSocket();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function joinRoom() {
    try {
      const data = await postJSON(`${httpBase}/api/room/join`, {
        roomId: state.roomInput,
        token: state.token
      });

      state.roomId = data.roomId;
      state.role = data.role;
      state.token = data.token;
      mergeState({
        roomId: data.roomId,
        rows: data.rows,
        cols: data.cols
      });
      setNotice("加入成功，正在连接对局");
      connectSocket();
    } catch (error) {
      setNotice(error.message);
    }
  }

  function claimEdge(edgeId) {
    if (!sendMessage("claim_edge", { edgeId })) {
      setNotice("连接异常，落子失败");
    }
  }

  function sendChat() {
    const text = String(state.chatInput || "").trim();
    if (!text) {
      return;
    }

    if (sendMessage("chat", { text })) {
      state.chatInput = "";
    }
  }

  function startGame() {
    const boardSpec = getBoardSpec();
    if (!boardSpec) {
      setNotice("棋盘规格需为 2-12 的整数 m 和 n");
      return;
    }

    sendMessage("start_game", { board: boardSpec });
  }

  return {
    state,
    canPlay,
    createRoom,
    joinRoom,
    claimEdge,
    sendChat,
    startGame
  };
}
