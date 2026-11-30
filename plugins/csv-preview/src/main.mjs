import { serveFilePreviewPlugin } from '@mo-gallery/plugin-sdk'
import manifest from '../manifest.json' with { type: 'json' }
import { table } from './table.mjs'

serveFilePreviewPlugin({
  manifest,
  formats: [{ extensions: ['.csv', '.tsv'] }],
  invoke(request, context) {
    if (request.method !== 'table') throw new Error('CSV_UNKNOWN_METHOD')
    return table(request, context)
  },
})
