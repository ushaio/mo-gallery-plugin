import { serveFilePreviewPlugin } from '@mo-gallery/plugin-sdk'
import manifest from '../manifest.json' with { type: 'json' }
import { formats, preview } from './preview.mjs'

serveFilePreviewPlugin({
  manifest,
  formats: formats.map(({ extensions }) => ({ extensions })),
  invoke(request, context) {
    if (request.method !== 'preview') throw new Error('FILE_PREVIEW_UNKNOWN_METHOD')
    return preview(request, context)
  },
})
