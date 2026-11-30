export type LayerKind = 'group' | 'text' | 'adjustment' | 'smartObject' | 'shape' | 'layer'

export interface LayerBounds {
  left: number
  top: number
  right: number
  bottom: number
}

export interface PsdLayer {
  path: number[]
  name: string
  kind: LayerKind
  visible: boolean
  opacity: number
  blendMode: string
  clipping: boolean
  bounds: LayerBounds
  width: number
  height: number
  children?: PsdLayer[]
}

export interface PsdDocumentResult {
  document: {
    width: number
    height: number
    channels: number
    bitsPerChannel: number
    colorMode: string
    resolution: { horizontal: number; vertical: number; unit: 'ppi' | 'ppcm' } | null
    fileSize: number
    pixels: number
  }
  composite: {
    dataUrl: string
    width: number
    height: number
    hasAlpha: boolean
  }
  layerCount: number
  layers: PsdLayer[]
  truncated: boolean
  compositeOnly: boolean
}

export interface PsdLayerPreview {
  name: string
  width: number
  height: number
  bounds: LayerBounds
  dataUrl: string
}
