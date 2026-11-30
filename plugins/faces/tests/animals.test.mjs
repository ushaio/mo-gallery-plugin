import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAnimalInput, decodeAnimals, normalizeAnimalEmbedding } from '../src/animals.mjs'

function output() {
  return {
    dets: { dims: [1, 300, 4], data: new Float32Array(1200) },
    labels: { dims: [1, 300, 91], data: new Float32Array(27300).fill(-20) },
  }
}

test('RGB preprocessing uses channel-wise ImageNet normalization and square resize', () => {
  const tensor = buildAnimalInput({ width: 1, height: 1, data: Uint8Array.from([255, 128, 0]) }, 2)
  assert.equal(tensor.length, 12)
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(tensor[i] - 2.2489083) < 1e-6)
    assert.ok(Math.abs(tensor[4 + i] - 0.20518207) < 1e-6)
    assert.ok(Math.abs(tensor[8 + i] + 1.8044444) < 1e-6)
  }
})

test('recognition input samples only the chosen animal crop', () => {
  const tensor = buildAnimalInput({ width: 2, height: 1, data: Uint8Array.from([255, 0, 0, 0, 0, 255]) }, 1, { x: 1, y: 0, width: 1, height: 1 })
  assert.ok(Math.abs(tensor[0] + 2.1179039) < 1e-6)
  assert.ok(Math.abs(tensor[2] - 2.64) < 1e-6)
})

test('COCO 91-class IDs map cats/dogs and exclude people and low-confidence queries', () => {
  const tensors = output()
  for (let i = 0; i < 4; i++) tensors.dets.data.set([0.5, 0.5, 0.4, 0.6], i * 4)
  tensors.labels.data[17] = 5
  tensors.labels.data[91 + 18] = 4
  tensors.labels.data[182 + 1] = 8
  tensors.labels.data[273 + 17] = 0
  const animals = decodeAnimals(tensors, 200, 100, 0.7)
  assert.deepEqual(animals.map((animal) => animal.species), ['cat', 'dog'])
  assert.ok(Math.abs(animals[0].x - 60) < 1e-5)
  assert.ok(Math.abs(animals[0].y - 20) < 1e-5)
  assert.ok(Math.abs(animals[0].width - 80) < 1e-5)
  assert.ok(animals[0].score > 0.99)
})

test('out-of-frame detections are clipped before cropping', () => {
  const tensors = output()
  tensors.dets.data.set([0, 0, 0.4, 0.6])
  tensors.labels.data[18] = 8
  const [animal] = decodeAnimals(tensors, 200, 100, 0.7)
  assert.equal(animal.x, 0)
  assert.equal(animal.y, 0)
  assert.ok(Math.abs(animal.width - 40) < 1e-5)
  assert.ok(Math.abs(animal.height - 30) < 1e-5)
})

test('malformed tensors, nonfinite scores and invalid crops are rejected', () => {
  assert.throws(() => decodeAnimals({ dets: { dims: [1, 10, 4], data: [] } }, 10, 10, 0.7), /tensor/)
  const tensors = output()
  tensors.labels.data[17] = NaN
  assert.throws(() => decodeAnimals(tensors, 10, 10, 0.7), /finite/)
  assert.throws(() => buildAnimalInput({ width: 1, height: 1, data: Uint8Array.of(1, 2, 3) }, 1, { x: 2, y: 0, width: 1, height: 1 }), /crop/)
})

test('embeddings must be finite, nonzero and exactly 512-dimensional', () => {
  const embedding = normalizeAnimalEmbedding({ dims: [1, 512], data: Float32Array.from([3, 4, ...Array(510).fill(0)]) })
  assert.equal(embedding.length, 512)
  assert.equal(embedding[0], 0.6)
  assert.equal(embedding[1], 0.8)
  assert.throws(() => normalizeAnimalEmbedding({ dims: [1, 128], data: new Float32Array(128) }), /512/)
  assert.throws(() => normalizeAnimalEmbedding({ dims: [1, 512], data: new Float32Array(512) }), /zero/)
  const broken = new Float32Array(512).fill(1)
  broken[511] = Infinity
  assert.throws(() => normalizeAnimalEmbedding({ dims: [1, 512], data: broken }), /finite/)
})
