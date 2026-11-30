import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, ListRestart, RefreshCw, Search, Table2, WrapText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { createFilePreviewClient, type FilePreviewUIContext } from '@mo-gallery/plugin-sdk/file-preview-ui'
import { CsvTable } from './Table'
import type { Cell, TableOptions, TablePage } from './types'
import './viewer.css'

const client = createFilePreviewClient()
const messages: Record<string, [string, string]> = {
  CSV_TOO_LARGE: ['文件超过 CSV 查看上限（16 MiB）。', 'The CSV viewer supports files up to 16 MiB.'],
  CSV_TOO_MANY_ROWS: ['文件超过 100,000 条记录的查看上限。', 'This file exceeds the 100,000-record limit.'],
  CSV_TOO_MANY_COLUMNS: ['文件超过 256 列的查看上限。', 'This file exceeds the 256-column limit.'],
  CSV_TOO_MANY_CELLS: ['文件超过 1,000,000 个字段的查看上限。', 'This file exceeds the 1,000,000-field limit.'],
  CSV_CELL_TOO_LARGE: ['单个字段超过 64 KiB 的查看上限。', 'A field exceeds the 64 KiB limit.'],
  CSV_PAGE_TOO_LARGE: ['这一页内容过大，请减少每页行数。', 'This page is too large. Choose fewer records per page.'],
  CSV_RECORD_TOO_LARGE: ['单条记录与表头内容超过 2.5 MiB 的展示上限。', 'A single record and its headings exceed the 2.5 MiB display limit.'],
  CSV_DECODE_FAILED: ['无法按当前编码读取，请选择文件实际使用的编码。', 'Cannot decode this file. Select its actual encoding.'],
  CSV_UNSUPPORTED_ENCODING: ['不支持此编码，请将文件转换为 UTF-8 后查看。', 'This encoding is unsupported. Convert the file to UTF-8.'],
  CSV_BINARY_CONTENT: ['文件包含二进制内容，无法作为 CSV 查看。', 'This file contains binary content.'],
  CSV_PARSE_ERROR: ['CSV 引号或字段格式有误，请检查原文件。', 'Invalid CSV quoting or field syntax. Check the source file.'],
  FILE_PREVIEW_SOURCE_CHANGED: ['文件已变化，请刷新资源库后重新打开。', 'The file changed. Refresh the library and reopen it.'],
  CSV_SOURCE_CHANGED: ['读取到的文件内容不完整，请重新打开。', 'The file could not be read completely. Reopen it.'],
  FILE_PREVIEW_UNAVAILABLE: ['插件已更新或停用，请重新打开文件。', 'The plugin changed or was disabled. Reopen this file.'],
}

function errorMessage(error: unknown, english: boolean) {
  const raw = error instanceof Error ? error.message : String(error)
  const code = Object.keys(messages).find(key => raw.includes(key))
  const row = /record=(\d+)/.exec(raw)
  return (code ? messages[code][english ? 1 : 0] : raw) + (row ? ` (${english ? 'record' : '记录'} ${row[1]})` : '')
}

