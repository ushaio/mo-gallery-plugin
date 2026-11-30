import { ensureModels } from './models.mjs'
import { loadOnnxRuntime } from './onnx.mjs'
import { ANIMAL_MODEL_SPECS } from './animal-models.mjs'
import { buildAnimalInput, decodeAnimals, normalizeAnimalEmbedding } from './animals.mjs'

export function createAnimalEngine({ modelsDir, runtime = null, sessionOptions } = {}) {
  let pending = null

  async function open() {
    const models = await ensureModels(modelsDir, ANIMAL_MODEL_SPECS)
    const ort = runtime ?? await loadOnnxRuntime()
    const options = { logSeverityLevel: 3, ...sessionOptions }
    const detector = await ort.InferenceSession.create(models.find((model) => model.kind === 'detector').path, options)
    try {
      const recognizer = await ort.InferenceSession.create(models.find((model) => model.kind === 'recognizer').path, options)
      return { ort, detector, recognizer }
    } catch (error) {
      await detector.release()
      throw error
    }
  }

  async function sessions() {
    if (pending === null) {
      pending = open().catch((error) => { pending = null; throw error })
    }
    return pending
  }

  return {
    async analyze(raster, { scoreThreshold = 0.7 } = {}) {
      const { ort, detector, recognizer } = await sessions()
      const input = new ort.Tensor('float32', buildAnimalInput(raster, 384), [1, 3, 384, 384])
      const outputs = await detector.run({ input })
      const animals = decodeAnimals(outputs, raster.width, raster.height, scoreThreshold)
      for (const animal of animals) {
        const crop = new ort.Tensor('float32', buildAnimalInput(raster, 224, animal), [1, 3, 224, 224])
        const encoded = await recognizer.run({ input: crop })
        animal.embedding = normalizeAnimalEmbedding(encoded.embedding)
      }
      return { width: raster.width, height: raster.height, animals }
    },
    async dispose() {
      const current = pending
      pending = null
      if (current === null) return
      const { detector, recognizer } = await current
      await Promise.all([detector.release(), recognizer.release()])
    },
  }
}
