import assert from 'node:assert/strict'
import test from 'node:test'
import { createFacesPlugin } from '../src/index.mjs'
import { FrameDecoder, encodeControlFrame, encodeDataFrame } from '../src/frames.mjs'

function connection(animalEngine) {
  const responses = []
  const decoder = new FrameDecoder()
  const plugin = createFacesPlugin({
    modelsDirectory: new URL('../../../.tmp/missing-animal-models', import.meta.url).pathname,
    animalEngine,
    write(frame) {
      for (const item of new FrameDecoder().push(frame)) responses.push(JSON.parse(item.payload.toString('utf8')))
    },
  })
  return {
    plugin,
    feed(bytes) {
      for (const frame of decoder.push(bytes)) plugin.acceptFrame(frame.type, frame.payload)
    },
    async call(method, params, bytes) {
      this.feed(encodeControlFrame({ jsonrpc: '2.0', id: responses.length + 1, method, params }))
      if (bytes) this.feed(encodeDataFrame('image', 0, bytes))
      await plugin.drain()
      return responses.at(-1)
    },
  }
}

test('animal declaration exposes independently downloadable detector and recognizer', async () => {
  const link = connection()
  const reply = await link.call('animals.getModelSpecs')
  assert.equal(reply.error, undefined)
  assert.equal(reply.result.protocol, 1)
  assert.deepEqual(reply.result.models.map(({ kind }) => kind).sort(), ['detector', 'recognizer'])
  assert.ok(reply.result.models.every((model) => model.license === 'Apache-2.0' && /^[a-f0-9]{64}$/.test(model.sha256)))
})

test('animal analysis preserves binary pixels and species through the transport', async () => {
  const link = connection({
    async analyze(raster, { scoreThreshold }) {
      assert.deepEqual([...raster.data], [1, 2, 3, 4, 5, 6])
      assert.equal(scoreThreshold, 0.7)
      return { width: 2, height: 1, animals: [{ species: 'cat', score: 0.9, x: 0, y: 0, width: 1, height: 1, embedding: [1, ...Array(511).fill(0)] }] }
    },
    async dispose() {},
  })
  const reply = await link.call('animals.analyze', { image: { width: 2, height: 1, blob: { id: 'image', length: 6 } }, scoreThreshold: 0.7 }, Buffer.from([1, 2, 3, 4, 5, 6]))
  assert.equal(reply.error, undefined)
  assert.equal(reply.result.animals[0].species, 'cat')
  assert.equal(reply.result.animals[0].embedding.length, 512)
  await link.plugin.dispose()
})

test('invalid animal threshold is rejected before inference', async () => {
  const link = connection({ async analyze() { assert.fail('must reject before inference') }, async dispose() {} })
  const reply = await link.call('animals.analyze', { image: { width: 1, height: 1, blob: { id: 'image', length: 3 } }, scoreThreshold: 2 }, Buffer.alloc(3))
  assert.ok(reply.error)
  assert.match(reply.error.message, /scoreThreshold/)
})
