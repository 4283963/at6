<template>
  <div class="kanban-container">
    <header class="kanban-header">
      <h1>📋 团队协作看板</h1>
      <div class="board-info">
        <span class="current-user">👤 {{ currentUserName }}</span>
        <span class="board-id">看板: {{ boardId }}</span>
        <span class="connection-status" :class="{ connected: isConnected }">
          {{ isConnected ? '🟢 已连接' : '🔴 断开连接' }}
        </span>
      </div>
    </header>

    <div v-if="toastMessage" class="toast">
      {{ toastMessage }}
    </div>

    <div v-if="!isConnected" class="loading">
      <div class="spinner"></div>
      <p>正在连接服务器...</p>
    </div>

    <div v-else class="kanban-board">
      <div
        v-for="lane in lanes"
        :key="lane.id"
        class="kanban-lane"
        :class="`lane-${lane.id}`"
      >
        <div class="lane-header">
          <h2>{{ lane.name }}</h2>
          <span class="task-count">{{ lane.tasks.length }}</span>
        </div>

        <draggable
          v-model="lane.tasks"
          group="tasks"
          :data-lane-id="lane.id"
          item-key="id"
          class="task-list"
          ghost-class="task-ghost"
          chosen-class="task-chosen"
          drag-class="task-dragging"
          :disabled="false"
          @start="onDragStart"
          @end="onDragEnd"
          @change="onDragChange"
        >
          <template #item="{ element }">
            <div
              class="task-card"
              :class="{
                'is-remote-moving': remoteMovingTaskId === element.id,
                'is-locked': lockedTaskIds.has(element.id),
              }"
              @click.stop="openTaskDetail(element)"
            >
              <div class="task-title">{{ element.title }}</div>
              <div class="task-description">{{ element.description }}</div>
              <div v-if="lockedTaskIds.has(element.id)" class="lock-badge">🔒 操作中</div>
              <div class="history-indicator" v-if="getTaskHistory(element.id).length > 0">
                📝 {{ getTaskHistory(element.id).length }}
              </div>
            </div>
          </template>
        </draggable>
      </div>
    </div>

    <div v-if="selectedTask" class="modal-overlay" @click="closeTaskDetail">
      <div class="task-detail-modal" @click.stop>
        <div class="modal-header">
          <h2>📄 任务详情</h2>
          <button class="close-btn" @click="closeTaskDetail">✕</button>
        </div>

        <div class="task-info">
          <h3 class="detail-title">{{ selectedTask.title }}</h3>
          <p class="detail-description">{{ selectedTask.description }}</p>
          <div class="detail-meta">
            <span class="detail-lane">📍 当前状态: {{ getLaneName(selectedTask.lane) }}</span>
          </div>
        </div>

        <div class="history-section">
          <h4>🕒 操作历史</h4>
          <div v-if="getTaskHistory(selectedTask.id).length === 0" class="empty-history">
            暂无操作记录
          </div>
          <div v-else class="history-list">
            <div
              v-for="item in getTaskHistory(selectedTask.id)"
              :key="item.id"
              class="history-item"
            >
              <div class="history-avatar">
                {{ getAvatarChar(item.userName) }}
              </div>
              <div class="history-content">
                <div class="history-user">{{ item.userName }}</div>
                <div class="history-action">
                  把卡片从
                  <span class="lane-tag from-lane">{{ getLaneName(item.fromLane) }}</span>
                  移动到
                  <span class="lane-tag to-lane">{{ getLaneName(item.toLane) }}</span>
                </div>
                <div class="history-time">{{ formatTime(item.timestamp) }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onUnmounted, watch } from 'vue';
import draggable from 'vuedraggable';
import { io } from 'socket.io-client';

const props = defineProps({
  boardId: {
    type: String,
    required: true,
  },
});

const SOCKET_URL = 'http://localhost:3000';
const LOCK_DISPLAY_MS = 500;

const LANE_NAMES = {
  'todo': '待处理',
  'in-progress': '进行中',
  'done': '已完成',
};

