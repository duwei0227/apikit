<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import type { Request, Collection, WsMessage } from '@/types/models';
import { useRequestSave, type RequestSaveData } from '@/composables/useRequestSave';
import { useKeyValueRows } from '@/composables/useKeyValueRows';
import { cloneJson } from '@/utils/clone';
import { createEmptyKeyValue } from '@/utils/requestFactory';
import { parseRequestUrl, serializeRequestUrl } from '@/utils/urlQuery';
import { beautifyJsonText } from '@/utils/beautifyJson';
import { useEnvironmentsStore } from '@/stores/environments';
import { useWebSockets } from '@/stores/websocket';
import { handshake, outgoingText } from '@/services/websocket/model';
import { createVariableResolver, getAvailableVariables } from '@/services/variables/resolver';
import VariableInput from './VariableInput.vue';
import RequestAuthEditor from './RequestAuthEditor.vue';
import RequestHeadersEditor from './RequestHeadersEditor.vue';
import CodeEditor from './CodeEditor.vue';
import SaveRequestDialog from './SaveRequestDialog.vue';
import WebSocketMessages from './WebSocketMessages.vue';

const props = defineProps<{ request: Request; collections: Collection[]; isActive: boolean }>();
const emit = defineEmits<{ 'update:request': [request: Request]; 'save-request': [payload: RequestSaveData] }>();
const draft = ref(cloneJson(props.request));
const config = computed(() => draft.value.websocket!);
// Keep incomplete numeric input out of the autosaved request.
const timeoutInput = ref(String(config.value.timeoutMs));
function editTimeout(event: Event) {
  const input = event.target as HTMLInputElement;
  timeoutInput.value = input.value;
  if (input.validity.valid && Number.isInteger(input.valueAsNumber)) config.value.timeoutMs = input.valueAsNumber;
}
const sockets = useWebSockets();
const id = draft.value.id;
const state = sockets.attach(id);
const locked = computed(() => state.phase !== 'Disconnected');
const connected = computed(() => state.phase === 'Connected');
const env = useEnvironmentsStore();
const variables = computed(() => getAvailableVariables());
let snapshot: Record<string, string> = {};
const environment = ref<string | null>(null);
const page = ref('Message');
const temporary = ref<WsMessage | null>(null);
const message = computed(() => temporary.value ?? config.value.message);
const templateName = ref('');
const showTemplate = ref(false);
const details = ref(false);
const error = ref('');
const now = ref(Date.now());
const timer = setInterval(() => {
  if (props.isActive && connected.value) now.value = Date.now();
}, 1000);
const elapsed = computed(() => new Date(Math.max(0, now.value - state.started)).toISOString().slice(11, 19));
onUnmounted(() => {
  clearInterval(timer);
  sockets.detach(id);
});

watch(
  () => props.request.name,
  (name) => (draft.value.name = name),
);
watch(draft, (value) => emit('update:request', value), { deep: true, flush: 'sync' });
const {
  showSaveDialog,
  saveDialogName,
  saveDialogCollection,
  saveDialogFolder,
  handleSaveClick,
  openSaveDialog,
  onDialogSave,
} = useRequestSave({
  props,
  localRequest: draft,
  buildTestsConfig: () => draft.value.tests,
  emitSave: (payload) => emit('save-request', cloneJson(payload)),
});
defineExpose({ openSaveDialog });

