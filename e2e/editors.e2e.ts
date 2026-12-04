// 代码编辑器：请求 Body 编辑器（JsonEditor）和只读查看器（CodeEditor），均基于 Ace。

import { AceEditorHandle, expect, imeType, test } from './fixtures/app';

// 括号着色：按出现顺序列出 "字符层级"，例如 {0 [1
const bracketColors = (host: import('@playwright/test').Locator) => host.locator('.ace_rainbow').evaluateAll(spans =>
  spans.map(span => span.textContent + (span.className.match(/ace_rainbow-(\w+)/)?.[1] ?? '')));

test.describe('request body editor', () => {
  let editor: AceEditorHandle;

  test.beforeEach(async ({ app, page }) => {
    await app.open();
    await app.setGlobalVariables({ token: 'abc123' });
    await app.newRequest();
    await app.selectBodyType('json');
    editor = new AceEditorHandle(page, app.request.locator('.json-editor-container'));
    await editor.waitReady();
  });

  test('bulk edits params, headers and both form body types with colon-separated rows', async ({ app }) => {
    const expectValueColumnAligned = async (rowSelector: string) => {
      const header = app.requestPanel.locator('.ak-key-value-table-header:visible > div').nth(2);
      const valueCell = app.requestPanel.locator(`${rowSelector}:visible`).first();
      await expect(header).toBeVisible();
      const [headerBox, valueBox] = await Promise.all([header.boundingBox(), valueCell.boundingBox()]);
      expect(headerBox).not.toBeNull();
      expect(valueBox).not.toBeNull();
      expect(Math.abs(headerBox!.x - valueBox!.x)).toBeLessThan(2);
    };

    await app.url.fill('https://api.example.com/items');
    await app.url.press('Tab');
    await app.requestTab('Params');
    await expectValueColumnAligned('input[placeholder="Value"]');
    await expect(app.requestPanel.locator('.ak-key-value-bulk-edit-button:visible')).toHaveClass(/ak-mode-toggle-bulk/);
    await app.request.getByRole('button', { name: 'Bulk Edit' }).click();
    await expect(app.requestPanel.getByRole('button', { name: 'Key-Value Edit' })).toHaveClass(/ak-mode-toggle-key-value/);
    const paramsText = app.request.getByRole('textbox', { name: 'Query Params bulk edit' });
    await paramsText.fill('page: 2\nfilter: one:two');
    await expect(app.url).toHaveValue('https://api.example.com/items?page=2&filter=one:two');
    await app.request.getByRole('button', { name: 'Key-Value Edit' }).click();
    await expect(app.requestPanel.locator('input[placeholder="Key"]').first()).toHaveValue('page');
    await expect(app.requestPanel.locator('input[placeholder="Value"]').nth(1)).toHaveValue('one:two');

    await app.requestTab('Headers');
    await expectValueColumnAligned('input[placeholder="Value"]');
    await expect(app.requestPanel.locator('.ak-key-value-bulk-edit-button:visible')).toHaveClass(/ak-mode-toggle-bulk/);
    await app.request.getByRole('button', { name: 'Bulk Edit' }).click();
    await expect(app.requestPanel.getByRole('button', { name: 'Key-Value Edit' })).toHaveClass(/ak-mode-toggle-key-value/);
    const headersText = app.request.getByRole('textbox', { name: 'Headers bulk edit' });
    await headersText.fill('X-Test: first:second');
    await app.request.getByRole('button', { name: 'Key-Value Edit' }).click();
    await expect(app.requestPanel.locator('input[placeholder="Key"]').first()).toHaveValue('X-Test');
    await expect(app.requestPanel.locator('input[placeholder="Value"]').first()).toHaveValue('first:second');

    await app.selectBodyType('form-data');
    await expectValueColumnAligned('.form-data-row input[placeholder="Value"]');
    await expect(app.requestPanel.locator('.ak-key-value-bulk-edit-button:visible')).toHaveClass(/ak-mode-toggle-bulk/);
    await app.requestPanel.getByRole('button', { name: 'Bulk Edit' }).click();
    await expect(app.requestPanel.getByRole('button', { name: 'Key-Value Edit' })).toHaveClass(/ak-mode-toggle-key-value/);
    const formDataText = app.request.getByRole('textbox', { name: 'Form data bulk edit' });
    await formDataText.fill('name: Ada\nbio: one:two');
    await app.requestPanel.getByRole('button', { name: 'Key-Value Edit' }).click();
    await expect(app.requestPanel.locator('.form-data-row input[placeholder="Key"]:visible').first()).toHaveValue('name');
    await expect(app.requestPanel.locator('.form-data-row input[placeholder="Value"]:visible').nth(1)).toHaveValue('one:two');

    const uploadRow = app.requestPanel.locator('.form-data-row:visible').nth(2);
    await uploadRow.locator('input[placeholder="Key"]').fill('upload');
    await uploadRow.locator('.form-data-type-dropdown').click();
    await app.page.getByRole('option', { name: 'File', exact: true }).click();
    await app.requestPanel.getByRole('button', { name: 'Bulk Edit' }).click();
    await expect(formDataText).toHaveValue('name: Ada\nbio: one:two');
    await formDataText.fill('name: Ada\nbio: one:two\ncaption: kept');
    await app.requestPanel.getByRole('button', { name: 'Key-Value Edit' }).click();
    await expect(app.requestPanel.getByRole('button', { name: /Select File/ })).toBeVisible();

    await app.selectBodyType('x-www-form-urlencoded');
    await expectValueColumnAligned('input[placeholder="Value"]');
    await expect(app.requestPanel.locator('.ak-key-value-bulk-edit-button:visible')).toHaveClass(/ak-mode-toggle-bulk/);
    await app.requestPanel.getByRole('button', { name: 'Bulk Edit' }).click();
    await expect(app.requestPanel.getByRole('button', { name: 'Key-Value Edit' })).toHaveClass(/ak-mode-toggle-key-value/);
    const urlencodedText = app.request.getByRole('textbox', { name: 'URL-encoded bulk edit' });
    await urlencodedText.fill('grant_type: password\nscope: a:b');
    await app.requestPanel.getByRole('button', { name: 'Key-Value Edit' }).click();
    await expect(app.requestPanel.locator('input[placeholder="Key"]:visible').first()).toHaveValue('grant_type');
    await expect(app.requestPanel.locator('input[placeholder="Value"]:visible').nth(1)).toHaveValue('a:b');
  });

  test('keeps Ace shortcuts and lets ApiKit shortcuts through', async ({ app, page }) => {
    await editor.setDoc('{"a": 1}|');
    await page.keyboard.press('Control+/');
    expect(await editor.value()).toBe('// {"a": 1}');
    await page.keyboard.press('Control+/');
    await page.keyboard.press('Control+Shift+D');
    expect(await editor.value()).toBe('{"a": 1}\n{"a": 1}');

    const isDark = () => page.evaluate(() => document.documentElement.classList.contains('p-dark'));
    await page.keyboard.press('Control+Alt+D');
    expect(await isDark()).toBe(true);
    await page.keyboard.press('F1');
    const dialog = page.locator('.p-dialog:visible');
    await expect(dialog).toContainText('Keyboard Shortcuts');
    await expect(dialog).toContainText('Duplicate line or selection');
    expect(await editor.value()).toBe('{"a": 1}\n{"a": 1}');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // 选中集合树中的项时，切换主题不会复制它
    await app.run(() => window.__store('collections').createCollection('Theme'));
    const tree = page.locator('.p-tree').first();
    await tree.getByText('Theme', { exact: true }).click();
    await page.keyboard.press('Control+Alt+D');
    expect(await isDark()).toBe(false);
    await expect(tree.locator('.p-tree-node-content')).toHaveCount(1);
  });

  test('closes brackets and indents new lines', async ({ page }) => {
    await editor.setDoc('|');
    await page.keyboard.type('{');
    await page.keyboard.press('Enter');
    await page.keyboard.type('"a": [');
    expect(await editor.value()).toBe('{\n  "a": []\n}');
  });

  test('suggests variables after {{ and inserts the chosen one', async ({ page }) => {
    await editor.setDoc('{"auth": "|"}');
    await page.keyboard.type('{{to');
    await expect(page.locator('.ak-hint-label')).toHaveText(['token']);
    await expect(page.locator('.ak-hint-detail')).toHaveText(['= abc123']);
    await page.keyboard.press('Enter');
    await expect(page.locator('.ak-hints')).toHaveCount(0);
    await page.keyboard.type('X');
    expect(await editor.value()).toBe('{"auth": "{{token}}X"}');

    // 内置变量排在前面，方向键选择
    await editor.setDoc('{"t": |}');
    await page.keyboard.type('{{');
    const labels = page.locator('.ak-hint-label');
    await expect(labels.first()).toHaveText('$timestamp');
    await expect(labels.last()).toHaveText('token');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await editor.value()).toBe('{"t": {{$isoTimestamp}}}');
  });

  test('colours defined and undefined variables and shows values on hover', async ({ app, page }) => {
    await editor.setDoc('{"a": "{{token}}", "u": "{{missing}}", "b": {{token}}}|');
    const valid = app.request.locator('.ace_template.ace_valid');
    await expect(valid).toHaveCount(2);
    await expect(app.request.locator('.ace_template.ace_invalid')).toHaveCount(1);
    // Ace 的文字层不接收鼠标事件，按位置移动鼠标
    const box = await valid.first().boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(page.locator('.ak-var-hover-tip')).toHaveText('token = abc123');
  });

  test('shows parameter help for functions and closes it with Esc', async ({ page }) => {
    await editor.setDoc('{"s": "|"}');
    await page.keyboard.type('{{$sequence(');
    await expect(page.getByText('$sequence Parameters')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('$sequence Parameters')).toBeHidden();
  });

  test('keeps undo history after Beautify and syncs the request', async ({ app, page }) => {
    const compact = '{"a":1,"b":[1,2],"c":{"d":"{{token}}"}}';
    await editor.setDoc(compact + '|');
    await app.request.getByRole('button', { name: 'Beautify' }).click();
    await expect.poll(async () => (await editor.value()).split('\n').length).toBe(10);
    // 编辑内容同步到请求（防抖后写入 store 中的草稿）
    await expect.poll(() => app.run(() => {
      const store = window.__store('requests');
      const id = window.__store('appState').openRequests[0];
      return store.requests.get(id)?.body?.raw;
    })).toContain('"c": {');
    await page.keyboard.press('Control+z');
    expect(await editor.value()).toBe(compact);
  });

  test('Beautify scrolls the body back to the left edge', async ({ app }) => {
    const scrollLeft = () => editor.host.evaluate((el: any) => el.env.editor.renderer.getScrollLeft());
    const long = 'x'.repeat(400);
    // 光标停在长行末尾，编辑器横向滚动到了右侧；格式化后同一行仍是这条长行
    await editor.setDoc(`{\n"a":1,\n"b":2,\n"long":"${long}"}|`);
    await editor.host.evaluate((el: any) => el.env.editor.renderer.scrollCursorIntoView());
    await expect.poll(scrollLeft).toBeGreaterThan(0);
    await app.request.getByRole('button', { name: 'Beautify' }).click();
    await expect.poll(() => editor.value()).toBe(`{\n  "a": 1,\n  "b": 2,\n  "long": "${long}"\n}`);
    await expect.poll(scrollLeft).toBe(0);
    // 光标留在原来的行，移到行首；随后 Ctrl+Z 仍能直接撤回
    expect(await editor.host.evaluate((el: any) => el.env.editor.getCursorPosition())).toEqual({ row: 3, column: 0 });
  });

  test('Beautify completes missing commas, quotes and values', async ({ app }) => {
    await editor.setDoc("{a: 'x' \"b\": {} \"c\":}|");
    await app.request.getByRole('button', { name: 'Beautify' }).click();
    await expect.poll(() => editor.value()).toBe('{\n  "a": "x",\n  "b": {},\n  "c": null\n}');
  });

  test('blocks sending an invalid JSON body and moves the cursor to the error', async ({ app, page }) => {
    await app.url.fill('https://api.example.com/items');
    await app.selectBodyType('json');
    await editor.setDoc('{\n  "a": 1\n  "b": "{{token}}"\n}');
    await app.requestTab('Headers');
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(page.locator('.p-toast-message', { hasText: 'Invalid JSON Body' })).toContainText('Comma expected (line 3, column 3)');
    // 跳回 Body 页签并把光标放到出错位置
    await expect.poll(() => editor.host.evaluate((el: any) => el.env.editor.getCursorPosition())).toEqual({ row: 2, column: 2 });
    expect(await app.run(() => window.__sent.length)).toBe(0);

    await editor.setDoc('{\n  "a": 1,\n  "b": "{{token}}"\n}');
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => app.run(() => window.__sent[0]?.body))
      .toBe('{\n  "a": 1,\n  "b": "abc123"\n}');
  });

  test('opens the ApiKit search box on Ctrl+F and highlights matches', async ({ app, page }) => {
    await editor.setDoc('{"auth": "a", "name": "abc"}|');
    await page.keyboard.press('Control+f');
    await expect(page.locator('input:focus')).toHaveAttribute('placeholder', 'Search...');
    await page.keyboard.type('a');
    await expect(app.request.locator('.ak-search-match, .ak-search-match-current')).toHaveCount(4);
    await expect(app.request.locator('.ak-search-match-current')).toHaveCount(1);
  });

  test('focuses the search box of the current request when several are open', async ({ app, page }) => {
    await editor.setDoc('{"a": 1}|');
    await page.keyboard.press('Control+f');
    await expect(page.locator('input:focus')).toHaveAttribute('placeholder', 'Search...');

    await app.newRequest();
    await app.selectBodyType('json');
    const second = new AceEditorHandle(page, app.request.locator('.json-editor-container'));
    await second.waitReady();
    await second.setDoc('{"bb": 2}|');
    await page.keyboard.press('Control+f');
    await expect(app.request.getByPlaceholder('Search...')).toBeFocused();
    await page.keyboard.type('b');
    await expect(app.request.getByPlaceholder('Search...')).toHaveValue('b');
    await expect(app.request.locator('.ak-search-match, .ak-search-match-current')).toHaveCount(2);
  });

  test('searches with regular expressions that can match empty text', async ({ app, page }) => {
    await editor.setDoc('{"a": "baab"}|');
    await page.keyboard.press('Control+f');
    await app.request.getByTitle('Use regular expression').click();
    await app.request.getByPlaceholder('Search...').fill('a*');
    await expect(app.request.locator('.ak-search-match, .ak-search-match-current')).toHaveCount(2);
    await app.request.getByPlaceholder('Search...').fill('^');
    await expect(app.request.locator('.ak-search-match, .ak-search-match-current')).toHaveCount(0);
  });

  test('keeps Chinese IME input, punctuation and the first character after focus', async ({ app, page }) => {
    await editor.setDoc('{"cn": "|"}');
    await imeType(page, 'nihao', '你好');
    await imeType(page, 'shijie', '世界');
    await page.keyboard.insertText('，。');
    await imeType(page, 'ceshi', '测试');
    expect(await editor.value()).toBe('{"cn": "你好世界，。测试"}');
    await expect(page.locator('.ak-hints')).toHaveCount(0);

    await app.requestTab('Params');
    await app.requestTab('Body');
    await editor.setDoc('|');
    await imeType(page, 'zhong', '中');
    await imeType(page, 'wen', '文');
    expect(await editor.value()).toBe('中文');

    // 在 {{ 中用输入法：组字期间不弹出补全
    await editor.setDoc('{"v": "|"}');
    await page.keyboard.type('{{');
    await imeType(page, 'bianliang', '变量');
    expect(await editor.value()).toBe('{"v": "{{变量"}');
  });

  test('replaces the selection when typing with a Chinese IME', async ({ page }) => {
    const selectOld = () => editor.host.evaluate((el: any) => el.env.editor.selection.selectWordRight());
    const textarea = editor.host.locator('textarea');
    // 输入法看到的 textarea 不带选中：组字按无选中的方式进行，compositionstart 的 data 为空，
    // 拼音不会写进文档（Windows 上会样式错乱、多出空格或点、Enter 上屏后内容变空）
    await textarea.evaluate((el: HTMLTextAreaElement) => {
      el.addEventListener('compositionstart', (event) => { el.dataset.compositionData = event.data; });
    });
    await editor.setDoc('{"cn": "|old"}');
    await selectOld();
    await expect.poll(() => textarea.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBe(0);

    const cdp = await page.context().newCDPSession(page);
    for (const text of ['s', 'sh', 'shui']) {
      await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      expect(await editor.value()).toBe('{"cn": "old"}');
    }
    expect(await textarea.getAttribute('data-composition-data')).toBe('');
    await cdp.send('Input.insertText', { text: '谁' });
    expect(await editor.value()).toBe('{"cn": "谁"}');
    await cdp.send('Input.imeSetComposition', { text: 'zhidao', selectionStart: 6, selectionEnd: 6 });
    expect(await editor.value()).toBe('{"cn": "谁"}');
    await cdp.send('Input.insertText', { text: '知道' });
    expect(await editor.value()).toBe('{"cn": "谁知道"}');
    // 撤销时恢复选中内容，不会出现拼音
    await page.keyboard.press('Control+z');
    expect(await editor.value()).toBe('{"cn": "old"}');

    // 按 Enter 直接上屏拼音字母
    await editor.setDoc('{"cn": "|old"}');
    await selectOld();
    await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Input.insertText', { text: 'ni' });
    await cdp.detach();
    expect(await editor.value()).toBe('{"cn": "ni"}');

    // 普通键盘输入仍然替换选中内容
    await editor.setDoc('{"cn": "|old"}');
    await selectOld();
    await page.keyboard.type('new');
    expect(await editor.value()).toBe('{"cn": "new"}');
  });

  test('colors brackets and XML tags by nesting level', async ({ app, page }) => {
    await editor.setDoc('{"a": [{"b": [1]}],\n "c": "[{}]"}|');
    await expect.poll(() => bracketColors(editor.host)).toEqual(['{0', '[1', '{2', '[0', ']0', '}2', ']1', '}0']);
    // 前面多一层后，后面的行跟着重新着色；多出来的右括号标红
    await editor.setDoc('|"x": 1}\n}');
    await expect.poll(() => bracketColors(editor.host)).toEqual(['}unmatched', '}unmatched']);
    await page.keyboard.type('{');
    await expect.poll(() => bracketColors(editor.host)).toEqual(['{0', '}0', '}unmatched']);
    expect(await editor.value()).toBe('{"x": 1}\n}');

    await app.selectBodyType('xml');
    await editor.setDoc('<root>\n  <item a="1"/>\n  <item>v</item>\n</root>|');
    await expect.poll(() => bracketColors(editor.host)).toEqual(['<0', '>0', '<1', '/>1', '<1', '>1', '</1', '>1', '</0', '>0']);
  });

  test('closes XML tags and expands Enter between them', async ({ app, page }) => {
    await app.selectBodyType('xml');
    await editor.setDoc('|');
    await page.keyboard.type('<root>');
    expect(await editor.value()).toBe('<root></root>');
    await page.keyboard.press('Enter');
    expect(await editor.value()).toBe('<root>\n  \n</root>');
    await page.keyboard.type('<item a="1">v');
    expect(await editor.value()).toBe('<root>\n  <item a="1">v</item>\n</root>');
  });
});