const isConnected = ref(false);
const lanes = reactive([]);
const socket = ref(null);
const localDragInProgress = ref(false);
const draggedTaskData = ref(null);
const remoteMovingTaskId = ref(null);
const lockedTaskIds = reactive(new Set());
const toastMessage = ref('');
const toastTimer = ref(null);
const selectedTask = ref(null);
const taskHistories = reactive({});
const currentUserName = ref('匿名用户');

function showToast(msg, duration = 2000) {
  toastMessage.value = msg;
  if (toastTimer.value) clearTimeout(toastTimer.value);
  toastTimer.value = setTimeout(() => {
    toastMessage.value = '';
  }, duration);
}

function initLanes(boardData) {
  lanes.length = 0;
  boardData.lanes.forEach(lane => {
    lanes.push({
      id: lane.id,
      name: lane.name,
      tasks: [...lane.tasks],
    });
  });
}

function findLaneById(laneId) {
  return lanes.find(l => l.id === laneId);
}

function findTaskById(taskId) {
  for (const lane of lanes) {
    const task = lane.tasks.find(t => t.id === taskId);
    if (task) {
      return { task, lane };
    }
  }
  return null;
}

function addLock(taskId, duration = LOCK_DISPLAY_MS) {
  lockedTaskIds.add(taskId);
  setTimeout(() => {
    lockedTaskIds.delete(taskId);
  }, duration);
}

function getTaskHistory(taskId) {
  return taskHistories[taskId] || [];
}

function getLaneName(laneId) {
  return LANE_NAMES[laneId] || laneId;
}

function getAvatarChar(userName) {
  return userName ? userName.charAt(0) : '?';
}

