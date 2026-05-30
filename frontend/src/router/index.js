import { createRouter, createWebHistory } from 'vue-router';
import Kanban from '../views/Kanban.vue';

const routes = [
  {
    path: '/',
    redirect: '/kanban/demo',
  },
  {
    path: '/kanban/:boardId',
    name: 'Kanban',
    component: Kanban,
    props: true,
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

export default router;