test.describe('response viewer', () => {
  test.beforeEach(async ({ app }) => {
    await app.open();
    await app.newRequest();
    await app.url.fill('https://api.example.com/items');
  });

  test('shows JSON responses with folding, search and dark mode', async ({ app, page }) => {
    await app.setMockResponse({ body: JSON.stringify({ id: 42, name: 'ApiKit', tags: ['a', 'b'], nested: { ok: true, n: null } }, null, 2) });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    const viewer = app.request.locator('.code-editor-container').first();
    await expect(viewer.locator('.ace_line').first()).toHaveText('{');
    await expect(viewer.locator('.ace_variable', { hasText: '"name"' })).toHaveCount(1);
    await expect(viewer.locator('.ace_constant.ace_language.ace_null')).toHaveCount(1);
    await expect(viewer.locator('.ace_fold-widget')).toHaveCount(3);

    await viewer.click({ position: { x: 200, y: 40 } });
    // 只读查看器中按键不弹出提示
    await page.keyboard.type('x');
    await expect(page.getByText('Editing is disabled')).toHaveCount(0);
    await page.keyboard.press('Control+f');
    await expect(page.locator('input:focus')).toHaveAttribute('placeholder', 'Search...');
    await page.keyboard.type('a');
    await expect(viewer.locator('.ak-search-match, .ak-search-match-current')).toHaveCount(4);
    await page.keyboard.press('Escape');

    await page.evaluate(() => document.documentElement.classList.add('p-dark'));
    await expect(viewer.locator('.ace_editor')).toHaveClass(/ace-apikit-dark/);
  });

  test('colors brackets in JSON and XML responses by nesting level', async ({ app }) => {
    const viewer = app.request.locator('.code-editor-container').first();
    await app.setMockResponse({ body: '{"list": [{"id": 1}]}' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => bracketColors(viewer)).toEqual(['{0', '[1', '{2', '}2', ']1', '}0']);

    await app.setMockResponse({ contentType: 'application/xml', body: '<root><item/></root>' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => bracketColors(viewer)).toEqual(['<0', '>0', '<1', '/>1', '</0', '>0']);
  });

  test('focuses the response search box of the current request when several are open', async ({ app, page }) => {
    await app.setMockResponse({ body: '{"a": 1}' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await app.request.locator('.code-editor-container').first().click({ position: { x: 100, y: 10 } });
    await page.keyboard.press('Control+f');
    await expect(page.locator('input:focus')).toHaveAttribute('placeholder', 'Search...');

    await app.newRequest();
    await app.url.fill('https://api.example.com/other');
    await app.setMockResponse({ body: '{"bb": 2}' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await app.request.locator('.code-editor-container').first().click({ position: { x: 100, y: 10 } });
    await page.keyboard.press('Control+f');
    await expect(app.request.getByPlaceholder('Search...')).toBeFocused();
    await page.keyboard.type('b');
    await expect(app.request.getByPlaceholder('Search...')).toHaveValue('b');
  });

  test('shows XML responses and large responses quickly', async ({ app }) => {
    await app.setMockResponse({ contentType: 'application/xml', body: '<?xml version="1.0"?>\n<root id="1">\n  <item>hello</item>\n</root>' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    const viewer = app.request.locator('.code-editor-container').first();
    await expect(viewer.locator('.ace_meta.ace_tag.ace_tag-name', { hasText: 'item' }).first()).toBeVisible();

    const items = Array.from({ length: 12000 }, (_, i) => ({ id: i, name: `item ${i}` }));
    await app.setMockResponse({ body: JSON.stringify(items) });
    const started = Date.now();
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(viewer.getByText('"item 0"')).toBeVisible();
    expect(Date.now() - started).toBeLessThan(5000);
    // 只渲染可见的行
    expect(await viewer.locator('.ace_line').count()).toBeLessThan(200);
  });

  test('shows request and response bodies in the Console', async ({ app, page }) => {
    await app.setMockResponse({ body: '{"small":true}' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await page.locator('footer').getByRole('tab', { name: 'Console' }).click();
    await page.locator('span.flex-1.truncate:visible', { hasText: 'api.example.com/items' }).first().click();
    const body = page.locator('.code-editor-container-auto-height');
    await expect(body).toHaveCount(1);
    await expect(body).toContainText('{"small":true}');

    // 格式化按钮在格式化和原文之间切换，只改变显示
    await expect(body.locator('.ace_line')).toHaveCount(1);
    await page.getByRole('button', { name: 'Format response body' }).click();
    await expect(body.locator('.ace_line')).toHaveCount(3);
    await expect(body.locator('.ace_line').nth(1)).toHaveText('  "small": true');
    await page.getByRole('button', { name: 'Show original response body' }).click();
    await expect(body.locator('.ace_line')).toHaveCount(1);
    await expect(body).toContainText('{"small":true}');
  });

  test('scrolls a long single-line Console body at its default width', async ({ app, page }) => {
    const response = JSON.stringify({ message: 'x'.repeat(400), end: true });
    await app.setMockResponse({ body: response });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    const footer = page.locator('footer');
    await footer.getByRole('tab', { name: 'Console' }).click();
    await footer.locator('span.flex-1.truncate', { hasText: 'api.example.com/items' }).first().click();

    const body = footer.locator('.code-editor-container-auto-height');
    await expect(body.locator('.ace_line')).toHaveText(response);
    const scrollbar = body.locator('.ace_scrollbar-h');
    await expect(scrollbar).toBeVisible();
    await expect.poll(() => scrollbar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    const content = body.locator('.ace_content');
    const initialLeft = await content.evaluate(el => el.getBoundingClientRect().left);
    await body.locator('.ace_scroller').hover();
    await page.mouse.wheel(600, 0);
    await expect.poll(() => content.evaluate(el => el.getBoundingClientRect().left)).toBeLessThan(initialLeft);
  });

  test('stores log bodies in their own files and reads them when expanding or reopening', async ({ app, page }) => {
    await app.request.locator('.p-select-label, .p-dropdown-label').first().click();
    await page.getByRole('option', { name: 'POST', exact: true }).click();
    await app.selectBodyType('json');
    const editor = new AceEditorHandle(page, app.request.locator('.json-editor-container'));
    await editor.waitReady();
    await editor.setDoc('{"order":7}|');
    await app.setMockResponse({ body: '{"created":true}' });
    await app.request.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(app.request.locator('.code-editor-container').first()).toContainText('"created"');

    // 索引中只有摘要，body 在每条日志自己的文件中
    await app.run(() => Promise.all([window.__store('consoleLogs').flush(), window.__store('history').flush()]));
    const stored = await app.run(() => {
      const files = Object.fromEntries(window.__files);
      const pick = (dir: string) => Object.keys(files).filter(path => path.startsWith(`/tmp/apikit/history/${dir}/`)).map(path => JSON.parse(files[path]));
      return {
        consoleIndex: files['/tmp/apikit/history/console-logs.json'],
        historyIndex: files['/tmp/apikit/history/history.json'],
        consoleBodies: pick('console-bodies'),
        historyBodies: pick('history-bodies'),
      };
    });
    expect(stored.consoleIndex).not.toContain('created');
    expect(stored.historyIndex).not.toContain('order');
    expect(stored.consoleBodies).toEqual([{ requestBody: '{"order":7}', responseBody: '{"created":true}' }]);
    expect(stored.historyBodies).toEqual([{ body: '{"order":7}' }]);

    await page.locator('footer').getByRole('tab', { name: 'Console' }).click();
    await page.locator('span.flex-1.truncate:visible', { hasText: 'api.example.com/items' }).first().click();
    const bodies = page.locator('.code-editor-container-auto-height');
    await expect(bodies).toHaveCount(2);
    await expect(bodies.first()).toContainText('{"order":7}');
    await expect(bodies.last()).toContainText('{"created":true}');

    // 从 History 重新打开请求时读取请求体
    await page.locator('aside.sidebar').getByRole('tab', { name: 'History' }).click();
    await page.locator('aside.sidebar').getByText('https://api.example.com/items').first().dblclick();
    await expect(app.url).toHaveValue('https://api.example.com/items');
    await app.requestTab('Body');
    await expect(app.requestPanel.locator('.ace_content')).toContainText('{"order":7}');
  });
});
