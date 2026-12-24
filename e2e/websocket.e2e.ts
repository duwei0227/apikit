import { expect, test } from './fixtures/app';

test('creates a WebSocket request without changing the default HTTP button', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button',{name:'Choose request type'}).click();
  await page.getByText('WebSocket Request',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Connect', exact:true})).toBeVisible();
  await page.locator('.toolbar').getByText('New Request').click();
  await expect(app.url).toBeVisible();
});

test('saves a collection socket and keeps the connection while switching tabs', async ({app,page})=>{
  await app.open();
  await app.run(async()=>{await window.__store('collections').createCollection('Streams');});
  await page.locator('.p-tree').getByText('Streams',{exact:true}).click({button:'right'});
  await page.getByText('Add WebSocket Request',{exact:true}).click();
  const ws=page.locator('.ws:visible');
  await ws.getByPlaceholder('wss://example.com/socket').fill('ws://localhost:9001/echo?key=1');
  await ws.getByText('Params',{exact:true}).click();
  await expect(ws.getByPlaceholder('Key').first()).toHaveValue('key');
  await ws.getByText('Message',{exact:true}).click();
  await ws.getByRole('button',{name:'Save',exact:true}).click();
  await ws.getByRole('button',{name:'Connect',exact:true}).click();
  await expect(ws.getByText('Disconnect',{exact:true})).toBeVisible();
  await ws.locator('.ace_content').first().click();
  await page.keyboard.type('hello');
  await ws.getByRole('button',{name:'Send',exact:true}).click();
  await expect(ws.locator('code')).toHaveCount(3);
  await app.newRequest();
  await page.locator('.content-tab-close').last().click();
  await expect(ws.getByText('Disconnect',{exact:true})).toBeVisible();
  await ws.getByText('Disconnect',{exact:true}).click();
  await expect(ws.getByText('Connect',{exact:true})).toBeVisible();
  const saved=await app.run(async()=>{
    const ref=window.__store('collections').collections.find((c:{name:string})=>c.name==='Streams').requests[0];
    return window.__store('requests').loadSavedRequest(ref.id);
  });
  expect(saved).toMatchObject({kind:'websocket',url:'ws://localhost:9001/echo?key=1'});
  expect(JSON.stringify(saved)).not.toContain('hello');
});

test('Ctrl+N opens a protocol picker and reconnecting never replays messages',async({app,page})=>{
  await app.open('dark');
  await page.keyboard.press('Control+n');
  const picker=page.getByRole('dialog');
  await expect(picker.getByText('HTTP Request',{exact:true})).toBeVisible();
  await picker.getByText('WebSocket Request',{exact:true}).click();
  const ws=page.locator('.ws:visible');
  await ws.getByPlaceholder('wss://example.com/socket').fill('wss://echo.example.com');
  await ws.getByRole('button',{name:'Connect',exact:true}).click();
  await ws.getByLabel('Message type').selectOption('JSON');
  await ws.getByRole('button',{name:'Send',exact:true}).click();
  await expect(ws.getByRole('alert')).toContainText('Invalid JSON');
  await ws.getByRole('button',{name:'Disconnect',exact:true}).click();
  await ws.getByRole('button',{name:'Connect',exact:true}).click();
  await expect(ws.locator('code')).toHaveCount(3);
  expect(await app.run(()=>window.__invokes.filter(([cmd])=>cmd==='ws_send').length)).toBe(0);
});

test('closing with Save preserves a readable timeout and updates the collection reference',async ({app,page})=>{
  await app.open();
  await app.run(async()=>{await window.__store('collections').createCollection('Updates');});
  await page.locator('.p-tree').getByText('Updates',{exact:true}).click({button:'right'});
  await page.getByText('Add WebSocket Request',{exact:true}).click();
  const ws=page.locator('.ws:visible');
  await ws.getByLabel('Request name').fill('Renamed stream');
  await ws.getByText('Settings',{exact:true}).click();
  await ws.locator('input[type=number]').fill('');
  await page.locator('.content-tab-close').last().click();
  await page.locator('.p-dialog').getByRole('button',{name:'Save',exact:true}).click();
  await expect(ws).toHaveCount(0);
  const data=await app.run(async()=>{
    const ref=window.__store('collections').collections[0].requests[0];
    const req=await window.__store('requests').loadSavedRequest(ref.id);
    return {name:ref.name,timeout:req.websocket.timeoutMs};
  });
  expect(data).toEqual({name:'Renamed stream',timeout:10000});
});
