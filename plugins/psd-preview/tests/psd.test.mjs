import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writePsdBuffer } from 'ag-psd'
import {
  LIMITS, documentPreview, layerPreview, resizeRGBA, toRGBA8, describeLayers,
  flattenCheckerboard, hasTransparency, validateLayerPath, inspectHeader,
} from '../src/psd.mjs'

function fixture({ width = 64, height = 48, alpha = false, layers = 2 } = {}) {
  const composite = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      composite[index] = 40 + (x % 32) * 4
      composite[index + 1] = 90
      composite[index + 2] = 160
      composite[index + 3] = alpha && x < width / 2 ? 0 : 255
    }
  }
  const children = []
  for (let index = 0; index < layers; index++) {
    const width = 24, height = 16
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4
        data[at] = 220 - index * 60; data[at + 1] = 60 + index * 80; data[at + 2] = 80; data[at + 3] = 255
      }
    }
    children.push({
      name: index === 0 ? 'Background block' : 'Highlight block',
      left: 4 + index * 10, top: 8 + index * 8,
      imageData: { data, width, height },
    })
  }
  const psd = { width, height, children, imageData: { data: composite, width, height } }
  return writePsdBuffer(psd)
}

function reader(buffer) {
  return { read: async (offset, length) => buffer.subarray(offset, offset + length) }
}

function request(buffer, extension = '.psd') {
  return { input: { id: 'transfer-1', size: buffer.length }, extension, method: 'document', params: {} }
}

function header({ width, height, depth = 8, mode = 3, channels = 4, version = 1 }) {
  const data = Buffer.alloc(26)
  data.write('8BPS', 0, 'ascii')
  data.writeUInt16BE(version, 4)
  data.writeUInt16BE(channels, 12)
  data.writeUInt32BE(height, 14)
  data.writeUInt32BE(width, 18)
  data.writeUInt16BE(depth, 22)
  data.writeUInt16BE(mode, 24)
  return data
}

/** Pads the layer section so the file crosses the full-read limit while the
 * flattened image data stays intact at the end of the file. */
function inflateLayerSection(buffer, extraBytes) {
  const colorLength = buffer.readUInt32BE(26)
  const resourcesOffset = 26 + 4 + colorLength
  const resourcesLength = buffer.readUInt32BE(resourcesOffset)
  const layerOffset = resourcesOffset + 4 + resourcesLength
  const layerLength = buffer.readUInt32BE(layerOffset)
  const lengthField = Buffer.from(buffer.subarray(layerOffset, layerOffset + 4))
  lengthField.writeUInt32BE(layerLength + extraBytes)
  return Buffer.concat([
    buffer.subarray(0, layerOffset),
    lengthField,
    buffer.subarray(layerOffset + 4, layerOffset + 4 + layerLength),
    Buffer.alloc(extraBytes),
    buffer.subarray(layerOffset + 4 + layerLength),
  ])
}

test('document preview returns metadata, layer tree and a JPEG composite', async () => {
  const buffer = fixture()
  const result = await documentPreview(request(buffer), reader(buffer))
  assert.equal(result.document.width, 64)
  assert.equal(result.document.height, 48)
  assert.equal(result.document.colorMode, 'rgb')
  assert.equal(result.layerCount, 2)
  assert.match(result.composite.dataUrl, /^data:image\/jpeg;base64,/)
  assert.equal(result.composite.width, 64)
  assert.equal(result.composite.height, 48)
  assert.equal(result.composite.hasAlpha, false)
  const first = result.layers[0]
  assert.equal(first.name, 'Background block')
  assert.equal(first.kind, 'layer')
  assert.deepEqual(first.path, [0])
  assert.deepEqual(first.bounds, { left: 4, top: 8, right: 28, bottom: 24 })
  assert.equal(first.width, 24)
  assert.equal(first.height, 16)
  assert.equal(first.visible, true)
})

test('transparent composites are flattened onto a checkerboard for JPEG', async () => {
  const buffer = fixture({ alpha: true })
  const result = await documentPreview(request(buffer), reader(buffer))
  assert.equal(result.composite.hasAlpha, true)
  // Current flattenCheckerboard always ends opaque, so the encoded image has no
  // transparent pixels left to turn black in JPEG.
  const dest = new Uint8ClampedArray([0, 0, 0, 0])
  flattenCheckerboard(dest, 1, 1)
  assert.equal(dest[3], 255)
})

test('layer preview resolves a path and renders a thumbnail', async () => {
  const buffer = fixture()
  const result = await layerPreview({ ...request(buffer), method: 'layer', params: { path: [1] } }, reader(buffer))
  assert.equal(result.name, 'Highlight block')
  assert.match(result.dataUrl, /^data:image\/jpeg;base64,/)
  assert.ok(result.width <= LIMITS.layerEdge && result.height <= LIMITS.layerEdge)
})

