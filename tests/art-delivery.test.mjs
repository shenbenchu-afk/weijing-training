import test from 'node:test'
import assert from 'node:assert/strict'
import {access,readFile,readdir} from 'node:fs/promises'
import {artwork} from '../src/art/asset-map.js'
import {backgroundURL,candidates,limitedConnection,srcSet} from '../src/art/delivery.js'
import {figureAssignments} from '../src/art/figure-assignments.js'
import {contentType} from '../scripts/content-types.mjs'

const root=new URL('../',import.meta.url)
const keyPhoto=artwork['env-arena-stage-finals']

// Check the raster headers without adding a native codec to the build or CI.
function dimensions(b,type){
  if(type==='avif'){
    assert.equal(b.toString('ascii',4,12),'ftypavif')
    const box=b.indexOf('ispe')
    assert.ok(box>0 && b.indexOf('mdat')>box)
    return [b.readUInt32BE(box+8),b.readUInt32BE(box+12)]
  }
  assert.equal(b.toString('ascii',0,4),'RIFF')
  assert.equal(b.readUInt32LE(4)+8,b.length)
  assert.equal(b.toString('ascii',8,12),'WEBP')
  const kind=b.toString('ascii',12,16)
  if(kind==='VP8X')return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)]
  if(kind==='VP8L'){
    const bits=b.readUInt32LE(21)
    return [1+(bits&16383),1+((bits>>>14)&16383)]
  }
  assert.equal(kind,'VP8 ')
  return [b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383]
}

test('every artwork candidate has its declared format, width and source framing',async()=>{
  const urls=new Set()
  for(const [key,pack] of Object.entries(artwork)){
    assert.ok(pack.webp.length,key+' needs a WebP fallback')
    for(const format of ['avif','webp']){
      if(!pack[format].length)continue
      const rows=candidates(pack,{avif:format==='avif'})
      assert.equal(rows.length,pack[format].length)
      assert.equal(srcSet(rows).split(', ').length,rows.length)
      for(const [index,{url,w,h}] of rows.entries()){
        assert.ok(w>(rows[index-1]?.w||0),key)
        assert.equal(contentType(url),'image/'+format)
        assert.ok(!urls.has(url),url)
        urls.add(url)
        const file=await readFile(new URL(url.slice(1),root))
        assert.deepEqual(dimensions(file,format),[w,h],url)
        assert.ok(Math.abs(h-w*pack.h/pack.w)<=0.5,url)
      }
    }
  }
  for(const folder of ['arena','dream','dream-art','minimal','mobile','openings','scenery','star']){
    const prefix='public/assets/'+folder+'/'
    for(const file of await readdir(new URL(prefix,root))){
      if(/-\d+\.(avif|webp)$/.test(file))assert.ok(urls.has('/'+prefix+file),'unmapped '+file)
    }
  }
})

test('all figure assignments and the dedicated phone wallpapers resolve',()=>{
  for(const row of figureAssignments)assert.ok(artwork[row.key],row.key)
  for(const section of ['home','training','matches','heroes','reviews']){
    const phone=artwork['phone-'+section]
    assert.ok(phone.h>phone.w && phone.stem==='mobile/star-'+section)
    assert.ok(artwork['star-'+section].avif.at(-1)>=3000)
    if(section!=='home'){
      assert.ok(artwork['portrait-hall-'+section].w<artwork['portrait-hall-'+section].h)
      assert.ok(artwork['hall-'+section].avif.at(-1)>=2400)
    }
  }
})

test('all stylesheet asset URLs resolve, including mobile theme overrides',async()=>{
  const dir=new URL('src/',root)
  for(const file of await readdir(dir,{recursive:true})){
    if(!file.endsWith('.css'))continue
    const css=await readFile(new URL(file.replaceAll('\\','/'),dir),'utf8')
    for(const [,path] of css.matchAll(/url\(['"]?\/(public\/assets\/[^"'?)\s]+)/g)){
      await access(new URL(path,root))
    }
  }
})

test('save-data, slow connections and browsers without AVIF select one usable format',()=>{
  assert.ok(limitedConnection({saveData:true}))
  assert.ok(limitedConnection({effectiveType:'slow-2g'}))
  assert.ok(limitedConnection({effectiveType:'2g'}))
  assert.equal(limitedConnection({effectiveType:'4g'}),false)
  assert.equal(limitedConnection(),false)
  for(const pack of Object.values(artwork)){
    for(const avif of [true,false]){
      const all=candidates(pack,{avif})
      const limited=candidates(pack,{avif,limited:true})
      assert.ok(limited.length>0 && limited.length<=all.length)
      assert.deepEqual(limited,all.slice(0,limited.length))
      const ext=avif && pack.avif.length ? '.avif' : '.webp'
      assert.ok(all.every(row=>row.url.endsWith(ext)))
    }
  }
  assert.match(backgroundURL(keyPhoto,{avif:true},1920,1080,1),/-2048\.avif$/)
  assert.match(backgroundURL(keyPhoto,{avif:true},1920,1080,2),/-3344\.avif$/)
  assert.match(backgroundURL(keyPhoto,{avif:false},1920,1080,2),/-2048\.webp$/)
  assert.match(backgroundURL(keyPhoto,{avif:true,limited:true},1920,1080,2),/-960\.avif$/)
})
