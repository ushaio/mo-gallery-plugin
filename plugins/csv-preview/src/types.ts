export interface TableOptions {
  encoding: string
  delimiter: string
  header: boolean
  query: string
  sort: { column: number; direction: 'asc' | 'desc' } | null
  page: number
  pageSize: number
}

export interface TablePage {
  encoding: string
  delimiter: string
  header: boolean
  columns: string[]
  rows: { record: number; cells: string[] }[]
  totalRows: number
  matchedRows: number
  page: number
  pageSize: number
  pageCount: number
  irregularRows: number
}

export interface Cell { row: number; column: number }
