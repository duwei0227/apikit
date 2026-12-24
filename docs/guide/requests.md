# 发送请求

点击 **New Request**（或按 `Ctrl+N`）新建请求。每个打开的请求在自己的标签页中编辑，未保存的修改在标签上显示圆点，点击 **Save**（或按 `Ctrl+S`）保存。

![请求编辑器](/screenshots/request.png)

## 方法和 URL

在方法下拉框中选择 GET、POST、PUT、DELETE、PATCH、HEAD 或 OPTIONS，在旁边输入 URL。URL 中的查询参数和 **Params** 标签页互相同步：在 URL 里改参数，Params 随之更新；在 Params 里改，URL 也会更新。

URL、参数、请求头、请求体和鉴权中都可以使用 `{{变量}}`，见[变量](./variables)。

## 请求头（Headers）

每行一个请求头，勾选框控制是否发送。请求体类型会自动设置 `Content-Type`，在 Headers 中手动填写的 `Content-Type` 优先。
点击表格右侧的 **Bulk Edit** 可切换到文本批量编辑，每行填写 `key: value`；点击 **Key-Value Edit** 返回表格。Params、form-data 和 x-www-form-urlencoded 也支持此模式。form-data 的 File 字段在批量文本中隐藏，并在切回表格时保留。

## 请求体（Body）

| 类型 | 说明 |
|------|------|
| none | 不发送请求体 |
| form-data | `multipart/form-data`，每行可选 Text 或 File；文件以流的方式上传 |
| x-www-form-urlencoded | 表单键值对 |
| json | JSON 编辑器，**Beautify** 补全并格式化；可以写注释，发送时去掉；发送前校验格式 |
| xml | XML 编辑器，自动闭合标签，**Beautify** 补全并格式化；发送前校验格式 |
| text | 纯文本 |
| binary | 选择一个文件作为请求体 |

请求体编辑器基于 Ace：

