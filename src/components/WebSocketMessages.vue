<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue';
import type { Row, Timeline } from '@/services/websocket/session';
import type { WsMessage } from '@/types/models';
import { formatJsonPreservingNumbers } from '@/utils/jsonFormat';
const props = defineProps<{ state: Timeline; active: boolean }>();
const emit = defineEmits<{ refill: [value: WsMessage] }>();
const search = ref('');
const direction = ref('All');
const follow = ref(true);
const list = ref<HTMLElement>();
const selected = ref<Row | null>(null);
const pretty = ref(true);
const offset = ref(0);
const unseen = ref(0);
const height = 38;
const filtered = computed(() => {
  if (!props.active) return [];
  const q = search.value.toLowerCase();
  return props.state.rows.filter(
    (row) =>
      (direction.value === 'All' || label(row) === direction.value) && (!q || row.text.toLowerCase().includes(q)),
  );
});
function label(row: Row) {
  return row.type === 'sent' ? 'Sent' : row.type === 'received' || row.type === 'binary' ? 'Received' : 'System';
}
const start = computed(() => Math.max(0, Math.floor(offset.value / height) - 5));
const visible = computed(() => filtered.value.slice(start.value, start.value + 100));
const formatted = computed(() => {
  if (!selected.value) return null;
  try {
    return formatJsonPreservingNumbers(selected.value.text);
  } catch {
    return null;
  }
});
function scroll() {
  const el = list.value;
  if (!el) return;
  offset.value = el.scrollTop;
  if (el.scrollHeight - el.clientHeight - el.scrollTop > 3) follow.value = false;
}
watch(
  () => props.state.nextId,
  (id, old) => {
    if (!follow.value) unseen.value += id - old;
  },
);
watch(
  [follow, () => filtered.value.at(-1)?.id, () => props.active],
  async () => {
    if (!props.active || !follow.value) return;
    unseen.value = 0;
    await nextTick();
    if (list.value) list.value.scrollTop = list.value.scrollHeight;
  },
  { immediate: true },
);
function clear() {
  const s = props.state;
  s.rows = [];
  s.bytes = s.dropped = unseen.value = 0;
  selected.value = null;
}
async function copy() {
  if (!selected.value) return;
  try {
    await navigator.clipboard.writeText(selected.value.text);
  } catch {
    window.$toast?.add({ severity: 'warn', summary: 'Copy unavailable', life: 2000 });
  }
}
function refill() {
  if (!selected.value) return;
  emit('refill', { format: formatted.value === null ? 'Text' : 'JSON', text: selected.value.text });
  selected.value = null;
}
</script>
<template>
  <div class="flex flex-col min-h-0 flex-1 border-t-4 border-surface-200 dark:border-surface-700">
    <div class="flex gap-3 items-center p-3 border-b border-surface-200 dark:border-surface-700">
      <b>Messages</b><small>{{ filtered.length }}</small>
      <select class="bg-transparent" v-model="direction" aria-label="Direction">
        <option v-for="d in ['All', 'Sent', 'Received', 'System']" :key="d">{{ d }}</option>
      </select>
      <InputText class="min-w-0 flex-1 max-w-72" v-model="search" placeholder="Search messages" size="small" />
      <label class="ml-auto flex items-center gap-1"
        ><input type="checkbox" v-model="follow" /> Follow {{ unseen ? '(+' + unseen + ')' : '' }}</label
      >
      <Button icon="pi pi-trash" label="Clear" text size="small" @click="clear" />
    </div>
    <small v-if="state.dropped" class="px-4 text-orange-600">{{ state.dropped }} older messages removed</small>
    <div ref="list" class="overflow-auto flex-1 min-h-0" @scroll="scroll">
      <p v-if="!filtered.length" class="text-center text-surface-500 py-8">
        {{ state.rows.length ? 'No matching messages' : 'No messages yet' }}
      </p>
      <div :style="{ height: filtered.length * height + 'px' }">
        <div :style="{ transform: 'translateY(' + start * height + 'px)' }">
          <button
            v-for="row in visible"
            :key="row.id"
            class="w-full flex gap-3 px-4 items-center text-left cursor-pointer border-b border-surface-100 dark:border-surface-800 hover:bg-surface-100 dark:hover:bg-surface-800"
            :style="{ height: height + 'px' }"
            @click="
              selected = row;
              pretty = true;
            "
          >
            <time class="font-mono text-xs text-surface-500">{{ row.time }}</time>
            <b
              class="text-xs w-20"
              :class="
                label(row) === 'Sent'
                  ? 'text-blue-500'
                  : label(row) === 'Received'
                    ? 'text-teal-600'
                    : 'text-surface-500'
              "
              >{{ label(row) === 'Sent' ? '↑' : label(row) === 'Received' ? '↓' : '•' }} {{ label(row) }}</b
            >
            <code class="flex-1 truncate" :class="{ 'text-red-500': row.type === 'failed' }"
              >{{ row.type === 'binary' ? 'Hex · ' : '' }}{{ row.text.slice(0, 500) }}</code
            >
            <small v-if="label(row) !== 'System'" class="text-surface-500">{{ row.size }} B</small
            ><i class="pi pi-angle-right"></i>
          </button>
        </div>
      </div>
    </div>
    <Dialog
      :visible="!!selected"
      @update:visible="selected = null"
      modal
      header="Message details"
      style="width: min(720px, 90vw)"
    >
      <template v-if="selected">
        <div class="flex items-center gap-3 mb-3">
          {{ selected.time }} · {{ label(selected) }}
          <span v-if="selected.type === 'binary'">Hex · first 256 bytes</span>
          <label v-if="formatted !== null"><input type="checkbox" v-model="pretty" /> Pretty</label>
          <Button label="Copy raw" size="small" severity="secondary" @click="copy" />
          <Button
            v-if="selected.type === 'received' || selected.type === 'sent'"
            label="Use as message"
            size="small"
            @click="refill"
          />
        </div>
        <pre class="whitespace-pre-wrap break-all">{{
          pretty ? (formatted ?? selected.text) : selected.text
        }}</pre>
      </template>
    </Dialog>
  </div>
</template>
