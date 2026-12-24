import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  { path: '/', component: () => import('../pages/ProjectsPage.vue') },
  { path: '/edit/:id', component: () => import('../pages/EditorPage.vue') },
  { path: '/settings', component: () => import('../pages/SettingsPage.vue') },
  { path: '/:rest(.*)*', redirect: '/' },
];

export default routes;