function urlChanged(url: string) {
  if (locked.value) return;
  draft.value.url = url;
  draft.value.params = [...parseRequestUrl(url).params, createEmptyKeyValue()];
}
const params = useKeyValueRows({
  getRows: () => draft.value.params,
  createRow: createEmptyKeyValue,
  removeStrategy: 'replaceLast',
  onAfterChange: () => {
    const { baseUrl, fragment } = parseRequestUrl(draft.value.url);
    draft.value.url = serializeRequestUrl(baseUrl, draft.value.params, { fragment });
  },
});
function removeParam(i: number) {
  params.remove(i);
  params.onChange();
}
function toggle() {
  error.value = '';
  if (locked.value) return sockets.close(id);
  try {
    snapshot = { ...env.getAllAvailableVariables };
    environment.value = env.activeEnvironmentId;
    const options = handshake(draft.value, createVariableResolver({ snapshot }));
    page.value = 'Message';
    void sockets.connect(id, options);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function send() {
  if (!connected.value) return;
  error.value = '';
  try {
    await sockets.send(id, outgoingText(message.value, createVariableResolver({ snapshot })));
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not send. Check the connection or retry.';
  }
}
function shortcut(e: KeyboardEvent) {
  if (props.isActive && page.value === 'Message' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    void send();
  }
}
function format() {
  try {
    message.value.text = beautifyJsonText(message.value.text);
    error.value = '';
  } catch {
    error.value = 'Invalid JSON';
  }
}
function saveTemplate() {
  const name = templateName.value.trim();
  if (!name) return;
  config.value.templates.push({ name, format: message.value.format, text: message.value.text });
  templateName.value = '';
  showTemplate.value = false;
}
function loadTemplate(e: Event) {
  const select = e.target as HTMLSelectElement;
  const item = config.value.templates[Number(select.value)];
  temporary.value = null;
  config.value.message = { format: item.format, text: item.text };
  select.value = '';
}
function refill(value: WsMessage) {
  temporary.value = value;
  page.value = 'Message';
}
</script>

<template>
  <div
    class="ws flex flex-col h-full min-w-0 text-sm text-surface-900 dark:text-surface-100"
    @keydown.capture="shortcut"
  >
    <div class="flex items-center gap-2 px-4 pt-3">
      <InputText class="flex-1 min-w-0" size="small" v-model="draft.name" aria-label="Request name" />
      <Button label="Save" icon="pi pi-save" size="small" severity="secondary" @click="handleSaveClick" />
    </div>
    <div class="flex items-center gap-2 px-4 py-2">
      <b class="rounded px-3 py-2 bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">WS</b>
      <div class="flex-1 min-w-0" :inert="locked">
        <VariableInput
          :model-value="draft.url"
          @update:model-value="urlChanged"
          :available-variables="variables"
          placeholder="wss://example.com/socket"
        />
      </div>
      <Button
        :label="
          connected ? 'Disconnect' : state.phase === 'Connecting' ? 'Cancel' : locked ? 'Closing…' : 'Connect'
        "
        :disabled="state.phase === 'Closing'"
        size="small"
        @click="toggle"
      />
    </div>
    <div class="flex items-center gap-4 px-4 pb-2 text-xs text-surface-500">
      <strong :class="{ 'text-emerald-600': connected }">● {{ state.phase }}</strong>
      <span v-if="connected">{{ elapsed }}</span>
      <span class="text-blue-500">↑ {{ state.sent }} sent</span
      ><span class="text-teal-600">↓ {{ state.received }} received</span>
      <span v-if="locked && environment !== env.activeEnvironmentId" class="text-orange-600"
        >Reconnect to switch environment</span
      >
      <button v-if="state.details" class="ml-auto cursor-pointer" @click="details = true">
        Handshake details ›
      </button>
    </div>
    <div v-if="error" role="alert" class="text-red-500 px-4 pb-2">{{ error }}</div>
    <div class="flex gap-4 border-y border-surface-200 dark:border-surface-700 px-4">
      <button
        v-for="item in ['Message', 'Params', 'Headers', 'Auth', 'Settings']"
        :key="item"
        @click="page = item"
        class="py-2 cursor-pointer border-b-2"
        :class="page === item ? 'font-semibold' : 'border-transparent text-surface-500'"
      >
        {{ item }}
      </button>
    </div>
    <div class="composer flex flex-col min-h-32 px-4 py-2 gap-2 overflow-auto">
      <template v-if="page === 'Message'">
        <div class="flex gap-2 items-center flex-wrap">
          <select v-model="message.format" aria-label="Message type">
            <option>Text</option>
            <option>JSON</option>
          </select>
          <select aria-label="Saved messages" @change="loadTemplate">
            <option value="" disabled selected>Saved messages</option>
            <option v-for="(t, i) in config.templates" :key="i" :value="i">{{ t.name }}</option>
          </select>
          <Button severity="secondary" label="Save message" size="small" @click="showTemplate = true" />
          <button v-if="temporary" class="text-orange-600 cursor-pointer" @click="temporary = null">
            Temporary · Restore draft
          </button>
          <Button v-if="message.format === 'JSON'" text label="Format" size="small" @click="format" />
          <Button
            class="ml-auto"
            label="Send"
            size="small"
            icon="pi pi-send"
            :disabled="!connected"
            @click="send"
          />
        </div>
        <CodeEditor
          v-model="message.text"
          :language="message.format === 'JSON' ? 'json' : 'text'"
          class="ws-editor flex-1 border border-surface-200 dark:border-surface-700 rounded"
        />
      </template>
      <template v-else>
        <small v-if="locked" class="text-surface-500">Disconnect to edit handshake settings.</small>
        <div :inert="locked" :class="{ 'opacity-70': locked }">
          <div v-if="page === 'Params'">
            <div v-for="(p, i) in draft.params" :key="i" class="flex items-center gap-2 mb-2">
              <input type="checkbox" v-model="p.enabled" @change="params.onChange" />
              <VariableInput
                class="flex-1"
                v-model="p.key"
                placeholder="Key"
                :available-variables="variables"
                @update:model-value="params.onChange"
              />
              <VariableInput
                class="flex-1"
                v-model="p.value"
                placeholder="Value"
                :available-variables="variables"
                @update:model-value="params.onChange"
              />
              <Button icon="pi pi-times" aria-label="Delete parameter" text size="small" @click="removeParam(i)" />
            </div>
          </div>
          <RequestHeadersEditor
            v-else-if="page === 'Headers'"
            v-model:headers="draft.headers"
            :available-variables="variables"
          />
          <RequestAuthEditor
            v-else-if="page === 'Auth'"
            v-model:auth="draft.auth"
            :available-variables="variables"
          />
          <div v-else class="grid gap-3 py-2">
            <label
              >Handshake timeout (ms)
              <input
                type="number"
                min="1"
                max="120000"
                :value="timeoutInput"
                @input="editTimeout"
                @blur="timeoutInput = String(config.timeoutMs)"
            /></label>
            <label
              >Subprotocols <InputText size="small" v-model="config.protocols" placeholder="chat, events"
            /></label>
          </div>
        </div>
      </template>
    </div>
    <WebSocketMessages :state="state" :active="isActive" @refill="refill" />
    <Dialog v-model:visible="details" modal header="Handshake details">
      <pre>{{ state.details }}</pre>
    </Dialog>
    <Dialog v-model:visible="showTemplate" modal header="Save message">
      <form class="flex gap-2" @submit.prevent="saveTemplate">
        <InputText placeholder="Message name" v-model="templateName" autofocus />
        <Button label="Add" type="submit" :disabled="!templateName.trim()" />
      </form>
    </Dialog>
    <SaveRequestDialog
      v-model:visible="showSaveDialog"
      :collections="collections"
      :initial-name="saveDialogName"
      :initial-collection="saveDialogCollection"
      :initial-folder="saveDialogFolder"
      @save="onDialogSave"
    />
  </div>
</template>
<style scoped>
.composer {
  height: 38%;
  max-height: calc(100% - 300px);
  resize: vertical;
  flex-shrink: 0;
}
.ws-editor.code-editor-container {
  min-height: 70px;
}
select,
input[type='number'] {
  padding: 5px 8px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 6px;
  background: var(--p-content-background);
}
</style>
