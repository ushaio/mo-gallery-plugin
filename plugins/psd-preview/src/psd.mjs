import { initializeCanvas, readPsd } from 'ag-psd'
import jpeg from 'jpeg-js'

export const LIMITS = Object.freeze({
  // Reading the whole document (metadata plus the layer tree) stays within the
  // host's 64 MiB read budget. Larger files fall back to a composite-only read
  // that skips the layer section, so a 66 MB PSD still renders its flattened
  // image. The header probe and chunk alignment need a little slack.
  fullReadBytes: 64 * 1024 * 1024 - 64 * 1024,
  // Budget for the rebuilt composite-only document: header, colour mode,
  // image resources and the flattened image data.
  readBudgetBytes: 64 * 1024 * 1024 - 512 * 1024,
  maxFileBytes: 2 * 1024 * 1024 * 1024,
  layerFileBytes: 32 * 1024 * 1024,
  chunkBytes: 256 * 1024,
  pixels: 40_000_000,
  decodeBytes: 320 * 1024 * 1024,
  maxEdge: 1600,
  layerEdge: 192,
  resultBytes: 2_600_000,
  layers: 4096,
  depth: 48,
})

const COLOR_MODES = ['bitmap', 'grayscale', 'indexed', 'rgb', 'cmyk', '', '', 'multichannel', 'duotone', 'lab']

// ag-psd only needs these two factories when `useImageData` is enabled. Layer
// thumbnails and the composite are decoded into plain pixel buffers, so a real
// canvas (and a native dependency) is never required.
initializeCanvas(
  () => { throw new Error('PSD_CANVAS_UNAVAILABLE') },
  (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
)

function fail(code, detail) {
  throw new Error(detail ? `${code}: ${detail}` : code)
}

export function validateRequest(request, allowedBytes) {
  if (!request || typeof request !== 'object' || !request.input || typeof request.input.id !== 'string' ||
      !request.input.id.length || request.input.id.length > 256) {
    fail('PSD_INVALID_REQUEST')
  }
  const size = request.input.size
  if (!Number.isSafeInteger(size) || size < 26) fail('PSD_INVALID_REQUEST')
  if (size > allowedBytes) fail(allowedBytes === LIMITS.layerFileBytes ? 'PSD_LAYER_TOO_LARGE' : 'PSD_TOO_LARGE')
  if (request.extension !== '.psd' && request.extension !== '.psb') fail('PSD_UNSUPPORTED')
  return size
}

/** Reads the 26-byte file header before the whole document so oversized or
 * unsupported files fail before a 64 MiB transfer and a large decode. */
export async function inspectHeader(context, size) {
  const head = await context.read(0, 26)
  if (!(head instanceof Uint8Array) || head.length !== 26) fail('PSD_SOURCE_CHANGED')
  const buffer = Buffer.from(head)
  if (buffer.toString('ascii', 0, 4) !== '8BPS') fail('PSD_INVALID', 'missing 8BPS signature')
  const version = buffer.readUInt16BE(4)
  if (version !== 1 && version !== 2) fail('PSD_INVALID', 'unsupported version')
  const channels = buffer.readUInt16BE(12)
  const height = buffer.readUInt32BE(14)
  const width = buffer.readUInt32BE(18)
  const depth = buffer.readUInt16BE(22)
  const mode = buffer.readUInt16BE(24)
  if (channels < 1 || channels > 56) fail('PSD_INVALID', 'invalid channel count')
  if (width < 1 || height < 1 || width * height > LIMITS.pixels) fail('PSD_TOO_MANY_PIXELS')
  if (![1, 8, 16, 32].includes(depth)) fail('PSD_UNSUPPORTED_DEPTH')
  if (![0, 1, 2, 3, 4].includes(mode)) fail('PSD_UNSUPPORTED_COLOR')
  return { version, width, height, depth, mode, channels }
}

export function validateMaxEdge(value) {
  if (value === undefined) return LIMITS.maxEdge
  if (!Number.isSafeInteger(value) || value < 256 || value > LIMITS.maxEdge) fail('PSD_INVALID_REQUEST')
  return value
}

export function validateLayerPath(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > LIMITS.depth) fail('PSD_INVALID_PATH')
  for (const index of value) {
    if (!Number.isSafeInteger(index) || index < 0 || index > 9_999_999) fail('PSD_INVALID_PATH')
  }
  return value
}