test('layer preview rejects an unknown path', async () => {
  const buffer = fixture()
  await assert.rejects(() => layerPreview({ ...request(buffer), params: { path: [9] } }, reader(buffer)), /PSD_LAYER_NOT_FOUND/)
})

test('group layers still appear in the tree but expose no own pixels', async () => {
  const psd = { width: 8, height: 8, children: [{ name: 'Group', children: [] }], imageData: { data: new Uint8ClampedArray(8 * 8 * 4), width: 8, height: 8 } }
  const { layers, layerCount, truncated } = describeLayers(psd.children)
  assert.equal(layerCount, 1)
  assert.equal(truncated, false)
  assert.equal(layers[0].kind, 'group')
  assert.deepEqual(layers[0].children, [])
})

test('resizeRGBA averages a box and never upscales', () => {
  const source = new Uint8ClampedArray([
    0, 0, 0, 255, 100, 100, 100, 255,
    100, 100, 100, 255, 200, 200, 200, 255,
  ])
  const out = resizeRGBA(source, 2, 2, 1, 1)
  assert.deepEqual(Array.from(out), [100, 100, 100, 255])
  assert.equal(resizeRGBA(source, 2, 2, 2, 2), source)
})

test('toRGBA8 scales 16-bit pixels and rejects short buffers', () => {
  const wide = { data: new Uint16Array([0, 65535, 32768, 65535]), width: 1, height: 1 }
  assert.deepEqual(Array.from(toRGBA8(wide).data), [0, 255, 128, 255])
  assert.throws(() => toRGBA8({ data: new Uint16Array([0]), width: 1, height: 1 }), /PSD_NO_PIXELS/)
})

test('hasTransparency ignores opaque alpha and detects translucent alpha', () => {
  assert.equal(hasTransparency(new Uint8ClampedArray([0, 0, 0, 255])), false)
  assert.equal(hasTransparency(new Uint8ClampedArray([0, 0, 0, 254])), true)
})

test('layer paths require positive, bounded integer indexes', () => {
  assert.deepEqual(validateLayerPath([0, 2]), [0, 2])
  assert.throws(() => validateLayerPath([]), /PSD_INVALID_PATH/)
  assert.throws(() => validateLayerPath([-1]), /PSD_INVALID_PATH/)
  assert.throws(() => validateLayerPath(['1']), /PSD_INVALID_PATH/)
})

test('oversized files fail before a transfer', async () => {
  await assert.rejects(() => documentPreview({ ...request(Buffer.alloc(0)), input: { id: 'x', size: LIMITS.maxFileBytes + 1 } }, reader(Buffer.alloc(26))), /PSD_TOO_LARGE/)
  await assert.rejects(() => layerPreview({ ...request(Buffer.alloc(0)), input: { id: 'x', size: LIMITS.layerFileBytes + 1 }, params: { path: [0] } }, reader(Buffer.alloc(26))), /PSD_LAYER_TOO_LARGE/)
})

test('files over the full-read limit rebuild a composite-only document', async () => {
  const base = fixture()
  const big = inflateLayerSection(base, 64 * 1024 * 1024)
  assert.ok(big.length > LIMITS.fullReadBytes)
  const result = await documentPreview(request(big), reader(big))
  assert.equal(result.compositeOnly, true)
  assert.deepEqual(result.layers, [])
  assert.equal(result.layerCount, 2)
  assert.equal(result.document.width, 64)
  assert.equal(result.composite.width, 64)
  assert.match(result.composite.dataUrl, /^data:image\/jpeg;base64,/)
})

test('unsupported extensions and truncated headers are rejected', async () => {
  const buffer = fixture()
  await assert.rejects(() => documentPreview(request(buffer, '.tif'), reader(buffer)), /PSD_UNSUPPORTED/)
  await assert.rejects(() => documentPreview({ ...request(buffer), input: { id: 'x', size: 12 } }, reader(buffer)), /PSD_INVALID_REQUEST/)
})

test('header validation catches bad signatures, oversized canvases and exotic depths', async () => {
  await assert.rejects(() => inspectHeader(reader(Buffer.from('NOTAPSD!' + 'x'.repeat(18))), 26), /PSD_INVALID/)
  await assert.rejects(() => inspectHeader(reader(header({ width: 20000, height: 20000 })), 26), /PSD_TOO_MANY_PIXELS/)
  await assert.rejects(() => inspectHeader(reader(header({ width: 10, height: 10, depth: 64 })), 26), /PSD_UNSUPPORTED_DEPTH/)
  await assert.rejects(() => inspectHeader(reader(header({ width: 10, height: 10, mode: 8 })), 26), /PSD_UNSUPPORTED_COLOR/)
  const ok = await inspectHeader(reader(header({ width: 10, height: 10 })), 26)
  assert.equal(ok.width, 10)
})
