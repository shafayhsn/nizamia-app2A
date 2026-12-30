'use strict'
const assert=require('node:assert/strict')
const {checkForDesktopRelease,isNewer,trustedAsset,downloadVerifiedInstaller}=require('./desktopUpdates.cjs')
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');const {Readable}=require('node:stream')
;(async()=>{
 assert.equal(isNewer('0.2.0','0.1.0'),true)
 assert.equal(isNewer('0.1.0','0.1.0'),false)
 assert.equal(isNewer('0.0.9','0.1.0'),false)
 const result=await checkForDesktopRelease({platform:'darwin',currentVersion:'0.1.0',fetchRelease:async()=>({tag_name:'v0.2.0',html_url:'https://github.com/shafayhsn/nizamia-app2A/releases/tag/v0.2.0'})})
 assert.equal(result.status,'newer')
 const releases=[{tag_name:'v0.1.1',html_url:'https://github.com/shafayhsn/nizamia-app2A/releases/tag/v0.1.1',prerelease:true},{tag_name:'v0.1.3',html_url:'https://github.com/shafayhsn/nizamia-app2A/releases/tag/v0.1.3',prerelease:true},{tag_name:'v0.1.2',html_url:'https://github.com/shafayhsn/nizamia-app2A/releases/tag/v0.1.2'}]
 const newest=await checkForDesktopRelease({platform:'darwin',currentVersion:'0.1.1',fetchRelease:async()=>releases})
 assert.equal(newest.version,'0.1.3')
 assert.equal(newest.status,'newer')
 assert.equal((await checkForDesktopRelease({platform:'darwin',currentVersion:'0.1.3',fetchRelease:async()=>releases})).status,'current')
 assert.equal((await checkForDesktopRelease({platform:'darwin',currentVersion:'0.1.1',fetchRelease:async()=>[{tag_name:'v0.1.4',draft:true,html_url:'https://github.com/shafayhsn/nizamia-app2A/releases/tag/v0.1.4'}]})).status,'unpublished')
 assert.equal((await checkForDesktopRelease({platform:'darwin',currentVersion:'0.1.0',fetchRelease:async()=>null})).status,'unpublished')
 const payload=Buffer.alloc(1024*1024+2,65)
 const digest=crypto.createHash('sha256').update(payload).digest('hex')
 const asset=trustedAsset({assets:[{name:'Nizamia-App-2A-0.2.0.dmg',digest:'sha256:'+digest,size:payload.length,browser_download_url:'https://github.com/shafayhsn/nizamia-app2A/releases/download/v0.2.0/Nizamia-App-2A-0.2.0.dmg'}]},'darwin')
 assert.ok(asset)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'app2a-updater-'))
 const dest=path.join(dir,'update.dmg')
 const updates=[]
 const chunk=256*1024
 async function* chunks(){
  yield payload.subarray(0,chunk)
  await new Promise(resolve=>setTimeout(resolve,1100))
  yield payload.subarray(chunk,2*chunk)
  yield payload.subarray(2*chunk)
 }
 await downloadVerifiedInstaller({platform:'darwin',asset,destination:dest,
  requestStream:async()=>Readable.from(chunks()),
  onProgress:progress=>updates.push(progress)})
 assert.deepEqual(updates[0],{stage:'downloading',bytes:chunk,total:payload.length,secondsRemaining:null})
 assert.ok(updates.some(event=>event.bytes===2*chunk&&event.secondsRemaining>0))
 assert.deepEqual(updates.at(-1),{stage:'verifying',bytes:payload.length,total:payload.length,secondsRemaining:0})
 assert.equal(fs.readFileSync(dest).length,payload.length)
 await assert.rejects(downloadVerifiedInstaller({platform:'darwin',asset,destination:dest,requestStream:async()=>Readable.from([payload])}),/EEXIST/)
 assert.equal(fs.readFileSync(dest).length,payload.length)
 await assert.rejects(downloadVerifiedInstaller({platform:'darwin',asset:{...asset,digest:'0'.repeat(64)},destination:path.join(dir,'bad.dmg'),requestStream:async()=>Readable.from([payload])}),/SHA-256/)
 assert.equal(fs.existsSync(path.join(dir,'bad.dmg')),false)
 fs.rmSync(dir,{recursive:true,force:true})
 console.log('Desktop update checker and verified installer tests passed')
})().catch(e=>{console.error(e);process.exitCode=1})