export async function readSource(context, size) {
  return readRange(context, 0, size)
}

async function readRange(context, start, length) {
  if (length === 0) return Buffer.alloc(0)
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) || length < 1) fail('PSD_INVALID')
  const buffer = Buffer.allocUnsafe(length)
  let offset = 0
  while (offset < length) {
    const chunkLength = Math.min(LIMITS.chunkBytes, length - offset)
    const chunk = await context.read(start + offset, chunkLength)
    if (!(chunk instanceof Uint8Array) || chunk.length !== chunkLength) fail('PSD_SOURCE_CHANGED')
    buffer.set(chunk, offset)
    offset += chunkLength
  }
  return buffer
}

/**
 * PSD files keep the flattened composite after the (often huge) layer section.
 * Reading the file header and the section lengths lets us rebuild a valid PSD
 * containing the metadata and image data only, without ever transferring the
 * layer bytes. The document still opens with its flattened picture; the layer
 * tree is intentionally omitted and the viewer says so.
 */
export async function readCompositeSource(context, size, version) {
  const wide = version === 2
  const lengthBytes = wide ? 8 : 4
  const readLength = async offset => {
    if (offset + lengthBytes > size) fail('PSD_INVALID')
    const raw = await readRange(context, offset, lengthBytes)
    const value = wide ? Number(raw.readBigUInt64BE(0)) : raw.readUInt32BE(0)
    if (!Number.isSafeInteger(value) || value < 0) fail('PSD_INVALID')
    return value
  }

  let offset = 26
  const sections = []
  for (let index = 0; index < 3; index++) {
    const length = await readLength(offset)
    if (offset + lengthBytes + length > size) fail('PSD_INVALID')
    sections.push({ offset, length, dataStart: offset + lengthBytes, dataEnd: offset + lengthBytes + length })
    offset += lengthBytes + length
  }
  const [colorMode, imageResources, layerAndMask] = sections
  if (layerAndMask.dataEnd > size) fail('PSD_INVALID')
  const imageStart = layerAndMask.dataEnd
  if (size - imageStart < 2) fail('PSD_INVALID')

  // The layer count lives at the start of the layer info block. Read only those
  // few bytes so the viewer can still report the document's layer total.
  let layerCount = 0
  if (layerAndMask.length >= lengthBytes + 2) {
    const infoOffset = layerAndMask.dataStart + lengthBytes
    if (infoOffset + 2 <= layerAndMask.dataEnd) {
      const raw = await readRange(context, infoOffset, 2)
      layerCount = Math.abs(raw.readInt16BE(0))
    }
  }

  const imageBytes = size - imageStart
  const totalBytes = 26 + (lengthBytes + colorMode.length) + (lengthBytes + imageResources.length) +
    lengthBytes + imageBytes
  if (totalBytes > LIMITS.readBudgetBytes) fail('PSD_COMPOSITE_TOO_LARGE')

  const header = await readRange(context, 0, 26)
  const colorLength = await readRange(context, colorMode.offset, lengthBytes)
  const colorData = await readRange(context, colorMode.dataStart, colorMode.length)
  const resourceLength = await readRange(context, imageResources.offset, lengthBytes)
  const resourceData = await readRange(context, imageResources.dataStart, imageResources.length)
  const imageData = await readRange(context, imageStart, imageBytes)

  return {
    buffer: Buffer.concat([
      header,
      colorLength,
      colorData,
      resourceLength,
      resourceData,
      // Replace the layer and mask section with an empty one.
      Buffer.alloc(lengthBytes),
      imageData,
    ]),
    layerCount,
  }
}

