import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writePsdBuffer } from 'ag-psd'

const pluginDir = fileURLToPath(new URL('..', import.meta.url))
const entry = join(pluginDir, 'dist', 'main.mjs')
const skip = !existsSync(entry) ? 'run pnpm build first' : false

function psdFile() {
  const width = 32, height = 24
  const composite = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < composite.length; index += 4) {
    composite[index] = 30; composite[index + 1] = 120; composite[index + 2] = 200; composite[index + 3] = 255
  }
  const layerData = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < layerData.length; index += 4) {
    layerData[index] = 240; layerData[index + 1] = 90; layerData[index + 2] = 70; layerData[index + 3] = 255
  }
  const buffer = writePsdBuffer({
    width, height,
    children: [{ name: 'Fixture layer', left: 2, top: 2, imageData: { data: layerData, width, height } }],
    imageData: { data: composite, width, height },
  })
  const directory = mkdtempSync(join(tmpdir(), 'psd-preview-'))
  const file = join(directory, 'fixture.psd')
    writeFileSync(file, buffer)
  return { buffer, file }
}

function connect(file, buffer) {
  const child = spawn(process.execPath, [entry], { cwd: pluginDir, stdio: ['pipe', 'pipe', 'inherit'] })
  const pending = new Map()
  let sequence = 0
  const lines = createInterface({ input: child.stdout })
  lines.on('line', line => {
    const message = JSON.parse(line)
    if (message.method === 'host.transfer.read' && typeof message.id === 'number') {
      const { offset, length } = message.params
      const data = buffer.subarray(offset, offset + length)
      child.stdin.write(JSON.stringify({
        jsonrpc: '2.0', id: message.id,
        result: { data: data.toString('base64'), offset, next: offset + data.length, eof: offset + data.length >= buffer.length },
      }) + '\n')
      return
    }
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  })
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`timeout: ${method}`)) }, 20_000)
    pending.set(id, message => { clearTimeout(timer); resolve(message) })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
  const close = () => new Promise(resolve => { child.once('close', resolve); child.stdin.end() })
  return { call, close, file }
}

test('file-preview plugin speaks the SDK protocol end to end', { skip }, async () => {
  const { buffer, file } = psdFile()
  const plugin = connect(file, buffer)
  try {
    const manifest = await plugin.call('plugin.getManifest')
    assert.equal(manifest.result.id, 'psd-preview')
    assert.deepEqual(manifest.result.contributions, [{ domain: 'file-preview', apiVersion: '1', capabilities: ['preview'] }])

    const formats = await plugin.call('file-preview.getFormats')
    assert.deepEqual(formats.result, { formats: [{ extensions: ['.psd', '.psb'] }] })

    const document = await plugin.call('file-preview.invoke', {
      input: { id: 'fixture', size: buffer.length }, extension: '.psd', method: 'document', params: {},
    })
    assert.equal(document.result.document.width, 32)
    assert.equal(document.result.layerCount, 1)
    assert.equal(document.result.layers[0].name, 'Fixture layer')
    assert.match(document.result.composite.dataUrl, /^data:image\/jpeg;base64,/)

    const layer = await plugin.call('file-preview.invoke', {
      input: { id: 'fixture', size: buffer.length }, extension: '.psd', method: 'layer', params: { path: [0] },
    })
    assert.equal(layer.result.name, 'Fixture layer')
    assert.match(layer.result.dataUrl, /^data:image\/jpeg;base64,/)

    const unknown = await plugin.call('file-preview.invoke', {
      input: { id: 'fixture', size: buffer.length }, extension: '.psd', method: 'nope', params: {},
    })
    assert.ok(unknown.error)
    assert.match(unknown.error.message, /PSD_UNKNOWN_METHOD/)
  } finally {
    await plugin.close()
  }
})
