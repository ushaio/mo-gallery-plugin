# Photoshop PSD 只读查看插件

`psd-preview` / `0.1.2`，Node 22 ESM，贡献 `file-preview@1` 的 `preview` 能力，`permissions: []`，包内自带 HTML 查看界面。支持 `.psd` 与 `.psb`。

只读浏览，不做编辑：显示**合并后的合成图**、图层树、图层缩略图与文档元数据；不写原文件、不改图层、不导出、不读资源库数据库，也拿不到文件路径。合成图来自 PSD 内的合并图像，插件不重新合成图层。

超过 64 MiB 的文件不会被直接拒绝：插件读取文件头和分段长度，跳过体积庞大的图层段，只把文件头、颜色模式、图像资源和**合并图像数据**重新拼成一份有效的 PSD 再解码。此时界面显示合成图与图层总数，并明确提示图层列表已省略。

## 功能

- **合成图预览**：解码 PSD 的合并图像，按最长边 1600 px 生成 JPEG（结果预算内自动降到 1000 / 640 px），透明区域以浅色棋盘格合成为不透明像素，避免 JPEG 变黑。
- **图层树**：名称、可见性、不透明度、混合模式、剪贴蒙版、边界与尺寸；组图层递归展开，顶层显示在上方。
- **图层缩略图**：点选图层后按需解码该层像素，最长边 192 px；每次请求重新读文件，不在宿主或插件目录缓存。
- **文档信息**：画布尺寸、色彩模式、位深、通道、分辨率、图层数与文件大小。
- **浮动信息面板**：文档信息、图层树与图层缩略图收进右侧悬浮面板，不再占用画布宽度；画布右上角“信息”按钮、面板右上角关闭按钮与快捷键 `I` 均可显示/隐藏。
- **查看器交互**：适应窗口 / 25%–400% 缩放（Ctrl/⌘ + 滚轮）、拖动平移、双击切换、方向键切换文件、Delete 删除、Esc 关闭、`I` 切换信息面板，中英双语与深浅主题跟随宿主。

## 边界

| 资源 | 上限 |
| --- | --- |
| 文件大小（`document`） | 2 GiB；≤ 63.94 MiB 时全量读取并显示图层树，超过后自动切换为“仅合成图” |
| 合成图读取预算 | 63.5 MiB（文件头 + 颜色模式 + 图像资源 + 合并图像数据；超出报 `PSD_COMPOSITE_TOO_LARGE`） |
| 文件大小（`layer`） | 32 MiB（图层解码要展开全部图层） |
| 画布像素 | 40,000,000 |
| 单次结果 | 2.6 MB base64（宿主硬上限 3 MiB） |
| 单次读取 | 256 KiB 分块；宿主累计 64 MiB / 1024 次 |
| 图层预览最长边 | 192 px |
| 图层树节点 / 深度 | 4096 / 48（超出截断并在界面提示） |

不支持：没有保存合并预览的 PSD（`PSD_NO_COMPOSITE`，需在 Photoshop 里开启“最大化兼容性”重存）、Lab / 多通道 / 双色调等色彩模式、64-bit 位深、超过上限的文档。32-bit float 文档会按 0–1 归一化到 8-bit。失败一律显式报错，不静默换解析器。

## 协议

`file-preview.getFormats` → `{ formats: [{ extensions: ['.psd', '.psb'] }] }`。

- `document`（参数 `{ maxEdge?: 256..1600 }`）→ `{ document, composite, layerCount, layers, truncated, compositeOnly }`。
  大文件走“仅合成图”路径时 `compositeOnly` 为 `true`，`layers` 为空数组，`layerCount` 仍从图层段头部读出。
- `layer`（参数 `{ path: number[] }`）→ `{ name, width, height, bounds, dataUrl }`。
  `path` 是图层树中的索引路径（组也占一级），与 `document` 返回的节点 `path` 逐项对应。
- 所有读取都走 SDK 的 `host.transfer.read`；插件只接受当前 transfer 的随机范围读，不接收路径或 URL。

## 开发、构建与测试

在 MO Gallery 多仓库布局下进入本目录：

```text
pnpm install
pnpm test        # 14 条：解析、缩放、位深、上限、大文件合成、路径、进程内 JSON-RPC 端到端
pnpm typecheck
pnpm build       # dist/main.mjs + ui/viewer.js + ui/tailwind.css
```

SDK 来自 `file:../../../emulsion/packages/plugin-sdk`，构建把 SDK、`ag-psd` 与 `jpeg-js` 一起打包进 `dist/main.mjs`；正式运行不需要 TypeScript loader 或工作区依赖。协议测试会启动 `dist/main.mjs` 子进程，因此先 `pnpm build`；未构建时该用例自动跳过。

本地联调：先 `pnpm build`，在 Desktop 插件管理的开发目录设置里选择本目录（仅开发模式），沿用现有开发目录加载流程。加载后宿主会发现 `.psd` / `.psb` 并把它作为 `category=file` 交给本插件；多个插件声明同一扩展名时仍由用户选择。

## 依赖与许可

- `ag-psd@34.2.3`，MIT——PSD/PSB 结构、图层树与像素解码。
- `jpeg-js@0.4.4`，BSD-3-Clause——合成图与图层缩略图的 JPEG 编码。
- React / lucide-react 仅用于查看界面。

正式安装/发布必须按仓库 [CONTRIBUTING.md](../../CONTRIBUTING.md) 用签名打包流程生成包含 manifest、入口、checksums 与受信任 Ed25519 签名的 ZIP；**签名发布前不加入 `index.json`**。`permissions: []` 是能力声明，不代表 OS 沙箱。
