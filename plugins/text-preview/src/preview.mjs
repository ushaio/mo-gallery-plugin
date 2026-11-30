export const formats = [
  { kind: 'markdown', extensions: ['.md', '.markdown'] },
  { kind: 'text', extensions: ['.txt', '.text', '.log', '.json', '.jsonl', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.csv', '.tsv', '.xml', '.html', '.htm', '.css', '.js', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs', '.sql', '.sh', '.ps1', '.bat', '.c', '.h', '.cpp', '.hpp', '.java', '.kt', '.swift', '.rb', '.php', '.vue', '.svelte', '.scss', '.less', '.tex', '.bib', '.srt', '.vtt'] },
]

const encodings = new Set(['auto', 'utf-8', 'utf-16le', 'utf-16be', 'gb18030', 'big5'])

export function decodeText(bytes, requestedEncoding, maxContentBytes) {
  if (!encodings.has(requestedEncoding)) throw new Error('FILE_PREVIEW_INVALID_ENCODING')
  let encoding = requestedEncoding
  if (encoding === 'auto') {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) || (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff)) throw new Error('FILE_PREVIEW_UNSUPPORTED_ENCODING')
    encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  }
  let content
  try {
    content = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error('FILE_PREVIEW_DECODE_FAILED')
  }
  if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u.test(content)) throw new Error('FILE_PREVIEW_BINARY_CONTENT')
  if (Buffer.byteLength(content, 'utf8') > maxContentBytes) throw new Error('FILE_PREVIEW_TOO_LARGE')
  return { content, encoding }
}

export async function preview(request, context) {
  const format = formats.find(format => format.extensions.includes(request.extension))
  if (!format) throw new Error('FILE_PREVIEW_UNSUPPORTED')
  if (!Number.isSafeInteger(request.input?.size) || request.input.size < 0 || request.input.size > 1024 * 1024) throw new Error('FILE_PREVIEW_TOO_LARGE')
  const bytes = new Uint8Array(request.input.size)
  for (let offset = 0; offset < bytes.length; offset += 256 * 1024) {
    const length = Math.min(256 * 1024, bytes.length - offset)
    const chunk = await context.read(offset, length)
    if (chunk.length !== length) throw new Error('FILE_PREVIEW_SOURCE_CHANGED')
    bytes.set(chunk, offset)
  }
  return { kind: format.kind, ...decodeText(bytes, request.params?.encoding, 512 * 1024) }
}
