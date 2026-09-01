<template>
  <div ref="root" class="ui-date-picker" :class="{ open, disabled }" :style="pickerStyle">
    <span v-if="label" class="ui-date-label">{{ label }}</span>
    <button
      ref="trigger"
      class="ui-date-trigger"
      type="button"
      :disabled="disabled"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="ariaLabel || label || '选择日期'"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span class="ui-date-value">{{ displayValue }}</span>
      <span class="ui-date-calendar-icon" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <section
        v-if="open"
        ref="popover"
        class="ui-date-popover"
        :style="popoverStyle"
        role="dialog"
        :aria-label="`${viewYear}年${viewMonth + 1}月日期选择`"
      >
        <header class="ui-date-popover-head">
          <div class="ui-date-month-heading">
            <span class="ui-date-kicker">DATE</span>
            <strong>{{ viewYear }}年{{ pad2(viewMonth + 1) }}月</strong>
          </div>
          <div class="ui-date-nav">
            <button type="button" aria-label="上个月" @click="changeMonth(-1)">
              <span class="ui-date-arrow is-prev" aria-hidden="true" />
            </button>
            <button type="button" aria-label="下个月" @click="changeMonth(1)">
              <span class="ui-date-arrow is-next" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div class="ui-date-weekdays" aria-hidden="true">
          <span v-for="weekday in weekdays" :key="weekday">{{ weekday }}</span>
        </div>

        <div class="ui-date-grid" role="grid">
          <button
            v-for="day in calendarDays"
            :key="day.key"
            class="ui-date-day"
            :class="{
              'is-outside': !day.inMonth,
              'is-today': day.key === todayKey,
              'is-selected': day.key === modelValue
            }"
            type="button"
            role="gridcell"
            :aria-label="day.key"
            :aria-selected="day.key === modelValue"
            @click="selectDay(day.key)"
          >{{ day.day }}</button>
        </div>

        <footer class="ui-date-popover-foot">
          <span class="ui-date-selection">{{ modelValue ? formatLongDate(modelValue) : '请选择日期' }}</span>
          <div class="ui-date-foot-actions">
            <button type="button" class="ui-date-text-action is-primary" @click="selectToday">今天</button>
          </div>
        </footer>
      </section>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

interface CalendarDay {
  key: string;
  day: number;
  inMonth: boolean;
}

const props = withDefaults(defineProps<{
  modelValue: string;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  width?: number;
}>(), {
  label: '',
  ariaLabel: '',
  disabled: false,
  width: 178
});

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const popover = ref<HTMLElement | null>(null);
const open = ref(false);
const viewDate = ref(parseDateKey(props.modelValue));
const popoverStyle = ref<Record<string, string>>({});
const weekdays = ['日', '一', '二', '三', '四', '五', '六'];

const pickerStyle = computed(() => ({ '--date-picker-width': `${props.width}px` }));
const viewYear = computed(() => viewDate.value.getFullYear());
const viewMonth = computed(() => viewDate.value.getMonth());
const todayKey = dateKey(new Date());
const displayValue = computed(() => props.modelValue ? props.modelValue.replaceAll('-', '/') : '选择日期');

const calendarDays = computed<CalendarDay[]>(() => {
  const firstDay = new Date(viewYear.value, viewMonth.value, 1);
  const start = new Date(viewYear.value, viewMonth.value, 1 - firstDay.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const current = new Date(start);
    current.setDate(start.getDate() + index);
    return {
      key: dateKey(current),
      day: current.getDate(),
      inMonth: current.getMonth() === viewMonth.value
    };
  });
});

function pad2(value: number): string { return String(value).padStart(2, '0'); }

