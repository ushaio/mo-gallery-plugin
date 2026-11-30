import assert from 'node:assert/strict'
import test from 'node:test'
import { table, LIMITS } from '../src/table.mjs'

async function read(text, overrides = {}, extension = '.csv') {
  const bytes = typeof text === 'string' ? Buffer.from(text) : text
  const request = { input: { id: 'current-file', size: bytes.length }, extension, params: { encoding: 'auto', delimiter: extension === '.tsv' ? '\t' : ',', header: true, query: '', sort: null, page: 0, pageSize: 50, ...overrides } }
  return table(request, { read: async (offset, length) => bytes.subarray(offset, offset + length) })
}

test('quoted separators, escaped quotes, multiline cells and exact values survive parsing', async () => {
  const value = await read('ID,name,note,value\r\n00123,"A,B","hello\r\nworld",9007199254740993\r\n00002,"say ""hi""",=SUM(A1:A2),2026-01-01\r\n')
  assert.deepEqual(value.columns, ['ID', 'name', 'note', 'value'])
  assert.deepEqual(value.rows, [
    { record: 2, cells: ['00123', 'A,B', 'hello\r\nworld', '9007199254740993'] },
    { record: 3, cells: ['00002', 'say "hi"', '=SUM(A1:A2)', '2026-01-01'] },
  ])
  assert.equal(value.totalRows, 2)
})

test('TSV, semicolon and pipe are explicit, with no delimiter guessing', async () => {
  assert.equal((await read('a\tb\n1\t2', {}, '.tsv')).rows[0].cells[1], '2')
  assert.equal((await read('a;b\n1;2', { delimiter: ';' })).columns.length, 2)
  assert.equal((await read('a|b\n1|2', { delimiter: '|' })).columns.length, 2)
  assert.equal((await read('a;b\n1;2')).columns.length, 1)
})

test('duplicate/blank headings and ragged rows preserve their positional fields', async () => {
  const value = await read('name,,name\nx,\ny,z,q,extra')
  assert.deepEqual(value.columns, ['name', '', 'name', ''])
  assert.deepEqual(value.rows[0].cells, ['x', ''])
  assert.deepEqual(value.rows[1].cells, ['y', 'z', 'q', 'extra'])
  assert.equal(value.irregularRows, 2)
  const withoutHeader = await read('name,,name\nx,', { header: false })
  assert.equal(withoutHeader.totalRows, 2)
  assert.equal(withoutHeader.rows[0].record, 1)
  assert.deepEqual(withoutHeader.columns, ['', '', ''])
})

test('empty files and empty records are distinguished from the terminal line separator', async () => {
  assert.deepEqual((await read('')).rows, [])
  assert.deepEqual((await read('')).columns, [])
  assert.equal((await read('a,b\n')).totalRows, 0)
  assert.equal((await read('a,b\n\n')).totalRows, 1)
  assert.deepEqual((await read('a,b\n,')).rows[0].cells, ['', ''])
})

test('filter and numeric-aware string sort operate on all rows before paging', async () => {
  const text = 'id,name\n' + Array.from({ length: 80 }, (_, index) => `${String(80-index).padStart(3, '0')},${index % 2 ? 'other' : 'Match'}`).join('\n')
  const value = await read(text, { query: 'match', sort: { column: 0, direction: 'asc' }, page: 1, pageSize: 25 })
  assert.equal(value.totalRows, 80)
  assert.equal(value.matchedRows, 40)
  assert.equal(value.pageCount, 2)
  assert.equal(value.rows.length, 15)
  assert.equal(value.rows[0].cells[0], '052')
  assert.equal(value.rows[0].record, 30)
  const empty = await read(text, { query: 'not found' })
  assert.equal(empty.matchedRows, 0)
  assert.deepEqual(empty.rows, [])
})

