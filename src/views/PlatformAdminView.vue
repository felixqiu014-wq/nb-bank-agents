<template>
  <div class="platform-page">
    <PlatformRail active="platform" />
    <main class="platform-main platform-admin-page">
      <PlatformHeader title="平台管理" subtitle="维护平台用户、组织部门和 Agent 开发归属" />

      <section class="platform-toolbar platform-admin-toolbar">
        <div>
          <h2>治理工作台</h2>
          <p>所有修改会立即作用于当前浏览器中的平台数据。</p>
        </div>
        <div class="platform-toolbar-actions">
          <UiButton variant="secondary" @click="openCreateUser">新增用户</UiButton>
          <UiButton variant="primary" @click="openCreateDepartment">新增部门</UiButton>
        </div>
      </section>

      <section class="platform-admin-stats" aria-label="平台统计">
        <article v-for="stat in stats" :key="stat.label" class="platform-admin-stat">
          <span>{{ stat.label }}</span>
          <strong>{{ stat.value }}</strong>
          <small>{{ stat.note }}</small>
        </article>
      </section>

      <nav class="platform-admin-tabs" aria-label="平台管理模块">
        <button v-for="tab in tabs" :key="tab.key" type="button" :class="{ active: activeTab === tab.key }" @click="activeTab = tab.key">
          <span>{{ tab.index }}</span>{{ tab.label }}
        </button>
      </nav>

      <section v-if="activeTab === 'users'" class="platform-section platform-admin-section">
        <div class="platform-section-head">
          <div><h2>用户维护</h2><p>管理平台账号、所属部门和角色权限。</p></div>
          <div class="platform-toolbar-actions">
            <input v-model.trim="userQuery" class="platform-search" type="search" placeholder="搜索姓名或账号" aria-label="搜索姓名或账号" />
            <UiButton variant="primary" @click="openCreateUser">新增用户</UiButton>
          </div>
        </div>
        <div class="platform-table-wrap">
          <table class="platform-table platform-admin-table">
            <thead><tr><th>用户</th><th>所属部门</th><th>角色</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="userRecord in filteredUsers" :key="userRecord.userId" :class="{ 'system-account-row': isSystemAdminAccount(userRecord) }">
                <td><strong>{{ isSystemAdminAccount(userRecord) ? '超级管理员' : userRecord.displayName }}</strong><div class="table-subtext">{{ userSubtext(userRecord) }}</div></td>
                <td><span v-if="!isSystemAdminAccount(userRecord)">{{ departmentName(userRecord.departmentId) }}</span><span v-else class="table-muted">—</span></td>
                <td><div class="platform-role-list"><span v-for="role in userRecord.roles" :key="role">{{ roleLabel(role) }}</span></div></td>
                <td><span v-if="!isSystemAdminAccount(userRecord)" class="ops-badge" :class="{ 'is-muted': userRecord.status === 'disabled' }">{{ userStatusLabel(userRecord.status) }}</span><span v-else class="table-muted">—</span></td>
                <td><div v-if="!isSystemAdminAccount(userRecord)" class="table-actions"><UiButton size="sm" @click="openEditUser(userRecord)">编辑</UiButton><UiButton size="sm" variant="secondary" @click="toggleUserStatus(userRecord)">{{ userRecord.status === 'active' ? '停用' : '启用' }}</UiButton></div><span v-else class="table-system-account">系统账号</span></td>
              </tr>
              <tr v-if="filteredUsers.length === 0"><td colspan="5"><div class="empty-state">没有符合条件的用户</div></td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else-if="activeTab === 'departments'" class="platform-section platform-admin-section">
        <div class="platform-section-head">
          <div><h2>部门信息维护</h2><p>维护组织编码、负责人和部门状态，Agent 开发归属会同步使用这里的部门。</p></div>
          <UiButton variant="primary" @click="openCreateDepartment">新增部门</UiButton>
        </div>
        <div class="platform-table-wrap">
          <table class="platform-table platform-admin-table">
            <thead><tr><th>部门</th><th>负责人</th><th>成员</th><th>开发 Agent</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="department in departments" :key="department.departmentId">
                <td><strong>{{ department.name }}</strong><div class="table-subtext">{{ department.code }} · {{ department.description }}</div></td>
                <td>{{ managerName(department.managerUserId) }}</td>
                <td class="num">{{ memberCount(department.departmentId) }}</td>
                <td class="num">{{ developmentAgentCount(department.departmentId) }}</td>
                <td><span class="ops-badge" :class="{ 'is-muted': department.status === 'disabled' }">{{ departmentStatusLabel(department.status) }}</span></td>
                <td><div class="table-actions"><UiButton size="sm" @click="openEditDepartment(department)">编辑</UiButton><UiButton size="sm" variant="secondary" @click="toggleDepartmentStatus(department)">{{ department.status === 'active' ? '停用' : '启用' }}</UiButton></div></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else-if="activeTab === 'agent-departments'" class="platform-section platform-admin-section">
        <div class="platform-section-head">
          <div><h2>Agent 归属管理</h2><p>指定每个 Agent 的归属部门，用于后续配置、测试和发布责任追踪。</p></div>
          <span class="ops-badge">{{ assignedAgentCount }}/{{ agents.length }} 已归属</span>
        </div>
        <div class="platform-table-wrap">
          <table class="platform-table platform-admin-table platform-agent-department-table">
            <thead><tr><th>Agent</th><th>状态</th><th>当前归属部门</th><th>负责人</th></tr></thead>
            <tbody>
              <tr v-for="agent in agents" :key="agent.key">
                <td><strong>{{ agent.name }}</strong><div class="table-subtext">{{ agent.category }} · {{ agent.shortDescription }}</div></td>
                <td><span class="ops-badge" :class="statusClass(agent.status)">{{ statusLabel(agent.status) }}</span></td>
                <td><UiSelect :model-value="developmentDepartment(agent.key)" :options="departmentOptions" :width="210" overlay aria-label="选择归属部门" @update:model-value="changeAgentDevelopmentDepartment(agent.key, $event)" /></td>
                <td>{{ developmentDepartmentManager(agent.key) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else class="platform-section platform-admin-section platform-customization-section">
        <div class="platform-section-head">
          <div><h2>个性化配置</h2><p>维护平台标志和工作台主题色。</p></div>
          <div class="platform-toolbar-actions">
            <UiButton @click="resetAppearanceDraft">恢复默认</UiButton>
            <UiButton variant="primary" :disabled="!appearanceDirty" @click="saveAppearanceConfig">保存配置</UiButton>
          </div>
        </div>

        <div class="platform-customization-grid">
          <section class="platform-customization-panel">
            <div class="platform-customization-panel-head"><div><span class="platform-customization-kicker">BRAND ASSETS</span><h3>品牌标志</h3></div><span>PNG / JPG · 2 MB 内</span></div>
            <div class="platform-logo-fields">
              <article class="platform-logo-field">
                <div class="platform-logo-preview platform-logo-preview-platform"><img :src="appearanceDraft.platformLogo" alt="平台标志预览" /></div>
                <div class="platform-logo-copy"><strong>平台 logo</strong><p>用于左侧导航和平台入口。</p><label class="platform-upload-button"><input class="sr-only" type="file" accept="image/png,image/jpeg,image/webp" @change="handleLogoUpload('platformLogo', $event)" />选择图片</label></div>
              </article>
            </div>
          </section>

          <section class="platform-customization-panel">
            <div class="platform-customization-panel-head"><div><span class="platform-customization-kicker">COLOR SYSTEM</span><h3>主题色调</h3></div><span>选择后保存生效</span></div>
            <div class="platform-theme-options" role="radiogroup" aria-label="主题色调">
              <button v-for="theme in appearanceThemes" :key="theme.key" type="button" class="platform-theme-option" :class="{ active: appearanceDraft.theme === theme.key }" :aria-checked="appearanceDraft.theme === theme.key" role="radio" @click="appearanceDraft.theme = theme.key">
                <span class="platform-theme-swatch" :style="{ background: theme.color }" aria-hidden="true"></span>
                <span class="platform-theme-copy"><strong>{{ theme.label }}</strong><small>{{ theme.description }}</small></span>
                <span class="platform-theme-check" aria-hidden="true">{{ appearanceDraft.theme === theme.key ? '✓' : '' }}</span>
              </button>
            </div>
            <div class="platform-theme-preview" :style="themePreviewStyle">
              <div><span>主题预览</span><strong>平台工作台</strong></div>
              <span class="platform-theme-preview-button">主操作</span>
            </div>
          </section>
        </div>
      </section>
    </main>

    <div v-if="modal" class="platform-modal-layer" role="presentation" @click.self="closeModal">
      <section class="platform-modal" role="dialog" aria-modal="true" :aria-labelledby="modalTitleId">
        <header class="platform-modal-head">
          <div><h2 :id="modalTitleId">{{ modal === 'user' ? (editingUser ? '编辑用户' : '新增用户') : (editingDepartment ? '编辑部门' : '新增部门') }}</h2></div>
          <button class="platform-modal-close" type="button" aria-label="关闭弹窗" @click="closeModal">×</button>
        </header>

        <form v-if="modal === 'user'" class="platform-modal-body" @submit.prevent="saveUser">
          <div class="platform-form-grid">
            <label class="platform-field"><span>姓名</span><input v-model.trim="userForm.displayName" required placeholder="输入用户姓名" /></label>
            <label class="platform-field"><span>账号</span><input v-model.trim="userForm.account" required placeholder="输入登录账号" /></label>
            <label class="platform-field"><span>岗位</span><input v-model.trim="userForm.title" required placeholder="输入岗位名称" /></label>
            <div class="platform-field"><span>所属部门</span><UiSelect v-model="userForm.departmentId" :options="departmentOptions" :width="260" overlay /></div>
          </div>
          <div class="platform-field platform-field-wide"><span>主角色</span><div class="platform-role-picker"><button v-for="role in roleOptions" :key="role.value" type="button" :class="{ active: userForm.roles.includes(role.value) }" @click="toggleUserRole(role.value)">{{ role.label }}</button></div></div>
          <div class="platform-field platform-field-wide">
            <span>二级权限</span>
            <div class="platform-secondary-permissions">
              <div class="platform-secondary-permission"><span>运维权限</span><UiToggle :model-value="secondaryPermissionEnabled('agentOps')" :aria-label="`运维权限${secondaryPermissionEnabled('agentOps') ? '已开启' : '未开启'}`" :disabled="secondaryPermissionDisabled('agentOps')" @update:model-value="updateSecondaryPermission('agentOps', $event)" /></div>
              <div class="platform-secondary-permission"><span>部门管理权限</span><UiToggle :model-value="secondaryPermissionEnabled('departmentAdmin')" :aria-label="`部门管理权限${secondaryPermissionEnabled('departmentAdmin') ? '已开启' : '未开启'}`" :disabled="secondaryPermissionDisabled('departmentAdmin')" @update:model-value="updateSecondaryPermission('departmentAdmin', $event)" /></div>
            </div>
          </div>
          <footer class="platform-modal-foot"><UiButton type="button" @click="closeModal">取消</UiButton><UiButton variant="primary" type="submit">保存用户</UiButton></footer>
        </form>

        <form v-else class="platform-modal-body" @submit.prevent="saveDepartment">
          <div class="platform-form-grid">
            <label class="platform-field"><span>部门名称</span><input v-model.trim="departmentForm.name" required placeholder="输入部门名称" /></label>
            <label class="platform-field"><span>部门编码</span><input v-model.trim="departmentForm.code" required placeholder="例如 FINANCE" /></label>
            <div class="platform-field"><span>部门负责人</span><UiSelect v-model="departmentForm.managerUserId" :options="managerOptions" :width="260" overlay /></div>
            <div class="platform-field platform-field-wide"><span>部门说明</span><textarea v-model.trim="departmentForm.description" required rows="3" placeholder="说明部门负责的业务范围" /></div>
          </div>
          <footer class="platform-modal-foot"><UiButton type="button" @click="closeModal">取消</UiButton><UiButton variant="primary" type="submit">保存部门</UiButton></footer>
        </form>
      </section>
    </div>

    <div v-if="toastVisible && toastText" class="platform-toast" role="status" aria-live="polite">{{ toastText }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import UiToggle from '../components/ui/UiToggle.vue';
import { useToast } from '../composables/useToast';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import { usePlatformAppearance } from '../composables/usePlatformAppearance';
import { APPEARANCE_THEMES, appearanceTheme, DEFAULT_PLATFORM_APPEARANCE, type PlatformAppearance } from '../domain/platform-appearance';
import type { AgentStatus, DirectoryUser, DirectoryUserStatus, DepartmentStatus, PlatformDepartment, PlatformRole } from '../domain/agent-platform';

type AdminTab = 'users' | 'departments' | 'agent-departments' | 'appearance';
type ModalKind = 'user' | 'department' | null;
type UserForm = Pick<DirectoryUser, 'displayName' | 'account' | 'title' | 'departmentId' | 'roles'> & {
  departmentAdminGranted: boolean;
  agentOpsGranted: boolean;
};
type DepartmentForm = Pick<PlatformDepartment, 'name' | 'code' | 'managerUserId' | 'description'>;

const { agents, directoryUsers, departments, agentDepartmentBindings, upsertDirectoryUser, setDirectoryUserStatus, upsertDepartment, setDepartmentStatus, setAgentDevelopmentDepartment } = useAgentPlatform();
const { appearance, setAppearance } = usePlatformAppearance();
const toast = useToast();
const { visible: toastVisible, text: toastText } = toast;
const activeTab = ref<AdminTab>('users');
const userQuery = ref('');
const modal = ref<ModalKind>(null);
const editingUser = ref<DirectoryUser | null>(null);
const editingDepartment = ref<PlatformDepartment | null>(null);
const userForm = reactive<UserForm>(emptyUserForm());
const departmentForm = reactive<DepartmentForm>(emptyDepartmentForm());
const appearanceDraft = reactive<PlatformAppearance>({ ...appearance.value });

const tabs: Array<{ key: AdminTab; index: string; label: string }> = [
  { key: 'users', index: '01', label: '用户维护' },
  { key: 'departments', index: '02', label: '部门信息' },
  { key: 'agent-departments', index: '03', label: 'Agent 归属管理' },
  { key: 'appearance', index: '04', label: '个性化配置' }
];
const appearanceThemes = APPEARANCE_THEMES;
const appearanceDirty = computed(() => appearanceDraft.platformLogo !== appearance.value.platformLogo || appearanceDraft.theme !== appearance.value.theme);
const themePreviewStyle = computed(() => {
  const theme = appearanceTheme(appearanceDraft.theme);
  return { '--preview-brand': theme.color, '--preview-brand-faint': `${theme.color}16`, '--preview-brand-deep': theme.deep };
});
const roleOptions: Array<{ value: PlatformRole; label: string }> = [
  { value: 'business', label: '业务人员' }, { value: 'department_admin', label: '部门管理员' }, { value: 'operator', label: '运维人员' }
];
const filteredUsers = computed(() => directoryUsers.value.filter(userRecord => {
  const query = userQuery.value.toLowerCase();
  return !query || `${userRecord.displayName} ${userRecord.account} ${userRecord.title}`.toLowerCase().includes(query);
}));
const activeDepartments = computed(() => departments.value.filter(department => department.status === 'active'));
const departmentOptions = computed(() => departments.value.map(department => ({ value: department.departmentId, label: `${department.name}${department.status === 'disabled' ? ' · 已停用' : ''}` })));
const managerOptions = computed(() => directoryUsers.value.filter(userRecord => userRecord.status === 'active' && !isSystemAdminAccount(userRecord)).map(userRecord => ({ value: userRecord.userId, label: `${userRecord.displayName} · ${userRecord.title}` })));
const assignedAgentCount = computed(() => agents.value.filter(agent => Boolean(developmentDepartment(agent.key))).length);
const stats = computed(() => [
  { label: '平台用户', value: directoryUsers.value.length, note: `${directoryUsers.value.filter(userRecord => userRecord.status === 'active').length} 个在职账号` },
  { label: '组织部门', value: departments.value.length, note: `${activeDepartments.value.length} 个正常运行` },
  { label: '已发布 Agent', value: agents.value.filter(agent => agent.status === 'published').length, note: `${agents.value.length} 个已登记` },
  { label: '研发归属', value: assignedAgentCount.value, note: 'Agent 已指定开发部门' }
]);
const modalTitleId = computed(() => modal.value === 'user' ? 'platformUserModalTitle' : 'platformDepartmentModalTitle');

function emptyUserForm(): UserForm {
  return { displayName: '', account: '', title: '', departmentId: '', roles: ['business'], departmentAdminGranted: false, agentOpsGranted: false };
}
function emptyDepartmentForm(): DepartmentForm {
  return { name: '', code: '', managerUserId: '', description: '' };
}
function openCreateUser(): void { editingUser.value = null; Object.assign(userForm, { ...emptyUserForm(), departmentId: activeDepartments.value[0]?.departmentId || '' }); modal.value = 'user'; }
function openEditUser(userRecord: DirectoryUser): void {
  editingUser.value = userRecord;
  Object.assign(userForm, {
    ...userRecord,
    roles: normalizeRoles(userRecord.roles),
    departmentAdminGranted: Boolean(userRecord.departmentAdminGranted),
    agentOpsGranted: Boolean(userRecord.agentOpsGranted)
  });
  modal.value = 'user';
}
function openCreateDepartment(): void { editingDepartment.value = null; Object.assign(departmentForm, { ...emptyDepartmentForm(), managerUserId: managerOptions.value[0]?.value || '' }); modal.value = 'department'; }
function openEditDepartment(department: PlatformDepartment): void { editingDepartment.value = department; Object.assign(departmentForm, { ...department }); modal.value = 'department'; }
function closeModal(): void { modal.value = null; editingUser.value = null; editingDepartment.value = null; }
function saveUser(): void {
  if (!userForm.roles.length || !userForm.departmentId) { toast.show('请至少选择一个角色和所属部门'); return; }
  const roles = normalizeRoles(userForm.roles);
  const userRecord: DirectoryUser = {
    ...userForm,
    userId: editingUser.value?.userId || `user-${Date.now()}`,
    status: editingUser.value?.status || 'active',
    roles,
    departmentAdminGranted: roles.includes('business') ? userForm.departmentAdminGranted : undefined,
    agentOpsGranted: roles.includes('business') || roles.includes('department_admin') ? userForm.agentOpsGranted : undefined
  };
  upsertDirectoryUser(userRecord);
  toast.show(editingUser.value ? '用户信息已更新' : '用户已创建');
  closeModal();
}
function saveDepartment(): void {
  if (!departmentForm.managerUserId) { toast.show('请选择部门负责人'); return; }
  const department: PlatformDepartment = { ...departmentForm, departmentId: editingDepartment.value?.departmentId || `department-${Date.now()}`, status: editingDepartment.value?.status || 'active' };
  upsertDepartment(department);
  toast.show(editingDepartment.value ? '部门信息已更新' : '部门已创建');
  closeModal();
}
function toggleUserRole(role: PlatformRole): void {
  if (userForm.roles.includes(role)) {
    userForm.roles = userForm.roles.filter(item => item !== role);
    return;
  }
  const nextRoles = [...userForm.roles, role];
  userForm.roles = normalizeRoles(nextRoles, role);
}
function secondaryPermissionEnabled(permission: 'agentOps' | 'departmentAdmin'): boolean {
  if (permission === 'agentOps' && userForm.roles.includes('operator')) return true;
  if (permission === 'departmentAdmin' && userForm.roles.includes('department_admin')) return true;
  return permission === 'agentOps' ? userForm.agentOpsGranted : userForm.departmentAdminGranted;
}
function secondaryPermissionDisabled(permission: 'agentOps' | 'departmentAdmin'): boolean {
  if (permission === 'agentOps') return userForm.roles.includes('operator') || userForm.roles.includes('super_admin');
  return userForm.roles.includes('department_admin') || userForm.roles.includes('operator') || userForm.roles.includes('super_admin');
}
function updateSecondaryPermission(permission: 'agentOps' | 'departmentAdmin', granted: boolean): void {
  if (secondaryPermissionDisabled(permission)) return;
  if (permission === 'agentOps') userForm.agentOpsGranted = granted;
  else userForm.departmentAdminGranted = granted;
}
function normalizeRoles(roles: PlatformRole[], preferredRole?: PlatformRole): PlatformRole[] {
  if (preferredRole === 'business') return roles.filter(role => role !== 'department_admin' && role !== 'super_admin');
  if (preferredRole === 'department_admin' || preferredRole === 'super_admin' || roles.includes('department_admin') || roles.includes('super_admin')) return roles.filter(role => role !== 'business');
  return [...roles];
}
function toggleUserStatus(userRecord: DirectoryUser): void { setDirectoryUserStatus(userRecord.userId, userRecord.status === 'active' ? 'disabled' : 'active'); toast.show(userRecord.status === 'active' ? `${userRecord.displayName} 已停用` : `${userRecord.displayName} 已启用`); }
function toggleDepartmentStatus(department: PlatformDepartment): void { setDepartmentStatus(department.departmentId, department.status === 'active' ? 'disabled' : 'active'); toast.show(department.status === 'active' ? `${department.name} 已停用` : `${department.name} 已启用`); }
function changeAgentDevelopmentDepartment(agentKey: string, departmentId: string): void { setAgentDevelopmentDepartment(agentKey, departmentId); }
function developmentDepartment(agentKey: string): string { return agentDepartmentBindings.value.find(binding => binding.agentKey === agentKey && binding.role === 'development')?.departmentId || activeDepartments.value[0]?.departmentId || ''; }
function developmentDepartmentManager(agentKey: string): string {
  const departmentId = developmentDepartment(agentKey);
  const department = departments.value.find(item => item.departmentId === departmentId)!;
  return managerName(department.managerUserId);
}
function isSystemAdminAccount(userRecord: DirectoryUser): boolean { return userRecord.userId === 'user-zhao-min' || userRecord.roles.includes('super_admin'); }
function userSubtext(userRecord: DirectoryUser): string { return isSystemAdminAccount(userRecord) ? 'admin' : userRecord.title; }
function departmentName(departmentId: string): string { return departments.value.find(department => department.departmentId === departmentId)?.name || '未分配部门'; }
function managerName(userId: string): string { return directoryUsers.value.find(userRecord => userRecord.userId === userId)?.displayName || '未指定'; }
function memberCount(departmentId: string): number { return directoryUsers.value.filter(userRecord => userRecord.departmentId === departmentId && userRecord.status === 'active').length; }
function developmentAgentCount(departmentId: string): number { return agentDepartmentBindings.value.filter(binding => binding.departmentId === departmentId && binding.role === 'development').length; }
function roleLabel(role: PlatformRole): string { return ({ business: '业务人员', department_admin: '部门管理员', operator: '运维人员', super_admin: '超级管理员' } as Record<PlatformRole, string>)[role]; }
function userStatusLabel(status: DirectoryUserStatus): string { return status === 'active' ? '在职' : '已停用'; }
function departmentStatusLabel(status: DepartmentStatus): string { return status === 'active' ? '正常' : '已停用'; }
function statusLabel(status: AgentStatus): string { return ({ draft: '草稿', testing: '测试中', 'pending-release': '待发布', published: '已发布', disabled: '已停用', planned: '待建设' } as Record<AgentStatus, string>)[status]; }
function statusClass(status: AgentStatus): string { return status === 'published' ? '' : status === 'disabled' ? 'is-muted' : 'is-pending'; }
function saveAppearanceConfig(): void {
  setAppearance({ ...appearanceDraft });
  toast.show('个性化配置已保存');
}
function resetAppearanceDraft(): void {
  Object.assign(appearanceDraft, { ...DEFAULT_PLATFORM_APPEARANCE });
}
function handleLogoUpload(field: 'platformLogo', event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast.show('请选择图片文件'); return; }
  if (file.size > 2 * 1024 * 1024) { toast.show('图片大小不能超过 2 MB'); return; }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    if (typeof reader.result !== 'string') return;
    appearanceDraft[field] = reader.result;
  }, { once: true });
  reader.readAsDataURL(file);
}
function handleKeydown(event: KeyboardEvent): void { if (event.key === 'Escape' && modal.value) closeModal(); }
onMounted(() => window.addEventListener('keydown', handleKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown));
</script>
