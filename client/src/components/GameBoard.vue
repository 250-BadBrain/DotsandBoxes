<template>
  <section class="board-wrap">
    <div
      class="board-grid"
      :style="{
        gridTemplateRows: `repeat(${gridRows}, var(--cell-size))`,
        gridTemplateColumns: `repeat(${gridCols}, var(--cell-size))`
      }"
    >
      <template v-for="r in gridRows" :key="`row-${r}`">
        <div
          v-for="c in gridCols"
          :key="`cell-${r}-${c}`"
          :class="cellClass(r - 1, c - 1)"
          @click="onCellClick(r - 1, c - 1)"
        >
          <span v-if="isBox(r - 1, c - 1)" class="box-owner">{{ boxLabel(r - 1, c - 1) }}</span>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
  role: {
    type: String,
    required: true
  },
  rows: {
    type: Number,
    required: true
  },
  cols: {
    type: Number,
    required: true
  },
  edgesClaimed: {
    type: Object,
    required: true
  },
  lastMoveEdgeId: {
    type: String,
    required: true
  },
  lastMoveBy: {
    type: String,
    required: true
  },
  boxes: {
    type: Object,
    required: true
  },
  canPlay: {
    type: Boolean,
    required: true
  }
});

const emit = defineEmits(["select-edge"]);

const gridRows = computed(() => props.rows * 2 + 1);
const gridCols = computed(() => props.cols * 2 + 1);

function isDot(r, c) {
  return r % 2 === 0 && c % 2 === 0;
}

function isHorizontal(r, c) {
  return r % 2 === 0 && c % 2 === 1;
}

function isVertical(r, c) {
  return r % 2 === 1 && c % 2 === 0;
}

function isBox(r, c) {
  return r % 2 === 1 && c % 2 === 1;
}

function edgeId(r, c) {
  if (isHorizontal(r, c)) {
    return `h-${r / 2}-${(c - 1) / 2}`;
  }

  if (isVertical(r, c)) {
    return `v-${(r - 1) / 2}-${c / 2}`;
  }

  return "";
}

function boxId(r, c) {
  return `b-${(r - 1) / 2}-${(c - 1) / 2}`;
}

function ownerClass(owner) {
  if (owner === "host") {
    return "host";
  }

  if (owner === "guest") {
    return "guest";
  }

  return "";
}

function cellClass(r, c) {
  if (isDot(r, c)) {
    return "cell dot";
  }

  if (isHorizontal(r, c) || isVertical(r, c)) {
    const id = edgeId(r, c);
    const owner = props.edgesClaimed[id];
    const isLastMove = id === props.lastMoveEdgeId && props.lastMoveBy;
    return `cell edge ${isHorizontal(r, c) ? "h-edge" : "v-edge"} ${ownerClass(owner)} ${isLastMove ? "last-move" : ""}`;
  }

  const boxOwner = props.boxes[boxId(r, c)];
  return `cell box ${ownerClass(boxOwner)}`;
}

function boxLabel(r, c) {
  const owner = props.boxes[boxId(r, c)];
  if (owner === "host") {
    return "A";
  }

  if (owner === "guest") {
    return "B";
  }

  return "";
}

function onCellClick(r, c) {
  if (!props.canPlay) {
    return;
  }

  if (!isHorizontal(r, c) && !isVertical(r, c)) {
    return;
  }

  emit("select-edge", edgeId(r, c));
}
</script>