function parse(buffer, { layers, composite }) {
  let psd
  try {
    psd = readPsd(buffer, {
      useImageData: true,
      skipThumbnail: true,
      skipLinkedFilesData: true,
      skipLayerImageData: !layers,
      skipCompositeImageData: !composite,
      logMissingFeatures: false,
      throwForMissingFeatures: false,
      totalMemoryLimit: LIMITS.decodeBytes,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/Color mode not supported/i.test(message)) fail('PSD_UNSUPPORTED_COLOR')
    if (/bitsPerChannel/i.test(message)) fail('PSD_UNSUPPORTED_DEPTH')
    if (/PSD_CANVAS_UNAVAILABLE/i.test(message)) fail('PSD_UNSUPPORTED')
    fail('PSD_INVALID', message)
  }
  if (!Number.isSafeInteger(psd.width) || !Number.isSafeInteger(psd.height) ||
      psd.width < 1 || psd.height < 1 || psd.width * psd.height > LIMITS.pixels) {
    fail('PSD_TOO_MANY_PIXELS')
  }
  return psd
}

/** Convert ag-psd pixel buffers (8/16-bit / 32-bit float) to 8-bit RGBA. */
export function toRGBA8(imageData) {
  if (!imageData || !imageData.data || !Number.isSafeInteger(imageData.width) || !Number.isSafeInteger(imageData.height) ||
      imageData.width < 1 || imageData.height < 1) fail('PSD_NO_PIXELS')
  const { data, width, height } = imageData
  const pixels = width * height
  if (data.length < pixels * 4) fail('PSD_NO_PIXELS')
  if (data.BYTES_PER_ELEMENT === 1) {
    return { data: data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data), width, height }
  }
  const out = new Uint8ClampedArray(pixels * 4)
  if (data instanceof Uint16Array) {
    for (let i = 0; i < out.length; i++) out[i] = Math.round(data[i] * 255 / 65535)
  } else if (data instanceof Float32Array) {
    for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.max(0, Math.min(1, data[i])) * 255)
  } else if (data instanceof Uint32Array) {
    for (let i = 0; i < out.length; i++) out[i] = data[i] >>> 24
  } else {
    fail('PSD_UNSUPPORTED_DEPTH')
  }
  return { data: out, width, height }
}

export function hasTransparency(rgba) {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return true
  }
  return false
}

/** Box-filter downscale; never upscales. Returns the source buffer when sizes match. */
export function resizeRGBA(source, sourceWidth, sourceHeight, width, height) {
  if (width === sourceWidth && height === sourceHeight) return source
  const out = new Uint8ClampedArray(width * height * 4)
  const xRatio = sourceWidth / width, yRatio = sourceHeight / height
  for (let y = 0; y < height; y++) {
    const top = Math.floor(y * yRatio)
    const bottom = Math.min(sourceHeight, Math.max(top + 1, Math.floor((y + 1) * yRatio)))
    for (let x = 0; x < width; x++) {
      const left = Math.floor(x * xRatio)
      const right = Math.min(sourceWidth, Math.max(left + 1, Math.floor((x + 1) * xRatio)))
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let sy = top; sy < bottom; sy++) {
        let at = (sy * sourceWidth + left) * 4
        for (let sx = left; sx < right; sx++, at += 4) {
          r += source[at]; g += source[at + 1]; b += source[at + 2]; a += source[at + 3]; n++
        }
      }
      const index = (y * width + x) * 4
      out[index] = r / n; out[index + 1] = g / n; out[index + 2] = b / n; out[index + 3] = a / n
    }
  }
  return out
}