function parseDateKey(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  if (![year, month, day].every(Number.isFinite)) return new Date();
  return new Date(year, month - 1, day);
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function formatLongDate(value: string): string {
  const date = parseDateKey(value);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

async function updatePopoverPosition(): Promise<void> {
  if (!open.value || !trigger.value) return;
  await nextTick();
  if (!popover.value) return;
  const rect = trigger.value.getBoundingClientRect();
  const popoverWidth = popover.value.getBoundingClientRect().width;
  const left = Math.min(rect.left, window.innerWidth - popoverWidth - 16);
  popoverStyle.value = {
    top: `${rect.bottom + 8}px`,
    left: `${Math.max(16, left)}px`
  };
}

function toggle(): void {
  if (props.disabled) return;
  open.value = !open.value;
  if (open.value) {
    viewDate.value = parseDateKey(props.modelValue);
    void updatePopoverPosition();
  }
}

function close(): void { open.value = false; }

function changeMonth(offset: number): void {
  viewDate.value = new Date(viewYear.value, viewMonth.value + offset, 1);
}

function selectDay(value: string): void {
  emit('update:modelValue', value);
  close();
}

function selectToday(): void { selectDay(todayKey); }

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close();
  if ((event.key === 'Enter' || event.key === ' ') && !open.value) {
    event.preventDefault();
    toggle();
  }
}

function onDocumentClick(event: MouseEvent): void {
  const target = event.target as Node;
  if (root.value?.contains(target) || popover.value?.contains(target)) return;
  close();
}

function onViewportChange(): void { void updatePopoverPosition(); }

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});
watch(() => props.modelValue, value => {
  if (value) viewDate.value = parseDateKey(value);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.ui-date-picker { display: inline-grid; flex: 0 0 var(--date-picker-width); gap: 6px; width: var(--date-picker-width); min-width: 0; }
.ui-date-label { color: var(--ink-mute); font-size: 10px; letter-spacing: .12em; }
.ui-date-trigger {
  position: relative; display: inline-flex; align-items: center; justify-content: space-between; width: 100%; height: var(--ctrl-h-md);
  padding: 0 34px 0 12px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink-2);
  cursor: pointer; font-family: var(--mono); font-size: 12px; letter-spacing: .06em; text-align: left;
  transition: border-color .2s var(--expo), background .2s var(--expo), box-shadow .2s var(--expo);
}
.ui-date-trigger:hover, .ui-date-picker.open .ui-date-trigger, .ui-date-trigger:focus-visible { border-color: var(--brand); background: var(--paper-1); box-shadow: 0 0 0 3px var(--brand-faint); outline: none; }
.ui-date-value { white-space: nowrap; }
.ui-date-calendar-icon { position: absolute; right: 12px; width: 13px; height: 12px; border: 1px solid var(--ink-mute); border-radius: 2px; }
.ui-date-calendar-icon::before { content: ""; position: absolute; top: 3px; left: 0; right: 0; border-top: 1px solid var(--ink-mute); }
.ui-date-calendar-icon::after { content: ""; position: absolute; top: -3px; left: 3px; width: 5px; height: 5px; border-left: 1px solid var(--ink-mute); border-right: 1px solid var(--ink-mute); }
.ui-date-popover { position: fixed; z-index: var(--z-popover); width: 320px; padding: 16px; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--paper-1); box-shadow: var(--elev-3); }
.ui-date-popover-head, .ui-date-popover-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.ui-date-month-heading { display: grid; gap: 3px; }
.ui-date-kicker { color: var(--brand-deep); font-family: var(--mono); font-size: 9px; letter-spacing: .2em; }
.ui-date-month-heading strong { color: var(--ink); font-family: var(--serif); font-size: 17px; font-weight: 800; }
.ui-date-nav { display: inline-flex; gap: 4px; }
.ui-date-nav button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 1px solid transparent; border-radius: var(--r-ctrl); background: transparent; cursor: pointer; transition: border-color .2s var(--expo), background .2s var(--expo); }
.ui-date-nav button:hover { border-color: var(--line-gold); background: var(--brand-faint); }
.ui-date-arrow { width: 7px; height: 7px; border-top: 1px solid var(--brand-deep); border-left: 1px solid var(--brand-deep); }
.ui-date-arrow.is-prev { transform: rotate(-45deg); }
.ui-date-arrow.is-next { transform: rotate(135deg); }
.ui-date-weekdays, .ui-date-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.ui-date-weekdays { margin-top: 18px; color: var(--ink-mute); font-family: var(--mono); font-size: 10px; text-align: center; }
.ui-date-grid { margin-top: 6px; }
.ui-date-day { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 32px; border: 1px solid transparent; border-radius: 2px; background: transparent; color: var(--ink-2); cursor: pointer; font-family: var(--mono); font-size: 12px; font-variant-numeric: tabular-nums; transition: color .18s var(--expo), border-color .18s var(--expo), background .18s var(--expo); }
.ui-date-day:hover { border-color: var(--line-gold); background: var(--brand-faint); color: var(--brand-deep); }
.ui-date-day.is-outside { color: var(--ink-placeholder); }
.ui-date-day.is-today::after { content: ""; position: absolute; right: 6px; bottom: 4px; width: 3px; height: 3px; border-radius: 50%; background: var(--brand); }
.ui-date-day.is-selected { border-color: var(--brand); background: var(--brand); color: #fff; font-weight: 700; }
.ui-date-day.is-selected::after { background: #fff; }
.ui-date-popover-foot { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.ui-date-selection { min-height: 15px; color: var(--ink-mute); font-size: 10px; }
.ui-date-foot-actions { display: inline-flex; gap: 8px; }
.ui-date-text-action { padding: 2px 4px; border: 0; background: transparent; color: var(--ink-mute); cursor: pointer; font-size: 11px; }
.ui-date-text-action:hover { color: var(--brand-deep); }
.ui-date-text-action.is-primary { color: var(--brand-deep); font-weight: 700; }
.ui-date-picker.disabled { opacity: .55; }
.ui-date-picker.disabled .ui-date-trigger { cursor: not-allowed; }
</style>
