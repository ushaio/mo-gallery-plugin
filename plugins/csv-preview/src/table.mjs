import Papa from 'papaparse'

export const LIMITS = Object.freeze({ inputBytes: 16 * 1024 * 1024, rows: 100_000, columns: 256, cells: 1_000_000, cellBytes: 64 * 1024, resultBytes: 2.5 * 1024 * 1024 })
const encodings = new Set(['auto', 'utf-8', 'utf-16le', 'utf-16be', 'gb18030', 'big5'])
const delimiters = new Set([',', '\t', ';', '|'])
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

function optionsOf(value) {
  if (!value || typeof value !== 'object' || !encodings.has(value.encoding) || !delimiters.has(value.delimiter) || typeof value.header !== 'boolean' || typeof value.query !== 'string' || value.query.length > 256 || !Number.isSafeInteger(value.page) || value.page < 0 || ![1, 5, 10, 25, 50, 100, 200].includes(value.pageSize)) throw new Error('CSV_INVALID_OPTIONS')
  if (value.sort !== null && (!value.sort || !Number.isSafeInteger(value.sort.column) || value.sort.column < 0 || !['asc', 'desc'].includes(value.sort.direction))) throw new Error('CSV_INVALID_OPTIONS')
  return value
}

function decode(bytes, requested) {
  let encoding = requested
  if (encoding === 'auto') {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) || (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff)) throw new Error('CSV_UNSUPPORTED_ENCODING')
    encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  }
  let content
  try { content = new TextDecoder(encoding, { fatal: true }).decode(bytes) }
  catch { throw new Error('CSV_DECODE_FAILED') }
  if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u.test(content)) throw new Error('CSV_BINARY_CONTENT')
  return { content, encoding }
}

function parse(content, options) {
  if (content === '') return []
  const records = []
  let cellCount = 0
  let cursor = 0
  let failure
  Papa.parse(content, {
    delimiter: options.delimiter, header: false, dynamicTyping: false, skipEmptyLines: false,
    step(result, parser) {
      const reject = message => { failure = new Error(message); parser.abort() }
      if (result.errors.length) { reject(`CSV_PARSE_ERROR: record=${records.length + 1} code=${result.errors[0].code}`); return }
      if (cursor === content.length && /[\r\n]$/.test(content) && result.data.length === 1 && result.data[0] === '') return
      cursor = result.meta.cursor
      if (result.data.length > LIMITS.columns) { reject('CSV_TOO_MANY_COLUMNS'); return }
      cellCount += result.data.length
      if (cellCount > LIMITS.cells) { reject('CSV_TOO_MANY_CELLS'); return }
      if (result.data.some(value => Buffer.byteLength(value, 'utf8') > LIMITS.cellBytes)) { reject('CSV_CELL_TOO_LARGE'); return }
      records.push(result.data)
      if (records.length > LIMITS.rows + 2) reject('CSV_TOO_MANY_ROWS')
    },
  })
  if (failure) throw failure
  if (records.length - Number(options.header && records.length > 0) > LIMITS.rows) throw new Error('CSV_TOO_MANY_ROWS')
  return records
}

export async function table(request, context) {
  if (!['.csv', '.tsv'].includes(request.extension)) throw new Error('CSV_UNSUPPORTED_FORMAT')
  if (!Number.isSafeInteger(request.input?.size) || request.input.size < 0 || request.input.size > LIMITS.inputBytes) throw new Error('CSV_TOO_LARGE')
  const options = optionsOf(request.params)
  const bytes = new Uint8Array(request.input.size)
  for (let offset = 0; offset < bytes.length; offset += 256 * 1024) {
    const length = Math.min(256 * 1024, bytes.length - offset)
    const chunk = await context.read(offset, length)
    if (!(chunk instanceof Uint8Array) || chunk.length !== length) throw new Error('CSV_SOURCE_CHANGED')
    bytes.set(chunk, offset)
  }
  const { content, encoding } = decode(bytes, options.encoding)
  const records = parse(content, options)
  const width = records.reduce((max, row) => Math.max(max, row.length), 0)
  const heading = options.header && records.length ? records[0] : []
  const columns = Array.from({ length: width }, (_, index) => index < heading.length ? heading[index] : '')
  if (options.sort && options.sort.column >= width) throw new Error('CSV_INVALID_OPTIONS')
  const start = Number(options.header && records.length > 0)
  const expectedWidth = records.length ? records[0].length : 0
  const query = options.query.toLocaleLowerCase('en')
  let irregularRows = 0
  const matches = []
  for (let index = start; index < records.length; index++) {
    const cells = records[index]
    if (cells.length !== expectedWidth) irregularRows++
    if (!query || cells.some(value => value.toLocaleLowerCase('en').includes(query))) matches.push({ record: index + 1, cells })
  }
  if (options.sort) {
    const { column, direction } = options.sort
    matches.sort((a, b) => {
      const av = a.cells[column], bv = b.cells[column]
      if (av === undefined) return bv === undefined ? 0 : 1
      if (bv === undefined) return -1
      return collator.compare(av, bv) * (direction === 'asc' ? 1 : -1)
    })
  }
  const pageCount = Math.max(1, Math.ceil(matches.length / options.pageSize))
  const page = Math.min(options.page, pageCount - 1)
  const response = { encoding, delimiter: options.delimiter, header: options.header, columns, rows: matches.slice(page * options.pageSize, (page + 1) * options.pageSize), totalRows: records.length - start, matchedRows: matches.length, page, pageSize: options.pageSize, pageCount, irregularRows }
  if (Buffer.byteLength(JSON.stringify(response), 'utf8') > LIMITS.resultBytes) throw new Error(options.pageSize === 1 ? 'CSV_RECORD_TOO_LARGE' : 'CSV_PAGE_TOO_LARGE')
  return response
}
