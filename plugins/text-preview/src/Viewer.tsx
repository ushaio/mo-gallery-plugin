import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Copy, RefreshCw, WrapText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FilePreviewContent } from './Content'
import { createFilePreviewClient, type FilePreviewUIContext } from '@mo-gallery/plugin-sdk/file-preview-ui'
import type { TextPreviewResult } from './types'

const client = createFilePreviewClient()

function errorMessage(error: unknown, english: boolean) {
  const message = error instanceof Error ? error.message : String(error)
  const messages: Record<string, [string, string]> = {
    FILE_PREVIEW_TOO_LARGE: ['文本预览上限为原文件 1 MiB、解码后 512 KiB。', 'Text preview supports files up to 1 MiB and decoded text up to 512 KiB.'],
    FILE_PREVIEW_DECODE_FAILED: ['无法使用当前编码读取，请选择正确的编码。', 'Cannot decode this file. Select the correct encoding.'],
    FILE_PREVIEW_BINARY_CONTENT: ['文件包含二进制内容，不能作为文本查看。', 'This file contains binary content.'],
    FILE_PREVIEW_UNSUPPORTED_ENCODING: ['不支持此文件的编码。', 'This encoding is not supported.'],
    FILE_PREVIEW_SOURCE_CHANGED: ['文件已变化，请刷新资源库后重新打开。', 'The file changed. Refresh the library and reopen it.'],
    FILE_PREVIEW_UNAVAILABLE: ['插件已更新或停用，请重新打开文件。', 'The plugin changed or was disabled. Reopen this file.'],
  }
  const code = Object.keys(messages).find(code => message.includes(code))
  return code ? messages[code][english ? 1 : 0] : message
}

function Viewer() {
  const [context, setContext] = useState<FilePreviewUIContext | null>(null)
  const [encoding, setEncoding] = useState('auto')
  const [wrap, setWrap] = useState(true)
  const [source, setSource] = useState(false)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<TextPreviewResult | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [searchOpen, setSearchOpen] = useState(false)
  const english = context?.locale.startsWith('en') === true
  useEffect(() => client.onInit(value => {
    document.documentElement.lang = value.locale
    document.documentElement.classList.toggle('dark', value.theme === 'dark')
    document.documentElement.style.colorScheme = value.theme
    for (const [key, token] of Object.entries(value.tokens)) document.documentElement.style.setProperty(`--${key}`, token)
    setContext(value)
  }), [])
  const ready = context !== null
  useEffect(() => {
    if (!ready) return
    let active = true
    const controller = new AbortController()
    setLoading(true); setError(null); setResult(null)
    client.invoke<TextPreviewResult>('preview', { encoding }, controller.signal).then(value => {
      if (active) { setResult(value); setLoading(false) }
    }, error => {
      if (active) { setError(error); setLoading(false) }
    })
    return () => { active = false; controller.abort() }
  }, [ready, encoding, revision])

  return <div className="flex min-h-0 flex-1 flex-col" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      setSearchOpen(true)
      return
    }
    if (event.defaultPrevented) return
    // 查找框开着时 Esc 只关查找并清空高亮，不退出预览。
    if (event.key === 'Escape' && searchOpen) {
      event.preventDefault()
      setSearchOpen(false)
      return
    }
    if (!context?.shell.keyboardEnabled) return
    if (event.key === 'Escape') { event.preventDefault(); void client.close(); return }
    if (event.target instanceof Element && event.target.closest('input,textarea,[role="combobox"],[contenteditable]')) return
    const action = event.key === 'ArrowLeft' ? 'previous' : event.key === 'ArrowRight' ? 'next' : event.key === 'Delete' ? 'delete' : null
    if (action && context.shell[action]) { event.preventDefault(); void client.shellAction(action) }
  }}>
    {loading ? <div role="status" className="flex flex-1 items-center justify-center text-sm text-muted-foreground">{english ? 'Reading file…' : '正在读取文件…'}</div> : error ? <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center"><p className="max-w-lg text-sm">{errorMessage(error, english)}</p><Button variant="outline" onClick={() => setRevision(value => value + 1)}>{english ? 'Retry' : '重试'}</Button></div> : result && <FilePreviewContent result={result} source={source} wrap={wrap} english={english} searchOpen={searchOpen} onCloseSearch={() => setSearchOpen(false)} />}
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-4 py-2">
      <Select value={encoding} onValueChange={setEncoding}>
        <SelectTrigger aria-label={english ? 'Encoding' : '文本编码'}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">{english ? 'BOM / UTF-8' : '按 BOM / UTF-8 读取'}</SelectItem>
          {['utf-8', 'utf-16le', 'utf-16be', 'gb18030', 'big5'].map(value => <SelectItem key={value} value={value}>{value.toUpperCase()}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button size="sm" variant={wrap ? 'secondary' : 'ghost'} aria-pressed={wrap} onClick={() => setWrap(value => !value)}><WrapText />{english ? 'Wrap' : '自动换行'}</Button>
      {result?.kind === 'markdown' && <Button size="sm" variant={source ? 'secondary' : 'ghost'} aria-pressed={source} onClick={() => setSource(value => !value)}>{english ? (source ? 'Source' : 'Reading') : (source ? '源码' : '阅读')}</Button>}
      <Button size="sm" variant="ghost" disabled={!result} onClick={() => {
        if (result) void client.copyText(result.content).then(() => client.notify(english ? 'Copied' : '已复制全文', 'success')).catch(error => client.notify(errorMessage(error, english), 'error'))
      }}><Copy />{english ? 'Copy all' : '复制全文'}</Button>
      <Button size="icon-sm" variant="ghost" aria-label={english ? 'Reload file' : '重新读取文件'} onClick={() => setRevision(value => value + 1)}><RefreshCw /></Button>
      <span className="ml-auto text-xs text-muted-foreground">{result && `${result.encoding.toUpperCase()} · `}{english ? 'Read only' : '只读'}</span>
    </div>
  </div>
}

createRoot(document.getElementById('root')!).render(<Viewer />)
window.addEventListener('pagehide', () => client.dispose(), { once: true })