- 输入 `{{` 时补全变量；已定义和未定义的变量颜色不同，悬停显示值。
- JSON 的花括号、中括号和 XML 标签按嵌套层级着色：成对的颜色相同，三种颜色循环使用（与 VS Code 的配色相同），多出来、没有配对的显示为红色。
- `Ctrl+F` 搜索，可区分大小写（**Aa**）和使用正则表达式（**.\***）。
- 自动补全括号和引号，支持 Ace 的常用快捷键，例如 `Ctrl+/` 切换注释、`Alt+↑/↓` 移动行，见[参考](./reference#快捷键)。
- 大整数保持原值，不会因为 JavaScript 精度而改变。

### JSON 中的注释

json 请求体中可以写 `//` 行注释和 `/* */` 块注释，用来临时停用某个字段或写说明。发送请求时会先去掉注释，再替换变量：

- 只去掉字符串外的注释，`"http://example.com"` 这类字符串里的 `//` 保留。
- 去掉注释后只剩空白的行整行删除；注释掉最后一项后，留在 `}` 或 `]` 前的逗号也一并删除。
- 保存的请求保留注释。Workflow 和 AI（MCP）发送的请求、复制的 cURL 命令以及 Console 中记录的请求体，都是去掉注释后的内容。

```jsonc
{
  "name": "apikit", // 名称
  // "debug": true,
  "url": "http://example.com"
}
```

实际发送：

```json
{
  "name": "apikit",
  "url": "http://example.com"
}
```

### Beautify

json 和 xml 请求体的工具栏上有 **Beautify**，点击后先补全常见的错误，再格式化。`Ctrl+Z` 可以撤回。

json 会补全：

- 截断的内容：补上缺少的 `}`、`]` 和字符串结尾的引号。
- 逗号：成员之间缺少的逗号补上，例如 `"a": {} "b": "xx"` 补成 `"a": {}, "b": "xx"`；去掉重复的、开头的和结尾多余的逗号。
- 引号：单引号字符串改成双引号，没有引号的键名加上引号，例如 `{'a': 'x', b: 1}` 改成 `{"a": "x", "b": 1}`。
- 缺少的值：补成 `null`，例如 `{"a":}`、`{"a"}` 和截断的 `{"a":` 都补成 `{"a": null}`。
- 字符串里的换行、制表符等控制字符转义成 `\n`、`\t`。

xml 会补全：

- 没有闭合的标签，按嵌套顺序补上闭合标签，例如 `<a><b>x` 补成 `<a><b>x</b></a>`；闭合标签错位时先补上中间没闭合的标签。
- 截断的标签补上属性的引号和 `>`，例如 `<a id="1` 补成 `<a id="1"></a>`；没有结尾的注释、CDATA 补上结尾。
- 文本和属性值里没有转义的 `&` 转成 `&amp;`，文本里的 `<` 转成 `&lt;`。CDATA 和注释里的内容不变。

`{{变量}}` 不受影响，例如 json 中不带引号的 `{{id}}` 保持原样。补全后 json 仍有错误时会格式化并提示错误位置；xml 仍有错误时不修改内容，提示错误所在的行和列。

### 发送前校验

json 和 xml 请求体在点击 **Send** 或 **Send And Download** 时先校验格式，校验的是实际发出去的内容：json 先去掉注释，再替换变量。不合法时不发送请求，提示 **Invalid JSON Body** 或 **Invalid XML Body** 和错误所在的行和列，并切换到 Body 页签，把光标移到出错位置。

- 错误来自变量的值时（例如 `{"id": {{id}}}` 中 `id` 的值不是数字，或变量未定义），提示中会指出该变量。
- xml 中没有转义的 `&` 和 `<` 也会被拦截，可以点 **Beautify** 自动转义。
- 只校验 json 和 xml 请求体，Workflow 和 AI（MCP）发送的请求不校验。

## 鉴权（Authorization）

| 类型 | 说明 |
|------|------|
| No Auth | 不添加鉴权 |
| Bearer Token | 发送 `Authorization: Bearer <token>`，Token 可以写 `{{token}}` |
| Basic Auth | 用户名和密码，发送 `Authorization: Basic …` |

## 设置（Settings）

| 设置 | 默认 | 说明 |
|------|------|------|
| Automatically follow redirects | 开 | 自动跟随 3xx 重定向 |
| Max redirects | 10 | 最多跟随的重定向次数（1–50） |
| Enable SSL certificate verification | 开 | 关闭后接受自签名或无效的证书 |
| Encode URL automatically | 开 | 发送时自动编码 URL 中的特殊字符 |
| Accept-Encoding: gzip, deflate, br | 开 | 发送压缩编码请求头，响应自动解压 |

## 代码（Code）

**Code** 标签页显示当前请求对应的 cURL 命令（变量已替换，`$sequence` 只预览不推进），点击 **Copy** 复制。在 **Paste cURL Command** 中粘贴一条 cURL 命令并点击 **Import**，可以用它的内容填充当前请求。

## 发送

点击 **Send** 发送，发送中可以点击 **Stop** 取消。**Send** 旁的下拉菜单中有 **Send And Download**：把响应保存为文件，根据响应头识别文件名和类型。

响应的查看方式见[响应](./responses)，断言和变量提取见[测试与断言](./tests)。

## WebSocket

点击 **New Request** 右侧箭头，选择 **WebSocket Request**。也可按 Ctrl/Cmd + N 选择协议，或在集合、文件夹的菜单中选 **Add WebSocket Request**。主按钮仍直接创建 HTTP 请求。

1. 输入 ws:// 或 wss:// 地址。按需设置 Params、Headers、Auth，以及 Settings 中的握手超时和子协议。鉴权支持 Basic 和 Bearer。握手期间和连接成功后，断开才能修改这些配置。
2. 点击 **Connect**。连接成功后，点击 **Handshake details** 可查看状态、耗时、子协议和请求头及响应头的名称。连接使用建立时的环境变量，切换环境后需重连。动态变量按次解析。
3. 在 **Message** 选择 Text 或 JSON，点击 **Send** 或按 Ctrl/Cmd + Enter。JSON 校验通过后以文本帧发送。发送记录表示写入成功，服务端推送单独显示。点击记录可查看详情、复制或临时回填。接收二进制消息时仅预览前 256 字节。
4. 用 **Save message** 命名消息，再用 **Save** 保存请求和模板。加载模板后需手动发送。临时回填不覆盖原稿。手填凭据会随配置保存，建议使用变量。

切换标签保持连接。关闭标签释放连接并清空记录，重新打开时默认断开。每条消息上限为 4 MiB，每个标签最多保留 1000 条或 8 MiB 记录。若接收速度持续超过界面处理能力，连接会断开并提示。ApiKit JSON 支持导入导出 WS 请求，Postman 格式导出会提示跳过。工作流、MCP 执行和 Socket.IO 暂不支持。
