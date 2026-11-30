import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeText, preview } from '../src/preview.mjs'

test('decodes UTF-8 and BOM encodings, preserves empty files', () => {
  assert.deepEqual(decodeText(Buffer.from('你好\n世界'), 'auto', 100), { content: '你好\n世界', encoding: 'utf-8' })
  assert.equal(decodeText(Buffer.from([0xef, 0xbb, 0xbf, 65]), 'auto', 100).content, 'A')
  assert.equal(decodeText(Buffer.from([0xff, 0xfe, 0x2d, 0x4e]), 'auto', 100).content, '中')
  assert.equal(decodeText(Buffer.from([0xfe, 0xff, 0x4e, 0x2d]), 'auto', 100).content, '中')
  assert.equal(decodeText(new Uint8Array(), 'auto', 100).content, '')
})

test('never guesses another encoding after a decode error', () => {
  const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4])
  assert.throws(() => decodeText(gbk, 'auto', 100), /DECODE_FAILED/)
  assert.equal(decodeText(gbk, 'gb18030', 100).content, '中文')
  assert.equal(decodeText(Buffer.from([0xa4, 0xa4, 0xa4, 0xe5]), 'big5', 100).content, '中文')
  assert.throws(() => decodeText(Buffer.from([0xff, 0xfe, 0, 0]), 'auto', 100), /UNSUPPORTED_ENCODING/)
  assert.throws(() => decodeText(Buffer.from([0xff]), 'utf-8', 100), /DECODE_FAILED/)
})

test('rejects binary, oversized output and unsupported encodings', () => {
  assert.throws(() => decodeText(Buffer.from([65, 0, 66]), 'utf-8', 100), /BINARY_CONTENT/)
  assert.throws(() => decodeText(Buffer.from('中文'), 'auto', 5), /TOO_LARGE/)
  assert.throws(() => decodeText(Buffer.from('text'), 'guess', 100), /INVALID_ENCODING/)
})

test('reads only current input in bounded chunks and returns Markdown source', async () => {
  const input = Buffer.from('# 文本\n' + 'a'.repeat(300_000))
  const reads = []
  const result = await preview({ input: { id: 'opaque', size: input.length }, extension: '.md', params: { encoding: 'auto' } }, {
    async read(offset, length) { reads.push([offset, length]); return input.subarray(offset, offset + length) },
  })
  assert.equal(reads.length, 2)
  assert.equal(result.kind, 'markdown')
  assert.equal(result.content, input.toString())
})

test('rejects oversized inputs, unknown formats and partial reads', async () => {
  const request = { input: { id: 'opaque', size: 1 }, extension: '.txt', params: { encoding: 'auto' } }
  const context = { async read() { return new Uint8Array() } }
  await assert.rejects(preview(request, context), /SOURCE_CHANGED/)
  await assert.rejects(preview({ ...request, extension: '.pdf' }, context), /UNSUPPORTED/)
  await assert.rejects(preview({ ...request, input: { size: 1024 * 1024 + 1 } }, context), /TOO_LARGE/)
})
