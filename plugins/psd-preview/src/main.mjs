import { serveFilePreviewPlugin } from '@mo-gallery/plugin-sdk'
import manifest from '../manifest.json' with { type: 'json' }
import { documentPreview, layerPreview } from './psd.mjs'

serveFilePreviewPlugin({
  manifest,
  formats: [{ extensions: ['.psd', '.psb'] }],
  invoke(request, context) {
    if (request.method === 'document') return documentPreview(request, context)
    if (request.method === 'layer') return layerPreview(request, context)
    throw new Error('PSD_UNKNOWN_METHOD')
  },
})
