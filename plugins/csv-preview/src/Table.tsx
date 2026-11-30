import { useEffect, useRef } from 'react'
import { ArrowUp, ArrowUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { Cell, TablePage, TableOptions } from './types'

export function CsvTable({ data, sort, selected, wrap, busy, english, onSelect, onSort, onCopy }: {
  data: TablePage; sort: TableOptions['sort']; selected: Cell | null; wrap: boolean; busy: boolean; english: boolean
  onSelect: (cell: Cell) => void; onSort: (column: number) => void; onCopy: (value: string) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  useEffect(() => { if (viewport.current) viewport.current.scrollTop = 0 }, [data])
  return <ScrollArea orientation="both" viewportRef={viewport} tabIndex={0} role="region" aria-labelledby="csv-caption" className="min-h-0 flex-1" contentClassName="min-w-full" aria-busy={busy}>
    <table ref={table} className="csv-table" data-wrap={wrap}>
      <caption id="csv-caption" className="sr-only">{english ? 'CSV file contents. Select a cell to inspect or copy its full value.' : 'CSV 文件内容。选择单元格可查看和复制完整值。'}</caption>
      <thead><tr>
        <th scope="col" className="csv-record">{english ? 'Record' : '记录'}</th>
        {data.columns.map((name, column) => <th key={column} scope="col" aria-sort={sort?.column === column ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
          <Button variant="ghost" aria-disabled={busy} onClick={() => { if (!busy) onSort(column) }} className="csv-sort" title={name || `${english ? 'Column' : '列'} ${column + 1}`}>
            <span className="truncate">{name || `${english ? 'Column' : '列'} ${column + 1}`}</span><ArrowUpDown className="csv-sort-icon" aria-hidden="true" /><ArrowUp className="csv-sort-active" aria-hidden="true" />
          </Button>
        </th>)}
      </tr></thead>
      <tbody>{data.rows.map((row, rowIndex) => <tr key={row.record}>
        <th scope="row" className="csv-record">{row.record}</th>
        {data.columns.map((_, column) => {
          const value = row.cells[column]
          const active = selected ? selected.row === rowIndex && selected.column === column : rowIndex === 0 && column === 0
          return <td key={column} tabIndex={active && !busy ? 0 : -1} data-row={rowIndex} data-column={column} data-selected={selected?.row === rowIndex && selected.column === column}
            onClick={() => { if (!busy) onSelect({ row: rowIndex, column }) }}
            onFocus={() => { if (!busy) onSelect({ row: rowIndex, column }) }}
            onKeyDown={event => {
              if (busy) { event.preventDefault(); return }
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && value !== undefined) { event.preventDefault(); event.stopPropagation(); onCopy(value); return }
              let next = { row: rowIndex, column }
              if (event.key === 'ArrowLeft') next.column--
              else if (event.key === 'ArrowRight') next.column++
              else if (event.key === 'ArrowUp') next.row--
              else if (event.key === 'ArrowDown') next.row++
              else if (event.key === 'Home') next.column = 0
              else if (event.key === 'End') next.column = data.columns.length - 1
              else return
              event.preventDefault(); event.stopPropagation()
              next = { row: Math.max(0, Math.min(data.rows.length - 1, next.row)), column: Math.max(0, Math.min(data.columns.length - 1, next.column)) }
              table.current?.querySelector<HTMLElement>(`td[data-row="${next.row}"][data-column="${next.column}"]`)?.focus()
            }}>
            <span className={value === undefined || value === '' ? 'text-muted-foreground' : undefined}>{value === undefined ? <><span aria-hidden="true">—</span><span className="sr-only">{english ? 'Missing field' : '缺少字段'}</span></> : value === '' ? <><span aria-hidden="true">∅</span><span className="sr-only">{english ? 'Empty value' : '空值'}</span></> : value}</span>
          </td>
        })}
      </tr>)}</tbody>
    </table>
    {data.rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">{data.totalRows ? (english ? 'No matching records.' : '没有匹配的记录。') : (english ? 'No data records in this file.' : '文件中没有数据记录。')}</p>}
  </ScrollArea>
}
