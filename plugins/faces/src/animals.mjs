import { ERROR_CODES, ProtocolError } from './errors.mjs'
import { parseFaceRaster } from './face.mjs'

const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

function invalid(message) {
  return new ProtocolError(ERROR_CODES.INFER_FAILED, message)
}

export function buildAnimalInput(raster, size, crop = { x: 0, y: 0, width: raster.width, height: raster.height }) {
  const { width, height, data } = parseFaceRaster(raster)
  if (!Number.isInteger(size) || size < 1 || size > 1024) throw invalid('invalid animal input size')
  if (![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) || crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0 || crop.x + crop.width > width || crop.y + crop.height > height) {
    throw invalid('invalid animal crop')
  }
  const left = Math.floor(crop.x)
  const top = Math.floor(crop.y)
  const right = Math.ceil(crop.x + crop.width) - 1
  const bottom = Math.ceil(crop.y + crop.height) - 1
  const output = new Float32Array(3 * size * size)
  for (let y = 0; y < size; y++) {
    const sy = Math.max(top, Math.min(bottom, crop.y + (y + 0.5) * crop.height / size - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(bottom, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < size; x++) {
      const sx = Math.max(left, Math.min(right, crop.x + (x + 0.5) * crop.width / size - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(right, x0 + 1)
      const fx = sx - x0
      for (let c = 0; c < 3; c++) {
        const a = data[(y0 * width + x0) * 3 + c] * (1 - fx) + data[(y0 * width + x1) * 3 + c] * fx
        const b = data[(y1 * width + x0) * 3 + c] * (1 - fx) + data[(y1 * width + x1) * 3 + c] * fx
        output[c * size * size + y * size + x] = ((a * (1 - fy) + b * fy) / 255 - MEAN[c]) / STD[c]
      }
    }
  }
  return output
}

function tensorShape(tensor, expected) {
  return tensor && Array.isArray(tensor.dims) && tensor.dims.length === expected.length && expected.every((size, i) => tensor.dims[i] === size) && tensor.data?.length === expected.reduce((a, b) => a * b, 1)
}

export function decodeAnimals({ dets, labels }, width, height, threshold = 0.7) {
  if (!tensorShape(dets, [1, 300, 4]) || !tensorShape(labels, [1, 300, 91])) throw invalid('invalid animal detector tensor shape')
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw invalid('invalid scoreThreshold')
  const animals = []
  for (let i = 0; i < 300; i++) {
    let bestClass = 0
    let logit = -Infinity
    for (let c = 0; c < 91; c++) {
      const value = labels.data[i * 91 + c]
      if (!Number.isFinite(value)) throw invalid('animal detector logits must be finite')
      if (value > logit) { logit = value; bestClass = c }
    }
    const box = Array.from(dets.data.slice(i * 4, i * 4 + 4))
    if (!box.every(Number.isFinite)) throw invalid('animal detector boxes must be finite')
    const score = 1 / (1 + Math.exp(-logit))
    if (score < threshold || (bestClass !== 17 && bestClass !== 18)) continue
    const [cx, cy, w, h] = box
    if (w <= 0 || h <= 0) throw invalid('animal detector returned an empty box')
    const x = Math.max(0, Math.min(width, (cx - w / 2) * width))
    const y = Math.max(0, Math.min(height, (cy - h / 2) * height))
    const right = Math.max(0, Math.min(width, (cx + w / 2) * width))
    const bottom = Math.max(0, Math.min(height, (cy + h / 2) * height))
    if (right <= x || bottom <= y) throw invalid('animal detector returned an out-of-frame box')
    animals.push({ species: bestClass === 17 ? 'cat' : 'dog', score, x, y, width: right - x, height: bottom - y })
  }
  return animals.sort((a, b) => b.score - a.score)
}

export function normalizeAnimalEmbedding(tensor) {
  if (!tensorShape(tensor, [1, 512])) throw invalid('animal recognizer must return 512 dimensions')
  let sum = 0
  for (const value of tensor.data) {
    if (!Number.isFinite(value)) throw invalid('animal embedding must be finite')
    sum += value * value
  }
  if (sum <= 0 || !Number.isFinite(sum)) throw invalid('animal embedding must be nonzero and finite')
  const norm = Math.sqrt(sum)
  return Array.from(tensor.data, (value) => value / norm)
}
