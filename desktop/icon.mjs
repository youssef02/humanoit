import {crc32,deflateSync} from 'node:zlib'

// A separate mark for the desktop fork. Draw the joints in a 64-unit grid.
function pixel(x,y){
  const dx=Math.max(0,Math.abs(x-32)-18),dy=Math.max(0,Math.abs(y-32)-18)
  if(dx*dx+dy*dy>13**2)return [0,0,0,0]
  const joint=(a,b,r)=>(x-a)**2+(y-b)**2<=r*r
  const limb=(a,b,c,d,r)=>{
    const u=c-a,v=d-b
    const t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v)))
    return joint(a+t*u,b+t*v,r)
  }
  if(joint(32,15,5.4))return [255,222,174,255]
  if(limb(15,22,32,29,3.1)||limb(32,29,49,22,3.1)||limb(32,28,32,36,3.6)||
     limb(32,36,21,50,3.2)||limb(32,36,43,50,3.2))return [255,174-y,100-y/2,255]
  if(joint(15,22,5.7)||joint(49,22,5.7)||joint(21,50,5.7)||joint(43,50,5.7))
    return [243,177,118,255]
  return [55-y*.48,48-y*.38,53-y*.35,255]
}
function word(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(type,data){
  const payload=Buffer.concat([Buffer.from(type),data])
  return Buffer.concat([word(data.length),payload,word(crc32(payload))])
}
export function png(size){
  const scan=Buffer.alloc(size*(size*4+1))
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const offset=y*(size*4+1)+1+x*4
    scan.set(pixel((x+.5)*64/size,(y+.5)*64/size),offset)
  }
  const ihdr=Buffer.concat([word(size),word(size),Buffer.from([8,6,0,0,0])])
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
}
export function ico(){
  const data=png(256),header=Buffer.alloc(22)
  header.writeUInt16LE(1,2)
  header.writeUInt16LE(1,4)
  header.writeUInt16LE(1,10)
  header.writeUInt16LE(32,12)
  header.writeUInt32LE(data.length,14)
  header.writeUInt32LE(header.length,18)
  return Buffer.concat([header,data])
}