function Choice({ label, value, choices, onChange }: { label: string; value: string; choices: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue /></SelectTrigger><SelectContent>{choices.map(choice => <SelectItem key={choice.value} value={choice.value}>{choice.label}</SelectItem>)}</SelectContent></Select>
}

function Viewer() {
  const [context, setContext] = useState<FilePreviewUIContext | null>(null)
  const [options, setOptions] = useState<TableOptions | null>(null)
  const [loaded, setLoaded] = useState<{ options: TableOptions; data: TablePage } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [fetching, setFetching] = useState(false)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<Cell | null>(null)
  const [wrap, setWrap] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [matchIndex, setMatchIndex] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  const english = context?.locale.startsWith('en') === true
  const text = (zh: string, en: string) => english ? en : zh
  const busy = fetching || (!error && (!options || loaded?.options !== options))
  const data = loaded?.data
  const row = selected && data ? data.rows[selected.row] : undefined
  const value = selected && row ? row.cells[selected.column] : undefined
  // 当前页里命中查询的单元格，供查找框的「上一个 / 下一个」逐个跳转。
  const matches = useMemo(() => {
    if (!data || !options?.query) return [] as Cell[]
    const needle = options.query.toLocaleLowerCase('en')
    const found: Cell[] = []
    data.rows.forEach((record, rowIndex) => record.cells.forEach((cell, column) => {
      if ((cell ?? '').toLocaleLowerCase('en').includes(needle)) found.push({ row: rowIndex, column })
    }))
    return found
  }, [data, options?.query])
  useEffect(() => setMatchIndex(0), [options?.query, data])

  useEffect(() => client.onInit(value => {
    document.documentElement.lang = value.locale
    document.documentElement.classList.toggle('dark', value.theme === 'dark')
    document.documentElement.style.colorScheme = value.theme
    for (const [key, token] of Object.entries(value.tokens)) document.documentElement.style.setProperty(`--${key}`, token)
    setContext(value)
    setOptions(current => current ?? { encoding: 'auto', delimiter: value.file.extension.toLowerCase() === '.tsv' ? '\t' : ',', header: true, query: '', sort: null, page: 0, pageSize: 50 })
  }), [])

  // 宿主在外壳里按 Ctrl/⌘+F 时转发过来（焦点不在沙箱里时），同样打开悬浮查找框。
  useEffect(() => client.onFind(() => setSearchOpen(true)), [])

  useEffect(() => {
    if (!options) return
    const controller = new AbortController()
    setFetching(true); setError(null); setSelected(null)
    const timer = setTimeout(() => {
      client.invoke<TablePage>('table', options, controller.signal).then(data => {
        if (!controller.signal.aborted) { setLoaded({ options, data }); setFetching(false) }
      }, error => {
        if (!controller.signal.aborted) { setError(error); setFetching(false) }
      })
    }, options.query ? 180 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [options, revision])

  // 搜索框按 Ctrl+F 才出现：挂载后聚焦并选中已有内容，重新打开时可直接续写。
  useEffect(() => {
    if (!searchOpen) return
    search.current?.focus()
    search.current?.select()
  }, [searchOpen])

  function update(value: Partial<TableOptions>) { setError(null); setSelected(null); setOptions(current => current && ({ ...current, ...value })) }
  function closeSearch() {
    setSearchOpen(false)
    if (options?.query) update({ query: '', page: 0 })
  }
  function stepMatch(direction: number) {
    if (!matches.length || busy) return
    const next = (matchIndex + direction + matches.length) % matches.length
    setMatchIndex(next)
    const cell = matches[next]
    setSelected(cell)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`td[data-row="${cell.row}"][data-column="${cell.column}"]`)?.focus())
  }
  function sort(column: number) {
    const direction = options?.sort?.column === column && options.sort.direction === 'asc' ? 'desc' : 'asc'
    update({ sort: { column, direction }, page: 0 })
  }
  async function copy(value: string) {
    try { await client.copyText(value); await client.notify(text('已复制单元格', 'Cell copied'), 'success') }
    catch (error) { await client.notify(errorMessage(error, english), 'error') }
  }
  const page = data?.page ?? 0
  return <main className="flex h-full min-h-0 flex-col" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      setSearchOpen(true)
      search.current?.focus()
      search.current?.select()
      return
    }
    if (event.defaultPrevented) return
    // 搜索框开着时 Esc 先关它（并清空查询，表格恢复全量），不直接关预览 / 清单元格。
    if (event.key === 'Escape' && searchOpen) {
      event.preventDefault()
      closeSearch()
      return
    }
    if (!context?.shell.keyboardEnabled) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (selected) setSelected(null)
      else void client.close()
      return
    }
    if (event.target instanceof Element && event.target.closest('input,textarea,table,[role="combobox"],[contenteditable]')) return
    const action = event.key === 'ArrowLeft' ? 'previous' : event.key === 'ArrowRight' ? 'next' : event.key === 'Delete' ? 'delete' : null
    if (action && context.shell[action]) { event.preventDefault(); void client.shellAction(action) }
  }}>
    {data && !error && data.irregularRows > 0 && <p className="shrink-0 border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">{text(`${data.irregularRows} 条记录的字段数与首行不同，已按原样展示；“—”表示缺少字段，“∅”表示空值。`, `${data.irregularRows} records differ in width from the first row. — means a missing field; ∅ means an empty value.`)}</p>}
    <div className="relative flex min-h-0 flex-1 flex-col">
      {options && searchOpen && <div role="search" className="absolute right-3 top-2 z-30 flex w-96 max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-lg border border-border bg-popover p-1 shadow-md">
        <Search size={14} className="ml-1.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Input ref={search} autoFocus type="search" maxLength={256} aria-label={text('搜索所有记录', 'Search all records')} placeholder={text('搜索所有记录', 'Search all records')} className="preview-find h-8 w-auto min-w-0 flex-1 border-0 bg-transparent px-1 shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent" value={options.query} onChange={event => update({ query: event.target.value, page: 0 })} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); stepMatch(event.shiftKey ? -1 : 1) }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSearch() }
        }} />
        <span className="min-w-14 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">{options.query && `${matches.length ? Math.min(matchIndex, matches.length - 1) + 1 : 0} / ${matches.length}`}</span>
        <Button size="icon-sm" variant="ghost" disabled={!matches.length || busy} aria-label={text('上一个匹配', 'Previous match')} onClick={() => stepMatch(-1)}><ChevronUp /></Button>
        <Button size="icon-sm" variant="ghost" disabled={!matches.length || busy} aria-label={text('下一个匹配', 'Next match')} onClick={() => stepMatch(1)}><ChevronDown /></Button>
        <Button size="icon-sm" variant="ghost" aria-label={text('关闭搜索', 'Close search')} onClick={closeSearch}><X /></Button>
      </div>}
      {error ? <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center"><Table2 className="text-muted-foreground" /><p className="max-w-lg text-sm">{errorMessage(error, english)}</p><Button variant="outline" onClick={() => { setFetching(true); setRevision(value => value + 1) }}>{text('重新读取', 'Retry')}</Button></div> : data && options ? <CsvTable data={data} sort={options.sort} selected={selected} wrap={wrap} busy={busy} english={english} onSelect={setSelected} onSort={sort} onCopy={value => void copy(value)} /> : null}
      {busy && <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/80 text-sm text-muted-foreground" role="status">{text('正在读取表格…', 'Reading table…')}</div>}
    </div>
    {selected && row && !busy && !error && <section className="shrink-0 border-t border-border px-4 py-3" aria-label={text('单元格完整内容', 'Full cell value')}>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground"><span>{text(`记录 ${row.record} · 列 ${selected.column + 1}`, `Record ${row.record} · Column ${selected.column + 1}`)}</span>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={value === undefined} onClick={() => value !== undefined && void copy(value)}><Copy />{text('复制单元格', 'Copy cell')}</Button>
        <Button size="icon-sm" variant="ghost" aria-label={text('关闭单元格详情', 'Close cell details')} onClick={() => setSelected(null)}><X /></Button>
      </div>
      {value === undefined ? <p className="text-sm text-muted-foreground">{text('此记录缺少该字段。', 'This field is absent from the record.')}</p> : <textarea readOnly aria-label={text('单元格值', 'Cell value')} value={value} rows={3} className="csv-cell-value" placeholder={text('空值', 'Empty value')} />}
    </section>}
    <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
      <span className="tabular-nums" role="status">{busy ? text('正在读取…', 'Reading…') : data && !error ? `${data.matchedRows.toLocaleString()} / ${data.totalRows.toLocaleString()} ${text('条记录', 'records')} · ${data.columns.length} ${text('列', 'columns')}` : ''}</span>
      {!busy && <span className="text-muted-foreground/70">{text('Ctrl+F 搜索', 'Ctrl+F to search')}</span>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {options && <>
          <Choice label={text('文本编码', 'Encoding')} value={options.encoding} onChange={encoding => update({ encoding, page: 0 })} choices={[
            { value: 'auto', label: text('按 BOM / UTF-8 读取', 'BOM / UTF-8') },
            ...['utf-8', 'utf-16le', 'utf-16be', 'gb18030', 'big5'].map(value => ({ value, label: value.toUpperCase() })),
          ]} />
          <Choice label={text('分隔符', 'Delimiter')} value={options.delimiter} onChange={delimiter => update({ delimiter, page: 0, sort: null })} choices={[
            { value: ',', label: text('逗号 ,', 'Comma ,') }, { value: '\t', label: text('制表符 Tab', 'Tab') },
            { value: ';', label: text('分号 ;', 'Semicolon ;') }, { value: '|', label: text('竖线 |', 'Pipe |') },
          ]} />
          <Button variant={options.header ? 'secondary' : 'ghost'} size="sm" aria-pressed={options.header} onClick={() => update({ header: !options.header, page: 0, sort: null })}><Table2 />{text('首行作为表头', 'First row as header')}</Button>
          <Button variant={wrap ? 'secondary' : 'ghost'} size="sm" aria-pressed={wrap} onClick={() => setWrap(value => !value)}><WrapText />{text('自动换行', 'Wrap')}</Button>
          {options.sort && <Button variant="ghost" size="icon-sm" aria-label={text('恢复原顺序', 'Original order')} title={text('恢复原顺序', 'Original order')} onClick={() => update({ sort: null, page: 0 })}><ListRestart /></Button>}
          <Button variant="ghost" size="icon-sm" aria-label={text('重新读取文件', 'Reload file')} onClick={() => { setFetching(true); setRevision(value => value + 1) }}><RefreshCw /></Button>
          <span>{data && !busy ? `${data.encoding.toUpperCase()} · ` : ''}{text('只读', 'Read only')}</span>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
          <Choice label={text('每页记录数', 'Records per page')} value={String(options.pageSize)} onChange={value => update({ pageSize: Number(value), page: 0 })} choices={[1, 5, 10, 25, 50, 100, 200].map(value => ({ value: String(value), label: text(`${value} 条 / 页`, `${value} / page`) }))} />
          <Button size="icon-sm" variant="ghost" className="aria-disabled:opacity-50" aria-label={text('上一页', 'Previous page')} aria-disabled={busy || Boolean(error) || !data || page === 0} onClick={() => { if (!busy && !error && data && page > 0) update({ page: page - 1 }) }}><ChevronLeft /></Button>
          <span className="min-w-16 text-center tabular-nums">{data && !error ? `${page + 1} / ${data.pageCount}` : '—'}</span>
          <Button size="icon-sm" variant="ghost" className="aria-disabled:opacity-50" aria-label={text('下一页', 'Next page')} aria-disabled={busy || Boolean(error) || !data || page + 1 >= data.pageCount} onClick={() => { if (!busy && !error && data && page + 1 < data.pageCount) update({ page: page + 1 }) }}><ChevronRight /></Button>
        </>}
      </div>
    </footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<Viewer />)
window.addEventListener('pagehide', () => client.dispose(), { once: true })
