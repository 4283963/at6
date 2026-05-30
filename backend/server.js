const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const Redis = require('ioredis');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST'],
}));

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const redis = new Redis({
  host: '127.0.0.1',
  port: 6379,
});

redis.on('connect', () => {
  console.log('Connected to Redis');
});

redis.on('error', (err) => {
  console.error('Redis connection error:', err);
});

const DEFAULT_LANES = ['todo', 'in-progress', 'done'];
const LANE_NAMES = {
  'todo': '待处理',
  'in-progress': '进行中',
  'done': '已完成',
};

const USER_NAMES = [
  '好奇的猫咪', '活泼的松鼠', '聪明的狐狸', '勇敢的狮子',
  '温柔的兔子', '机灵的猴子', '沉稳的大象', '快乐的海豚',
  '神秘的猫头鹰', '勤劳的蜜蜂', '自由的雄鹰', '机智的鹦鹉',
  '梦幻的独角兽', '闪耀的星星', '温暖的阳光', '静谧的月亮'
];

function getRandomUserName() {
  return USER_NAMES[Math.floor(Math.random() * USER_NAMES.length)];
}

function getTaskHistoryKey(boardId, taskId) {
  return `kanban:history:${boardId}:${taskId}`;
}

async function addTaskHistory(boardId, taskId, userName, fromLane, toLane) {
  const historyItem = {
    id: uuidv4(),
    userName,
    fromLane,
    toLane,
    timestamp: Date.now(),
  };
  const key = getTaskHistoryKey(boardId, taskId);
  await redis.lpush(key, JSON.stringify(historyItem));
  await redis.ltrim(key, 0, 49);
}

async function getTaskHistory(boardId, taskId) {
  const key = getTaskHistoryKey(boardId, taskId);
  const items = await redis.lrange(key, 0, -1);
  return items.map(item => JSON.parse(item));
}

async function getAllTaskHistories(boardId, board) {
  const histories = {};
  for (const lane of board.lanes) {
    for (const task of lane.tasks) {
      histories[task.id] = await getTaskHistory(boardId, task.id);
    }
  }
  return histories;
}

const TASK_LOCK_TTL_MS = 500;

async function acquireTaskLock(boardId, taskId, socketId) {
  const lockKey = `kanban:lock:${boardId}:${taskId}`;
  const result = await redis.set(lockKey, socketId, 'PX', TASK_LOCK_TTL_MS, 'NX');
  return result === 'OK';
}

async function releaseTaskLock(boardId, taskId) {
  const lockKey = `kanban:lock:${boardId}:${taskId}`;
  await redis.del(lockKey);
}

async function getBoard(boardId) {
  const key = `kanban:board:${boardId}`;
  const data = await redis.get(key);
  if (data) {
    return JSON.parse(data);
  }
  return null;
}

async function saveBoard(boardId, boardData) {
  const key = `kanban:board:${boardId}`;
  await redis.set(key, JSON.stringify(boardData));
}

async function initBoard(boardId) {
  const existing = await getBoard(boardId);
  if (existing) {
    return existing;
  }

  const demoTasks = [
    { id: uuidv4(), title: '设计产品原型', description: '完成移动端和PC端的原型设计', lane: 'todo' },
    { id: uuidv4(), title: '编写技术文档', description: 'API接口文档和架构说明', lane: 'todo' },
    { id: uuidv4(), title: '开发用户登录模块', description: '实现JWT认证和权限控制', lane: 'in-progress' },
    { id: uuidv4(), title: '数据库表结构设计', description: '设计核心业务表和索引', lane: 'done' },
    { id: uuidv4(), title: '项目初始化', description: '搭建前后端项目框架', lane: 'done' },
  ];

  const board = {
    id: boardId,
    lanes: DEFAULT_LANES.map(laneId => ({
      id: laneId,
      name: LANE_NAMES[laneId],
      tasks: demoTasks.filter(t => t.lane === laneId),
    })),
  };

  await saveBoard(boardId, board);
  return board;
}

async function moveTask(boardId, taskId, fromLane, toLane, toIndex) {
  const board = await getBoard(boardId);
  if (!board) {
    throw new Error('Board not found');
  }

  let movedTask = null;
  for (const lane of board.lanes) {
    if (lane.id === fromLane) {
      const taskIndex = lane.tasks.findIndex(t => t.id === taskId);
      if (taskIndex !== -1) {
        movedTask = { ...lane.tasks[taskIndex], lane: toLane };
        lane.tasks.splice(taskIndex, 1);
        break;
      }
    }
  }

  if (!movedTask) {
    throw new Error('Task not found');
  }

  for (const lane of board.lanes) {
    if (lane.id === toLane) {
      const insertIndex = Math.min(toIndex, lane.tasks.length);
      lane.tasks.splice(insertIndex, 0, movedTask);
      break;
    }
  }

  await saveBoard(boardId, board);
  return { board, movedTask, fromLane, toLane };
}

const boardConnections = {};
const socketUserNames = {};

io.on('connection', (socket) => {
  const userName = getRandomUserName();
  socketUserNames[socket.id] = userName;
  console.log(`Client connected: ${socket.id} (${userName})`);

  socket.on('join-board', async ({ boardId }) => {
    socket.join(boardId);

    if (!boardConnections[boardId]) {
      boardConnections[boardId] = 0;
    }
    boardConnections[boardId]++;

    console.log(`Socket ${socket.id} (${userName}) joined board ${boardId}. Total: ${boardConnections[boardId]}`);

    try {
      const board = await initBoard(boardId);
      const histories = await getAllTaskHistories(boardId, board);
      socket.emit('board-data', { board, histories, userName });
    } catch (err) {
      console.error('Error initializing board:', err);
      socket.emit('error', { message: 'Failed to load board' });
    }
  });

  socket.on('move-task', async ({ boardId, taskId, fromLane, toLane, toIndex }) => {
    console.log(`[${userName}] Move task ${taskId} from ${fromLane} to ${toLane} at index ${toIndex}`);

    const locked = await acquireTaskLock(boardId, taskId, socket.id);
    if (!locked) {
      console.log(`Task ${taskId} is locked, rejecting move from ${socket.id} (${userName})`);
      socket.emit('move-rejected', {
        taskId,
        reason: '这张卡片正在被其他人操作，请稍后再试',
      });
      return;
    }

    try {
      const result = await moveTask(boardId, taskId, fromLane, toLane, toIndex);
      
      await addTaskHistory(boardId, taskId, userName, fromLane, toLane);
      const history = await getTaskHistory(boardId, taskId);
      
      io.to(boardId).emit('task-moved', {
        taskId,
        fromLane,
        toLane,
        toIndex,
        movedTask: result.movedTask,
        board: result.board,
        history,
        movedBy: userName,
      });

      console.log(`Broadcasted task move to board ${boardId} by ${userName}`);
    } catch (err) {
      console.error('Error moving task:', err);
      socket.emit('move-rejected', {
        taskId,
        reason: err.message,
      });
    } finally {
      await releaseTaskLock(boardId, taskId);
    }
  });

  socket.on('leave-board', ({ boardId }) => {
    socket.leave(boardId);
    if (boardConnections[boardId]) {
      boardConnections[boardId]--;
      console.log(`Socket ${socket.id} left board ${boardId}. Remaining: ${boardConnections[boardId]}`);
    }
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    for (const boardId in boardConnections) {
      if (socket.rooms.has(boardId) && boardConnections[boardId] > 0) {
        boardConnections[boardId]--;
      }
    }
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`Kanban backend server running on port ${PORT}`);
  console.log(`WebSocket server ready for connections`);
});
