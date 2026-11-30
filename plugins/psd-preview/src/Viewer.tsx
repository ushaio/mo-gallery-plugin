import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Box, ChevronDown, ChevronRight, Eye, EyeOff, Folder, Image as ImageIcon,
  Maximize2, Minus, PanelRight, Plus, RefreshCw, SlidersHorizontal, Square, Type, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createFilePreviewClient, type FilePreviewUIContext } from '@mo-gallery/plugin-sdk/file-preview-ui'
import type { LayerKind, PsdDocumentResult, PsdLayer, PsdLayerPreview } from './types'
import './viewer.css'

const client = createFilePreviewClient()
const messages: Record<string, [string, string]> = {
  PSD_TOO_LARGE: ['文件超过 2 GB，无法打开。', 'PSD files must be smaller than 2 GB.'],
  PSD_COMPOSITE_TOO_LARGE: ['合成图数据超过约 64 MiB 的读取上限，无法显示预览。', 'The flattened image data exceeds the 64 MiB read limit.'],
  PSD_LAYER_TOO_LARGE: ['图层预览仅支持 32 MiB 以内的 PSD。', 'Layer previews support PSD files up to 32 MiB.'],
  PSD_TOO_MANY_PIXELS: ['文档超过 4000 万像素的查看上限。', 'Documents up to 40 megapixels are supported.'],
  PSD_NO_COMPOSITE: ['这个 PSD 没有保存合并预览，无法显示画面。请在 Photoshop 里开启“最大化兼容性”后重新保存。', 'This PSD has no flattened composite. Enable “Maximize Compatibility” in Photoshop and save again.'],
  PSD_UNSUPPORTED: ['仅支持 .psd 与 .psb 文件。', 'Only .psd and .psb files are supported.'],
  PSD_UNSUPPORTED_COLOR: ['不支持该文件的色彩模式（支持 RGB、灰度、CMYK、索引色）。', 'This colour mode is not supported (RGB, grayscale, CMYK and indexed are).'],
  PSD_UNSUPPORTED_DEPTH: ['不支持该文件的位深。', 'This bit depth is not supported.'],
  PSD_INVALID: ['文件结构无法解析，可能已损坏或不是有效的 PSD。', 'The file could not be parsed; it may be damaged or not a valid PSD.'],
  PSD_SOURCE_CHANGED: ['文件已变化，请刷新资源库后重新打开。', 'The file changed. Refresh the library and reopen it.'],
  PSD_RESULT_TOO_LARGE: ['图像过大，无法生成预览。', 'The image is too large to preview.'],
  PSD_LAYER_NO_PIXELS: ['这个图层没有可显示的像素。', 'This layer has no pixels to display.'],
  PSD_LAYER_NOT_FOUND: ['找不到该图层，文件可能已变化。', 'The layer could not be found; the file may have changed.'],
  FILE_PREVIEW_UNAVAILABLE: ['插件已更新或停用，请重新打开文件。', 'The plugin changed or was disabled. Reopen this file.'],
}

