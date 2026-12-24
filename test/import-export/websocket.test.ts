import { expect, it, vi } from 'vitest';
import { ImportExportService } from '@/services/import-export';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { createTemporaryRequest, createTemporaryWebSocketRequest } from '@/utils/temporaryRequest';
import { copyFolderStructure, createCopyIdMaps } from '@/utils/collectionTree';
import type { Collection } from '@/types/models';

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async () => '/export.json', open: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ writeTextFile: vi.fn(), readTextFile: vi.fn() }));

it('preserves nested WebSocket references in ApiKit and excludes them from Postman', async () => {
  const ws = createTemporaryWebSocketRequest();
  ws.websocket.templates.push({ name: 'Ping', format: 'Text', text: 'ping' });
  const http = createTemporaryRequest({ name: 'Login' });
  const collection: Collection = {
    id: 'mixed',
    name: 'Mixed',
    createdAt: '',
    updatedAt: '',
    requests: [{ id: http.id, name: http.name, method: http.method, url: '' }],
    folders: [
      {
        id: 'feed',
        name: 'Feed',
        folders: [],
        requests: [{ id: ws.id, name: ws.name, kind: ws.kind, method: ws.method, url: '' }],
      },
    ],
  };
  const copy = copyFolderStructure(collection.folders[0], createCopyIdMaps());
  expect(copy.requests[0]).toMatchObject({ kind: 'websocket', method: 'WS' });
  const service = new ImportExportService();
  const bundle = { collections: [collection], requests: [ws, http], workflows: [] };
  await service.exportBundle(bundle, 'apikit');
  const imported = service.parseImportData(JSON.parse(vi.mocked(writeTextFile).mock.calls[0][1] as string));
  const folder = imported.collections[0].folders[0];
  expect(imported.requests.find((r) => r.kind === 'websocket')).toMatchObject({
    id: folder.requests[0].id,
    folderId: folder.id,
    websocket: ws.websocket,
  });
  await service.exportBundle(bundle, 'postman');
  const postman = vi.mocked(writeTextFile).mock.calls[1][1];
  expect(postman).toContain('Login');
  expect(postman).not.toContain(ws.name);
});