/**
 * JPEG has no alpha channel, so semi-transparent pixels are composited over a
 * light checkerboard in place. The viewer draws the same pattern behind the
 * image, which keeps "transparent" regions readable instead of turning black.
 */
export function flattenCheckerboard(rgba, width, height, light = 232, dark = 204, cell = 8) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      const alpha = rgba[index + 3]
      if (alpha === 255) continue
      const background = ((((x / cell) | 0) + ((y / cell) | 0)) & 1) === 0 ? light : dark
      rgba[index] = Math.round((rgba[index] * alpha + background * (255 - alpha)) / 255)
      rgba[index + 1] = Math.round((rgba[index + 1] * alpha + background * (255 - alpha)) / 255)
      rgba[index + 2] = Math.round((rgba[index + 2] * alpha + background * (255 - alpha)) / 255)
      rgba[index + 3] = 255
    }
  }
}

export function encodeJPEG(rgba, width, height, quality) {
  const encoded = jpeg.encode({ data: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height }, quality)
  return 'data:image/jpeg;base64,' + Buffer.from(encoded.data).toString('base64')
}

function describeLayer(layer, path, depth, state) {
  state.count++
  const group = Array.isArray(layer.children)
  const left = Number.isFinite(layer.left) ? layer.left : 0
  const top = Number.isFinite(layer.top) ? layer.top : 0
  const right = Number.isFinite(layer.right) ? layer.right : 0
  const bottom = Number.isFinite(layer.bottom) ? layer.bottom : 0
  const node = {
    path,
    name: typeof layer.name === 'string' && layer.name ? layer.name : '未命名图层',
    kind: group ? 'group'
      : layer.text ? 'text'
        : layer.adjustment ? 'adjustment'
          : (layer.placedLayer || layer.linkedFile) ? 'smartObject'
            : (layer.vectorFill || layer.vectorStroke) ? 'shape'
              : 'layer',
    visible: layer.visible !== false,
    opacity: Math.round((Number.isFinite(layer.opacity) ? layer.opacity : 1) * 100),
    blendMode: typeof layer.blendMode === 'string' ? layer.blendMode : 'normal',
    clipping: layer.clipping === true,
    bounds: { left, top, right, bottom },
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  }
  if (group && depth < LIMITS.depth - 1 && state.count < LIMITS.layers) {
    node.children = []
    for (let index = 0; index < layer.children.length; index++) {
      if (state.count >= LIMITS.layers) { state.truncated = true; break }
      node.children.push(describeLayer(layer.children[index], [...path, index], depth + 1, state))
    }
  } else if (group) {
    state.truncated = true
  }
  return node
}

export function describeLayers(children) {
  const state = { count: 0, truncated: false }
  const layers = []
  if (Array.isArray(children)) {
    for (let index = 0; index < children.length; index++) {
      if (state.count >= LIMITS.layers) { state.truncated = true; break }
      layers.push(describeLayer(children[index], [index], 0, state))
    }
  }
  return { layers, layerCount: state.count, truncated: state.truncated }
}

function resolutionOf(psd) {
  const info = psd.imageResources && psd.imageResources.resolutionInfo
  if (!info || !Number.isFinite(info.horizontalResolution) || !Number.isFinite(info.verticalResolution)) return null
  return {
    horizontal: Math.round(info.horizontalResolution * 100) / 100,
    vertical: Math.round(info.verticalResolution * 100) / 100,
    unit: info.horizontalResolutionUnit === 'PPCM' ? 'ppcm' : 'ppi',
  }
}

