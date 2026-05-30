# 实时协作看板系统

类似 Trello 的团队协作在线任务看板系统，支持多人实时协作。

## 技术栈

- **前端**: Vue 3 + Vue Router + Socket.IO Client + VueDraggable
- **后端**: Node.js + Express + Socket.IO + Redis
- **实时通信**: WebSocket (Socket.IO)
- **缓存**: Redis

## 项目结构

```
at6/
├── backend/          # Node.js 后端
│   ├── package.json
│   └── server.js
└── frontend/         # Vue 3 前端
    ├── package.json
    ├── vite.config.js
    ├── index.html
    └── src/
        ├── main.js
        ├── router/index.js
        └── views/
            └── Kanban.vue
```

## 快速开始

### 1. 启动 Redis

确保本地已安装并启动 Redis：
```bash
redis-server
```

### 2. 启动后端

```bash
cd backend
npm install
npm start
```

后端运行在 `http://localhost:3000`

### 3. 启动前端

```bash
cd frontend
npm install
npm run dev
```

前端运行在 `http://localhost:5173`

### 4. 访问看板

打开浏览器访问：`http://localhost:5173/kanban/demo`

可以在多个浏览器窗口打开同一地址，体验多人实时协作效果。

## 功能特性

- 三个默认泳道：待处理、进行中、已完成
- 拖拽任务卡片在泳道间移动
- 实时同步：一人操作，所有人同步看到变化
- 自动生成演示数据
- 支持多个独立看板（通过 URL 的 boardId 区分）
