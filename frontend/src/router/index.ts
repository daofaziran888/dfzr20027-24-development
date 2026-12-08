import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import SupplyView from '@/views/SupplyView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 封袋交接有打包/导入/归还等专属操作，使用独立页面，放在通配模块路由之前。
    { path: '/supply', name: 'supply', component: SupplyView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
