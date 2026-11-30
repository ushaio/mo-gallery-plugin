export const ANIMAL_ENGINE = Object.freeze({ name: 'emulsion-animals', version: '1' })

export const ANIMAL_MODEL_SPECS = Object.freeze({
  detector: Object.freeze({
    id: 'rfdetr-nano',
    kind: 'detector',
    version: '1618db5f22919339f4347d436da8c43afaf91926',
    file: 'animal_detector_rfdetr_nano.onnx',
    sizeBytes: 107835234,
    sha256: '21045851f3906c7d424874363fe933477fda7210bad0d7a69659fb98f8845890',
    license: 'Apache-2.0',
    licenseUrl: 'https://github.com/roboflow/rf-detr/blob/main/LICENSE',
    source: 'https://huggingface.co/open-noodle/rfdetr-nano/resolve/1618db5f22919339f4347d436da8c43afaf91926/detection/model.onnx',
  }),
  recognizer: Object.freeze({
    id: 'pet-recognition-base',
    kind: 'recognizer',
    version: 'fa30eb7785ceb764d5c2840c4585fb89821be385',
    file: 'animal_recognizer_pet_base.onnx',
    sizeBytes: 348108213,
    sha256: '8691f5f6d0cebbd1602d21def63a34f7a58f78e08b3d4914cb81adcc2efd83f8',
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/open-noodle/pet-recognition-base/blob/fa30eb7785ceb764d5c2840c4585fb89821be385/README.md',
    source: 'https://huggingface.co/open-noodle/pet-recognition-base/resolve/fa30eb7785ceb764d5c2840c4585fb89821be385/recognition/model.onnx',
  }),
})