function formatTime(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const timeStr = `${hours}:${minutes}`;
  
  if (isToday) {
    return `今天 ${timeStr}`;
  }
  
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}-${day} ${timeStr}`;
}

function openTaskDetail(task) {
  if (localDragInProgress.value) return;
  selectedTask.value = task;
}

function closeTaskDetail() {
  selectedTask.value = null;
}

function onDragStart(evt) {
  const fromLaneId = evt.from.getAttribute('data-lane-id');
  const taskIndex = evt.oldIndex;
  const lane = findLaneById(fromLaneId);

  if (lane && lane.tasks[taskIndex]) {
    const task = lane.tasks[taskIndex];

    if (lockedTaskIds.has(task.id)) {
      evt.preventDefault();
      showToast('🔒 这张卡片正在被其他人操作，请稍后再试');
      return;
    }

    draggedTaskData.value = {
      taskId: task.id,
      fromLane: fromLaneId,
      fromIndex: taskIndex,
      taskSnapshot: { ...task },
    };
    localDragInProgress.value = true;
  }
}

function onDragEnd() {
  if (localDragInProgress.value && draggedTaskData.value) {
    draggedTaskData.value = null;
    localDragInProgress.value = false;
  }
}

function onDragChange(evt) {
  if (!evt.removed && !evt.added) return;
  if (!draggedTaskData.value || !localDragInProgress.value) return;

  const toLaneId = evt.to ? evt.to.getAttribute('data-lane-id') : null;
  const { taskId, fromLane, fromIndex, taskSnapshot } = draggedTaskData.value;

  if (fromLane === toLaneId) {
    localDragInProgress.value = false;
    draggedTaskData.value = null;
    return;
  }

  const toLaneObj = findLaneById(toLaneId);
  const toIndex = toLaneObj ? toLaneObj.tasks.findIndex(t => t.id === taskId) : 0;

  console.log(`Sending move: task ${taskId} from ${fromLane} to ${toLaneId} at index ${toIndex}`);

  draggedTaskData.value = {
    ...draggedTaskData.value,
    toLane: toLaneId,
    toIndex,
  };

  socket.value.emit('move-task', {
    boardId: props.boardId,
    taskId,
    fromLane,
    toLane: toLaneId,
    toIndex,
  });

  localDragInProgress.value = false;
}

function revertLocalMove(taskId, fromLane, fromIndex, taskSnapshot, toLane) {
  const toLaneObj = findLaneById(toLane);
  const fromLaneObj = findLaneById(fromLane);

  if (toLaneObj) {
    const idx = toLaneObj.tasks.findIndex(t => t.id === taskId);
    if (idx !== -1) {
      toLaneObj.tasks.splice(idx, 1);
    }
  }

  if (fromLaneObj) {
    const insertAt = Math.min(fromIndex, fromLaneObj.tasks.length);
    fromLaneObj.tasks.splice(insertAt, 0, taskSnapshot);
  }
}

function handleMoveRejected(data) {
  const { taskId, reason } = data;
  console.warn(`Move rejected for task ${taskId}: ${reason}`);

  if (draggedTaskData.value && draggedTaskData.value.taskId === taskId) {
    const { fromLane, fromIndex, taskSnapshot, toLane } = draggedTaskData.value;
    if (toLane) {
      revertLocalMove(taskId, fromLane, fromIndex, taskSnapshot, toLane);
    }
    draggedTaskData.value = null;
    localDragInProgress.value = false;
  }

  showToast(reason || '操作被拒绝，卡片正在被其他人操作');
  addLock(taskId);
}

function handleTaskMoved(data) {
  const { taskId, fromLane, toLane, toIndex, movedTask, board, history, movedBy } = data;

  addLock(taskId);
  if (history) {
    taskHistories[taskId] = history;
  }

  if (localDragInProgress.value) {
    return;
  }

  console.log(`Received remote move: task ${taskId} from ${fromLane} to ${toLane} by ${movedBy}`);

  remoteMovingTaskId.value = taskId;

  const found = findTaskById(taskId);
  if (found) {
    const fromLaneObj = findLaneById(fromLane);
    const toLaneObj = findLaneById(toLane);

    if (fromLaneObj && toLaneObj) {
      const taskIndex = fromLaneObj.tasks.findIndex(t => t.id === taskId);
      if (taskIndex !== -1) {
        fromLaneObj.tasks.splice(taskIndex, 1);
      }

      const insertIndex = Math.min(toIndex, toLaneObj.tasks.length);
      toLaneObj.tasks.splice(insertIndex, 0, movedTask);
    }
  } else {
    const toLaneObj = findLaneById(toLane);
    if (toLaneObj) {
      const insertIndex = Math.min(toIndex, toLaneObj.tasks.length);
      toLaneObj.tasks.splice(insertIndex, 0, movedTask);
    }
  }

  setTimeout(() => {
    remoteMovingTaskId.value = null;
  }, 600);
}

function initSocket() {
  socket.value = io(SOCKET_URL, {
    transports: ['websocket', 'polling'],
  });

  socket.value.on('connect', () => {
    console.log('Connected to server');
    isConnected.value = true;

    socket.value.emit('join-board', { boardId: props.boardId });
  });

  socket.value.on('disconnect', () => {
    console.log('Disconnected from server');
    isConnected.value = false;
  });

  socket.value.on('board-data', (data) => {
    console.log('Received board data:', data);
    initLanes(data.board);
    if (data.histories) {
      Object.assign(taskHistories, data.histories);
    }
    if (data.userName) {
      currentUserName.value = data.userName;
    }
  });

  socket.value.on('task-moved', handleTaskMoved);

  socket.value.on('move-rejected', handleMoveRejected);

  socket.value.on('error', (err) => {
    console.error('Socket error:', err);
  });
}

watch(() => props.boardId, (newBoardId, oldBoardId) => {
  if (oldBoardId && socket.value) {
    socket.value.emit('leave-board', { boardId: oldBoardId });
  }
  if (socket.value && isConnected.value) {
    socket.value.emit('join-board', { boardId: newBoardId });
  }
});

onMounted(() => {
  initSocket();
});

onUnmounted(() => {
  if (socket.value) {
    socket.value.emit('leave-board', { boardId: props.boardId });
    socket.value.disconnect();
  }
});
</script>