function renderComposite(psd, maxEdge) {
  const source = toRGBA8(psd.imageData)
  const transparent = hasTransparency(source.data)
  const longest = Math.max(source.width, source.height)
  const attempts = [...new Set([maxEdge, Math.min(maxEdge, 1000), Math.min(maxEdge, 640)])]
  let last
  for (const edge of attempts) {
    const scale = Math.min(1, edge / longest)
    const width = Math.max(1, Math.round(source.width * scale))
    const height = Math.max(1, Math.round(source.height * scale))
    const resized = (width === source.width && height === source.height) ? source.data : resizeRGBA(source.data, source.width, source.height, width, height)
    // Always copy: flattenCheckerboard mutates, and larger attempts must stay reusable.
    const flat = new Uint8ClampedArray(resized)
    if (transparent) flattenCheckerboard(flat, width, height)
    const dataUrl = encodeJPEG(flat, width, height, edge === maxEdge ? 78 : 74)
    last = { dataUrl, width, height }
    if (dataUrl.length <= LIMITS.resultBytes) break
  }
  if (!last || last.dataUrl.length > LIMITS.resultBytes) fail('PSD_RESULT_TOO_LARGE')
  return {
    dataUrl: last.dataUrl,
    width: last.width,
    height: last.height,
    hasAlpha: transparent,
  }
}

export async function documentPreview(request, context) {
  const size = validateRequest(request, LIMITS.maxFileBytes)
  const maxEdge = validateMaxEdge(request.params && request.params.maxEdge)
  const header = await inspectHeader(context, size)
  const fullRead = size <= LIMITS.fullReadBytes
  let buffer
  let compositeOnly = false
  let layerCount = 0
  if (fullRead) {
    buffer = await readSource(context, size)
  } else {
    const rebuilt = await readCompositeSource(context, size, header.version)
    buffer = rebuilt.buffer
    layerCount = rebuilt.layerCount
    compositeOnly = true
  }
  const psd = parse(buffer, { layers: false, composite: true })
  if (!psd.imageData) fail('PSD_NO_COMPOSITE')
  const meta = fullRead ? describeLayers(psd.children) : { layers: [], layerCount, truncated: false }
  return {
    document: {
      width: psd.width,
      height: psd.height,
      channels: psd.channels,
      bitsPerChannel: psd.bitsPerChannel,
      colorMode: COLOR_MODES[psd.colorMode] || String(psd.colorMode),
      resolution: resolutionOf(psd),
      fileSize: size,
      pixels: psd.width * psd.height,
    },
    composite: renderComposite(psd, maxEdge),
    layerCount: meta.layerCount,
    layers: meta.layers,
    truncated: meta.truncated,
    compositeOnly,
  }
}

function findLayer(children, path) {
  let current = { children }
  for (const index of path) {
    if (!current || !Array.isArray(current.children) || index >= current.children.length) fail('PSD_LAYER_NOT_FOUND')
    current = current.children[index]
  }
  return current
}

export async function layerPreview(request, context) {
  const size = validateRequest(request, LIMITS.layerFileBytes)
  const path = validateLayerPath(request.params && request.params.path)
  await inspectHeader(context, size)
  const buffer = await readSource(context, size)
  const psd = parse(buffer, { layers: true, composite: false })
  const layer = findLayer(psd.children, path)
  if (!layer || !layer.imageData) fail('PSD_LAYER_NO_PIXELS')
  const source = toRGBA8(layer.imageData)
  const longest = Math.max(source.width, source.height)
  const scale = Math.min(1, LIMITS.layerEdge / longest)
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  const resized = (width === source.width && height === source.height) ? source.data : resizeRGBA(source.data, source.width, source.height, width, height)
  const flat = new Uint8ClampedArray(resized)
  flattenCheckerboard(flat, width, height, 226, 200, 6)
  return {
    name: typeof layer.name === 'string' ? layer.name : '',
    width,
    height,
    bounds: {
      left: Number.isFinite(layer.left) ? layer.left : 0,
      top: Number.isFinite(layer.top) ? layer.top : 0,
      right: Number.isFinite(layer.right) ? layer.right : 0,
      bottom: Number.isFinite(layer.bottom) ? layer.bottom : 0,
    },
    dataUrl: encodeJPEG(flat, width, height, 76),
  }
}
