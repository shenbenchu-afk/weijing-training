import {extname} from 'node:path'
const types={
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp',
  '.png':'image/png','.avif':'image/avif','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg',
  '.webmanifest':'application/manifest+json'
}
export const contentType=file=>types[extname(file)]
