<template>
  <main class="layout-shell">
    <aside class="sidebar">
      <h2 class="brand-title">Dots and Boxes</h2>

      <section class="panel-block">
        <h3>创建房间</h3>
        <button @click="createRoom">创建房间</button>
      </section>

      <section class="panel-block">
        <h3>加入房间</h3>
        <label>房间号</label>
        <input v-model="state.roomInput" placeholder="输入 6 位房间号" maxlength="12" />
        <button @click="joinRoom">加入房间</button>
      </section>

      <section class="panel-block">
        <h3>棋盘设置</h3>
        <label>棋盘规格</label>
        <div class="size-row">
          <input v-model="state.boardRowsInput" placeholder="m" inputmode="numeric" maxlength="2" :disabled="!state.roomId" />
          <span class="size-sep">×</span>
          <input v-model="state.boardColsInput" placeholder="n" inputmode="numeric" maxlength="2" :disabled="!state.roomId" />
        </div>
        <button @click="startGame" :disabled="!state.roomId">{{ startButtonText() }}</button>
      </section>

      <section class="panel-block status-info">
        <h3>对局状态</h3>
        <p>房间: <strong>{{ state.roomId || "-" }}</strong></p>
        <p>身份: <strong>{{ roleLabel(state.role) }}</strong></p>
        <p>A/B: <strong>主机(A) · 客机(B)</strong></p>
        <p>连接: <strong>{{ state.wsStatus }}</strong></p>
        <p>阶段: <strong>{{ statusLabel(state.game.status) }}</strong></p>
        <p>回合: <strong>{{ roleLabel(state.game.turn) }}</strong></p>
        <p v-if="state.game.status === 'finished'">胜负: {{ winnerLabel(state.game.winner) }}</p>
        <p class="notice">{{ state.notice }}</p>
      </section>
    </aside>

    <section class="game-main">
      <header class="game-header">
        <div class="header-spacer"></div>
        <div class="match-center">
          <p class="match-label">大局比分</p>
          <p class="match-value">A {{ state.game.matchScore.host }} : {{ state.game.matchScore.guest }} B</p>
          <p class="round-text">{{ roundLabel() }}</p>
          <p v-if="state.game.status === 'finished'" class="round-result">{{ winnerLabel(state.game.winner) }}</p>
        </div>
        <div class="player-status">
          <p :class="playerClass('host')">A 方 {{ state.game.scores.host }}</p>
          <p :class="playerClass('guest')">B 方 {{ state.game.scores.guest }}</p>
        </div>
      </header>

      <GameBoard
        :role="state.role"
        :rows="state.game.rows"
        :cols="state.game.cols"
        :edges-claimed="state.game.edgesClaimed"
        :last-move-edge-id="state.game.lastMoveEdgeId"
        :last-move-by="state.game.lastMoveBy"
        :boxes="state.game.boxes"
        :can-play="canPlay"
        @select-edge="claimEdge"
      />
    </section>

    <aside class="chat-panel">
      <h3>房间聊天</h3>
      <div class="chat-log">
        <p v-if="state.game.chatMessages.length === 0" class="chat-empty">暂无消息</p>
        <p v-for="(msg, idx) in state.game.chatMessages" :key="`chat-${idx}-${msg.ts || idx}`" class="chat-line">
          <span class="chat-role">{{ chatRoleLabel(msg.role) }}:</span>
          <span>{{ msg.text }}</span>
        </p>
      </div>
      <form class="chat-form" @submit.prevent="sendChat">
        <input
          v-model="state.chatInput"
          maxlength="140"
          placeholder="输入消息，回车发送"
        />
        <button type="submit">发送</button>
      </form>
    </aside>
  </main>
</template>

<script setup>
import GameBoard from "./components/GameBoard.vue";
import { useGameClient } from "./composables/useGameClient";

const { state, canPlay, createRoom, joinRoom, claimEdge, sendChat, startGame } = useGameClient();

function roleLabel(role) {
  if (role === "host") {
    return "主机(A)";
  }

  if (role === "guest") {
    return "客机(B)";
  }

  return "未分配";
}

function statusLabel(status) {
  if (status === "waiting") {
    return "等待加入";
  }

  if (status === "waiting_start") {
    return "等待开始";
  }

  if (status === "active") {
    return "进行中";
  }

  if (status === "finished") {
    return "已结束";
  }

  return "未开始";
}

function winnerLabel(winner) {
  if (winner === "draw") {
    return "平局";
  }

  return winner === "host" ? "A胜" : "B胜";
}

function playerClass(role) {
  return role;
}

function roundLabel() {
  return `第${state.game.roundIndex || 1}局`;
}

function startButtonText() {
  return state.game.status === "finished" ? "重新开始" : "开始游戏";
}

function chatRoleLabel(role) {
  if (role === "host") {
    return "A";
  }

  if (role === "guest") {
    return "B";
  }

  return "系统";
}
</script>