test('strict encoding supports BOM and explicit GB18030 and never retries UTF-8', async () => {
  assert.equal((await read(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('列\n值', 'utf16le')]))).rows[0].cells[0], '值')
  const gb = Buffer.from([0xd6, 0xd0, 0x0a, 0xce, 0xc4])
  await assert.rejects(read(gb), /CSV_DECODE_FAILED/)
  assert.equal((await read(gb, { encoding: 'gb18030' })).rows[0].cells[0], '文')
  await assert.rejects(read(Buffer.from([0xff, 0xfe, 0, 0])), /CSV_UNSUPPORTED_ENCODING/)
})

test('malformed quoting, binary input and invalid options fail explicitly', async () => {
  await assert.rejects(read('a,b\n"unfinished,2'), /CSV_PARSE_ERROR/)
  await assert.rejects(read('a\n\0'), /CSV_BINARY_CONTENT/)
  for (const params of [{ delimiter: ':' }, { encoding: 'guess' }, { page: -1 }, { pageSize: 10000 }, { header: 'yes' }, { query: 'x'.repeat(257) }, { sort: { column: 0, direction: 'weird' } }, { sort: { column: 99, direction: 'asc' } }]) {
    await assert.rejects(read('a\n1', params), /CSV_INVALID_OPTIONS/)
  }
  await assert.rejects(read('a', {}, '.exe'), /CSV_UNSUPPORTED_FORMAT/)
})

test('input, dimensions, cell and response budgets reject without silent truncation', async () => {
  await assert.rejects(table({ input: { size: LIMITS.inputBytes + 1 }, extension: '.csv', params: {} }, { read() { throw new Error('must not read') } }), /CSV_TOO_LARGE/)
  await assert.rejects(read(Array.from({ length: LIMITS.columns + 1 }, () => 'x').join(',')), /CSV_TOO_MANY_COLUMNS/)
  await assert.rejects(read('a\n' + 'x'.repeat(LIMITS.cellBytes + 1)), /CSV_CELL_TOO_LARGE/)
  await assert.rejects(read('a\n' + Array.from({ length: LIMITS.rows + 1 }, () => 'x').join('\n')), /CSV_TOO_MANY_ROWS/)
  await assert.rejects(read('a\n' + Array.from({ length: 50 }, () => 'x'.repeat(60_000)).join('\n')), /CSV_PAGE_TOO_LARGE/)
})

test('short transfer is rejected and reads are bounded to the current file', async () => {
  const bytes = Buffer.from('a\n' + 'z'.repeat(20_000) + '\n' + Array.from({ length: 20 }, () => 'v'.repeat(20_000)).join('\n'))
  const reads = []
  const request = { input: { id: 'opaque', size: bytes.length }, extension: '.csv', params: { encoding: 'auto', delimiter: ',', header: true, query: '', sort: null, page: 0, pageSize: 25 } }
  await table(request, { read: async (offset, length) => { reads.push([offset, length]); return bytes.subarray(offset, offset + length) } })
  assert.equal(reads.length, 2)
  assert.ok(reads.every(([offset, length]) => length <= 256 * 1024 && offset + length <= bytes.length))
  await assert.rejects(table(request, { read: async () => new Uint8Array() }), /CSV_SOURCE_CHANGED/)
})

test('terminal separator does not consume the field budget', async () => {
  const line = Array.from({ length: 10 }, () => 'x').join(',')
  const text = Array.from({ length: LIMITS.rows }, () => line).join('\n')
  assert.equal((await read(text + '\n', { header: false })).totalRows, LIMITS.rows)
})

test('large records can use an explicit single-record page and oversized single records fail clearly', async () => {
  const row = `${'x'.repeat(60_000)},${'y'.repeat(60_000)}`
  const text = 'a,b\n' + Array.from({ length: 25 }, () => row).join('\n')
  await assert.rejects(read(text, { pageSize: 25 }), /CSV_PAGE_TOO_LARGE/)
  assert.equal((await read(text, { pageSize: 1 })).rows.length, 1)
  const wide = Array.from({ length: 50 }, () => 'x'.repeat(60_000)).join(',')
  await assert.rejects(read(wide, { pageSize: 1, header: false }), /CSV_RECORD_TOO_LARGE/)
})