function errorMessage(error: unknown, english: boolean) {
  const raw = error instanceof Error ? error.message : String(error)
  const code = Object.keys(messages).find(key => raw.includes(key))
  return code ? messages[code][english ? 1 : 0] : raw
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${bytes} B`
}

function topLayer(layers: PsdLayer[]): PsdLayer | null {
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]
    if (layer.children) {
      const nested = topLayer(layer.children)
      if (nested) return nested
    } else if (layer.width > 0 && layer.height > 0) {
      return layer
    }
  }
  return layers[0] ?? null
}

function KindIcon({ kind }: { kind: LayerKind }) {
  const className = 'size-3.5 shrink-0 text-muted-foreground'
  if (kind === 'group') return <Folder className={className} />
  if (kind === 'text') return <Type className={className} />
  if (kind === 'adjustment') return <SlidersHorizontal className={className} />
  if (kind === 'smartObject') return <Box className={className} />
  if (kind === 'shape') return <Square className={className} />
  return <ImageIcon className={className} />
}

function kindLabel(kind: LayerKind, english: boolean) {
  const labels: Record<LayerKind, [string, string]> = {
    group: ['组', 'Group'],
    text: ['文本', 'Text'],
    adjustment: ['调整层', 'Adjustment'],
    smartObject: ['智能对象', 'Smart object'],
    shape: ['形状', 'Shape'],
    layer: ['图层', 'Layer'],
  }
  return labels[kind][english ? 1 : 0]
}

function LayerRow({ layer, depth, selected, expanded, onToggle, onSelect, english }: {
  layer: PsdLayer; depth: number; selected: PsdLayer | null; expanded: Record<string, boolean>
  onToggle: (path: number[]) => void; onSelect: (layer: PsdLayer) => void; english: boolean
}) {
  const key = layer.path.join('.')
  const group = layer.kind === 'group' && Boolean(layer.children?.length)
  const open = expanded[key] ?? depth === 0
  const active = selected?.path.join('.') === key
  return <>
    <div
      role="treeitem"
      aria-selected={active}
      aria-level={depth + 1}
      tabIndex={0}
      onClick={() => onSelect(layer)}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(layer) } }}
      className={`psd-layer-row${active ? ' is-selected' : ''}`}
      style={{ paddingInlineStart: 6 + depth * 14 }}
      aria-label={`${layer.name} (${kindLabel(layer.kind, english)})`}
    >
      {group ? <button
        type="button"
        className="psd-layer-toggle"
        aria-label={open ? (english ? 'Collapse group' : '折叠组') : (english ? 'Expand group' : '展开组')}
        onClick={event => { event.stopPropagation(); onToggle(layer.path) }}
      >{open ? <ChevronDown /> : <ChevronRight />}</button> : <span className="psd-layer-spacer" />}
      <KindIcon kind={layer.kind} />
      <span className="min-w-0 flex-1 truncate text-xs">{layer.name}</span>
      {layer.clipping && <span className="text-[10px] text-muted-foreground" title={english ? 'Clipping mask' : '剪贴蒙版'}>⟂</span>}
      {layer.opacity < 100 && <span className="text-[10px] tabular-nums text-muted-foreground">{layer.opacity}%</span>}
      <span title={layer.visible ? (english ? 'Visible' : '可见') : (english ? 'Hidden' : '隐藏')}>
        {layer.visible ? <Eye className="size-3 text-muted-foreground" /> : <EyeOff className="size-3 text-muted-foreground/50" />}
      </span>
    </div>
    {group && open && [...(layer.children ?? [])].reverse().map(child => <LayerRow
      key={child.path.join('.')} layer={child} depth={depth + 1} selected={selected}
      expanded={expanded} onToggle={onToggle} onSelect={onSelect} english={english}
    />)}
  </>
}

function Meta({ label, value }: { label: string; value: string }) {
  return <div className="flex items-baseline justify-between gap-3 text-xs">
    <span className="shrink-0 text-muted-foreground">{label}</span>
    <span className="min-w-0 truncate text-right tabular-nums">{value}</span>
  </div>
}

function Viewer() {
  const [context, setContext] = useState<FilePreviewUIContext | null>(null)
  const [result, setResult] = useState<PsdDocumentResult | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<PsdLayer | null>(null)
  const [layerPreview, setLayerPreview] = useState<PsdLayerPreview | null>(null)
  const [layerError, setLayerError] = useState('')
  const [layerLoading, setLayerLoading] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [zoom, setZoom] = useState<number | null>(null)
  const [fitScale, setFitScale] = useState(1)
  const [panelOpen, setPanelOpen] = useState(true)
  const canvas = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const english = context?.locale.startsWith('en') === true
  const text = (zh: string, en: string) => english ? en : zh
  // 宿主会在主题切换、外壳按钮状态变化时重新下发 context；文件本身没变时
  // 不能因此再解析一遍 PSD。解析只跟「文件身份」和自己点重试有关。
  const documentKey = context
    ? [context.pluginVersion, context.file.name, context.file.extension, context.file.size].join('|')
    : ''

  useEffect(() => client.onInit(value => {
    document.documentElement.lang = value.locale
    document.documentElement.classList.toggle('dark', value.theme === 'dark')
    document.documentElement.style.colorScheme = value.theme
    for (const [key, token] of Object.entries(value.tokens)) document.documentElement.style.setProperty(`--${key}`, token)
    setContext(value)
  }), [])

  useEffect(() => {
    if (!documentKey) return
    let active = true
    const controller = new AbortController()
    setLoading(true); setError(null); setResult(null); setSelected(null); setLayerPreview(null)
    client.invoke<PsdDocumentResult>('document', {}, controller.signal).then(value => {
      if (!active) return
      setResult(value)
      setSelected(value.layers.length ? topLayer(value.layers) : null)
      setLoading(false)
    }, error => {
      if (active) { setError(error); setLoading(false) }
    })
    return () => { active = false; controller.abort() }
  }, [documentKey, revision])

  useEffect(() => {
    if (!context || !selected || selected.kind === 'group' || selected.width < 1 || selected.height < 1) {
      setLayerPreview(null); setLayerError(''); setLayerLoading(false)
      return
    }
    let active = true
    const controller = new AbortController()
    setLayerPreview(null); setLayerError(''); setLayerLoading(true)
    client.invoke<PsdLayerPreview>('layer', { path: selected.path }, controller.signal).then(value => {
      if (active) { setLayerPreview(value); setLayerLoading(false) }
    }, error => {
      if (active) { setLayerError(errorMessage(error, english)); setLayerLoading(false) }
    })
    return () => { active = false; controller.abort() }
  }, [context, selected, english])

  useLayoutEffect(() => {
    const box = canvas.current
    if (!box || !result) return
    const update = () => {
      const padding = 56
      const width = Math.max(1, box.clientWidth - padding)
      const height = Math.max(1, box.clientHeight - padding)
      setFitScale(Math.max(0.05, Math.min(1, width / result.composite.width, height / result.composite.height)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(box)
    return () => observer.disconnect()
  }, [result])

  const applyZoom = (factor: number) => setZoom(current => {
    const base = current ?? fitScale
    return Math.max(0.05, Math.min(4, base * factor))
  })

  useEffect(() => {
    const box = canvas.current
    if (!box || !result) return
    const handler = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      applyZoom(event.deltaY < 0 ? 1.15 : 0.87)
    }
    box.addEventListener('wheel', handler, { passive: false })
    return () => box.removeEventListener('wheel', handler)
  }, [result, fitScale])

  const percent = Math.round((zoom ?? fitScale) * 100)
  const displayWidth = result ? Math.max(1, result.composite.width * (zoom ?? fitScale)) : 0
  const displayHeight = result ? Math.max(1, result.composite.height * (zoom ?? fitScale)) : 0

  return <div className="flex min-h-0 flex-1 flex-col" onKeyDown={event => {
    if (!context?.shell.keyboardEnabled) return
    if (event.defaultPrevented) return
    if (event.target instanceof Element && event.target.closest('input,textarea,[role="combobox"],[contenteditable]')) return
    if (event.key === 'Escape') { event.preventDefault(); void client.close(); return }
    if (event.key === 'ArrowLeft' && context.shell.previous) { event.preventDefault(); void client.shellAction('previous'); return }
    if (event.key === 'ArrowRight' && context.shell.next) { event.preventDefault(); void client.shellAction('next'); return }
    if (event.key === 'Delete' && context.shell.delete) { event.preventDefault(); void client.shellAction('delete'); return }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); applyZoom(1.25); return }
    if (event.key === '-') { event.preventDefault(); applyZoom(0.8); return }
    if (event.key === '0') { event.preventDefault(); setZoom(null); return }
    if (event.key === 'i' || event.key === 'I') { event.preventDefault(); setPanelOpen(value => !value) }
  }}>
    <div className="relative flex min-h-0 flex-1">
      <div
        ref={canvas}
        className="psd-canvas relative min-w-0 flex-1 overflow-auto"
        onPointerDown={event => {
          if (event.button !== 0 || !result) return
          const box = canvas.current
          if (!box) return
          drag.current = { x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const box = canvas.current
          if (!drag.current || !box) return
          box.scrollLeft = drag.current.left - (event.clientX - drag.current.x)
          box.scrollTop = drag.current.top - (event.clientY - drag.current.y)
        }}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        onDoubleClick={() => setZoom(current => current === null ? 1 : null)}
      >
        {loading ? <div role="status" className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{text('正在解析 PSD…', 'Reading PSD…')}</div>
          : error ? <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
            <p className="max-w-md text-sm">{errorMessage(error, english)}</p>
            <Button variant="outline" onClick={() => setRevision(value => value + 1)}>{text('重试', 'Retry')}</Button>
          </div>
          : result && <div className="psd-canvas-inner">
            <img
              src={result.composite.dataUrl}
              width={displayWidth}
              height={displayHeight}
              alt={`${context?.file.name ?? 'PSD'} ${text('合成图预览', 'composite preview')}`}
              draggable={false}
              className="max-w-none shrink-0 select-none shadow-sm"
            />
          </div>}
      </div>
      {result && !panelOpen && <Button
        size="sm"
        variant="secondary"
        className="psd-panel-open"
        onClick={() => setPanelOpen(true)}
        aria-label={text('显示信息面板', 'Show info panel')}
      ><PanelRight />{text('信息', 'Info')}</Button>}
      {result && panelOpen && <aside className="psd-info-panel" data-state="open">
        <header className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2">
          <span className="text-xs font-medium">{text('文档信息', 'Document')}</span>
          <span className="text-[11px] text-muted-foreground">{result.composite.width} × {result.composite.height}</span>
          <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label={text('隐藏信息面板', 'Hide info panel')} onClick={() => setPanelOpen(false)}><X /></Button>
        </header>
          <section className="shrink-0 space-y-1.5 border-b border-border px-4 py-3" aria-label={text('文档信息', 'Document information')}>
            <p className="pb-1 text-sm font-medium">{context?.file.name}</p>
            <Meta label={text('画布', 'Canvas')} value={`${result.document.width} × ${result.document.height}`} />
            <Meta label={text('色彩', 'Colour')} value={`${result.document.colorMode.toUpperCase()} · ${result.document.bitsPerChannel} bit · ${result.document.channels} ch`} />
            {result.document.resolution && <Meta label={text('分辨率', 'Resolution')} value={`${result.document.resolution.horizontal} ${result.document.resolution.unit.toUpperCase()}`} />}
            <Meta label={text('图层', 'Layers')} value={result.compositeOnly ? text('仅合成图', 'Composite only') : String(result.layerCount)} />
            <Meta label={text('文件', 'File')} value={formatBytes(result.document.fileSize)} />
            <Meta label={text('预览', 'Preview')} value={`${result.composite.width} × ${result.composite.height}${result.composite.hasAlpha ? ` · ${text('含透明', 'alpha')}` : ''}`} />
            {result.truncated && <p className="pt-1 text-[11px] text-muted-foreground">{text('图层过多，列表已截断。', 'The layer list was truncated.')}</p>}
            {result.compositeOnly && <p className="pt-1 text-[11px] text-muted-foreground">{text(`文件较大，已省略 ${result.layerCount} 个图层的列表，仅显示合成图。`, `Large file: ${result.layerCount} layers are not listed; showing the composite only.`)}</p>}
          </section>
          <section className="flex min-h-0 flex-1 flex-col" aria-label={text('图层', 'Layers')}>
            <div className="flex shrink-0 items-center gap-2 px-4 py-2">
              <span className="text-xs font-medium">{text('图层', 'Layers')}</span>
              <span className="text-[11px] text-muted-foreground">{result.compositeOnly ? '—' : result.layerCount}</span>
              {result.truncated && <span className="ml-auto text-[10px] text-muted-foreground">{text('已截断', 'truncated')}</span>}
            </div>
            {result.compositeOnly
              ? <p className="px-4 pb-3 text-xs leading-relaxed text-muted-foreground">{text('这个 PSD 的图层数据过大，读取预算只够显示合成图。图层缩略图不可用。', 'This PSD is too large to list its layers within the read budget. Only the flattened composite is available.')}</p>
              : <div className="min-h-0 flex-1 overflow-auto pb-2" role="tree">
                {[...result.layers].reverse().map(layer => <LayerRow
                  key={layer.path.join('.')} layer={layer} depth={0} selected={selected}
                  expanded={expanded} english={english}
                  onToggle={path => { const key = path.join('.'); setExpanded(current => ({ ...current, [key]: !(current[key] ?? path.length === 1) })) }}
                  onSelect={setSelected}
                />)}
              </div>}
          </section>
          {selected && <section className="shrink-0 border-t border-border px-4 py-3" aria-label={text('图层信息', 'Layer information')}>
            {selected.kind === 'group' ? <p className="text-xs text-muted-foreground">{text('组图层没有单独的像素预览。', 'Group layers have no pixel preview of their own.')}</p>
              : layerError ? <p className="text-xs text-destructive" role="alert">{layerError}</p>
              : layerLoading ? <div role="status" className="flex h-16 items-center justify-center text-xs text-muted-foreground">{text('正在读取图层…', 'Reading layer…')}</div>
              : layerPreview ? <div className="flex items-start gap-3">
                <div className="psd-thumb flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden">
                  <img src={layerPreview.dataUrl} alt="" className="max-h-16 max-w-16 object-contain" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-xs font-medium" title={selected.name}>{selected.name}</p>
                  <p className="text-[11px] text-muted-foreground">{text('尺寸', 'Size')} {selected.width} × {selected.height}</p>
                  <p className="text-[11px] text-muted-foreground">{text('位置', 'Position')} {selected.bounds.left}, {selected.bounds.top}</p>
                  {selected.blendMode !== 'normal' && <p className="text-[11px] text-muted-foreground">{text('混合', 'Blend')} {selected.blendMode} · {selected.opacity}%</p>}
                </div>
              </div>
              : <p className="text-xs text-muted-foreground">{text('选择一个图层查看缩略图。', 'Select a layer to see its thumbnail.')}</p>}
          </section>}
      </aside>}
    </div>
    <footer className="flex h-9 shrink-0 items-center gap-1 border-t border-border px-3 text-xs text-muted-foreground">
      <span>{text('只读 · 合成图预览', 'Read-only · composite preview')}</span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={panelOpen ? text('隐藏信息面板', 'Hide info panel') : text('显示信息面板', 'Show info panel')}
        disabled={!result}
        onClick={() => setPanelOpen(value => !value)}
      ><PanelRight /></Button>
      {result && <span className="ml-auto tabular-nums text-foreground">{percent}%</span>}
      <Button size="icon-sm" variant="ghost" aria-label={text('缩小', 'Zoom out')} disabled={!result} onClick={() => applyZoom(0.8)}><Minus /></Button>
      <Button size="icon-sm" variant="ghost" aria-label={text('放大', 'Zoom in')} disabled={!result} onClick={() => applyZoom(1.25)}><Plus /></Button>
      <Button size="sm" variant="ghost" disabled={!result} onClick={() => setZoom(null)}><Maximize2 className="size-3.5" />{text('适应', 'Fit')}</Button>
      <Button size="icon-sm" variant="ghost" aria-label={text('重新读取文件', 'Reload file')} onClick={() => setRevision(value => value + 1)}><RefreshCw /></Button>
    </footer>
  </div>
}

createRoot(document.getElementById('root')!).render(<Viewer />)
window.addEventListener('pagehide', () => client.dispose(), { once: true })
