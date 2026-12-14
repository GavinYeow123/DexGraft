// Standalone, offline asset build. Each frame is rendered at its target size.
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {crc32,deflateSync} from 'node:zlib';

const windows=[16,20,24,32,40,48,64,128,256];
// PNG representations for standard and Retina sizes. A slot describes a
// point size and scale, so ic11 (16@2x) and icp5 (32@1x) share pixel data.
const apple={icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,
  ic11:32,ic12:64,ic13:256,ic14:512,ic10:1024};
const sizes=[...new Set([...windows,...Object.values(apple)])];
const master=new URL('../docs/brand/app-icon.svg',import.meta.url);

// This is deliberately specific to the two straight-line paths and rounded
// tile in app-icon.svg. Fail on a changed master instead of drawing stale art.
const fingerprint='2758cae61d51ad58f20ae700529fd334d4e095161517bc305e90a51b9a7b1029';
const path=[[18,12],[50,12],[64,26],[64,44],[50,44],[50,32],[44,26],[24,26],
  [18,32],[18,64],[24,70],[26,70],[26,84],[18,84],[4,70],[4,26]];

// Compute the x crossings of a horizontal scanline in the SVG's 256-unit
// viewBox. The second half rotates 180 degrees about the tile center.
function crossings(y,rotate) {
  const row=((rotate?256-y:y)-50)/1.625;
  const xs=[];
  let [x0,y0]=path.at(-1);
  for(const [x1,y1] of path){
    if((y0>row)!==(y1>row)){
      const x=50+1.625*(x0+(x1-x0)*(row-y0)/(y1-y0));
      xs.push(rotate?256-x:x);
    }
    x0=x1;y0=y1;
  }
  return xs.sort((a,b)=>a-b);
}

function rasterize(n) {
  const stride=1+4*n;
  const pixels=Buffer.alloc(n*stride); // Each scanline starts with PNG filter 0.
  const scale=256/n,samples=n<=128?16:8;
  for(let j=0;j<n;j++){
    const row=new Float64Array(4*n);
    for(let k=0;k<samples;k++){
      const y=(j+(k+0.5)/samples)*scale;
      // Centerline radius 58 and stroke width 2. Integrate coverage along x
      // exactly, supersampling vertically to smooth small taskbar frames.
      const dy=Math.max(0,Math.abs(y-128)-65);
      if(dy>=59)continue;
      const outer=63-Math.sqrt(59*59-dy*dy);
      const inner=dy>=57?128:63-Math.sqrt(57*57-dy*dy);
      const purple=crossings(y,false),light=crossings(y,true);
      for(let i=0;i<n;i++){
        const left=i*scale,right=(i+1)*scale;
        const overlap=(a,b)=>Math.max(0,Math.min(b,right)-Math.max(a,left));
        const alpha=overlap(outer,256-outer);
        if(!alpha)continue;
        let a=0,b=0;
        for(let p=0;p<purple.length;p+=2)a+=overlap(purple[p],purple[p+1]);
        for(let p=0;p<light.length;p+=2)b+=overlap(light[p],light[p+1]);
        const tile=overlap(inner,256-inner),stroke=alpha-tile,bg=tile-a-b;
        // Diagonal gradient #20263A to #0B0D12 across (5,5)..(251,251).
        // The stroke is #353A55, and the two fills are #9B8CFF and #C7D2FE.
        const t=((left+right)/2+y-10)/492;
        row[4*i]+=(32-21*t)*bg+53*stroke+155*a+199*b;
        row[4*i+1]+=(38-25*t)*bg+58*stroke+140*a+210*b;
        row[4*i+2]+=(58-40*t)*bg+85*stroke+255*a+254*b;
        row[4*i+3]+=alpha;
      }
    }
    for(let i=0;i<4*n;i+=4){
      const pos=j*stride+1+i,alpha=row[i+3];
      if(!alpha)continue;
      for(let c=0;c<3;c++)pixels[pos+c]=Math.round(row[i+c]/alpha);
      pixels[pos+3]=Math.round(255*alpha/(samples*scale));
    }
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(n);header.writeUInt32BE(n,4);
  header[8]=8;header[9]=6; // 8-bit RGBA
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),pngChunk('IHDR',header),
    pngChunk('IDAT',deflateSync(pixels,{level:9})),pngChunk('IEND',Buffer.alloc(0))]);
}

function pngChunk(type,data) {
  const chunk=Buffer.alloc(12+data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write(type,4,4,'ascii');
  data.copy(chunk,8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),8+data.length);
  return chunk;
}

function ico(frames) {
  const directory=Buffer.alloc(6+16*windows.length);
  directory.writeUInt16LE(1,2);
  directory.writeUInt16LE(windows.length,4);
  let offset=directory.length;
  const images=windows.map((n,index)=>{
    const row=6+16*index, png=frames.get(n);
    directory[row]=directory[row+1]=n===256?0:n;
    directory.writeUInt16LE(1,row+4);
    directory.writeUInt16LE(32,row+6);
    directory.writeUInt32LE(png.length,row+8);
    directory.writeUInt32LE(offset,row+12);
    offset+=png.length;
    return png;
  });
  return Buffer.concat([directory,...images]);
}

function chunk(id,data) {
  const header=Buffer.alloc(8);
  header.write(id,0,4,'ascii');
  header.writeUInt32BE(data.length+8,4);
  return Buffer.concat([header,data]);
}

if (process.argv.length!==3) throw Error('Usage: node scripts/build-icons.mjs <new-directory>');
const out=resolve(process.argv[2]);
if (existsSync(out)) throw Error('Choose a new output directory.');
if(createHash('sha256').update(await readFile(master)).digest('hex')!==fingerprint)
  throw Error('Icon master changed. Update the renderer and verify all sizes.');
const frames=new Map(sizes.map(n=>[n,rasterize(n)]));
const icns=chunk('icns',Buffer.concat(Object.entries(apple).map(([id,n])=>chunk(id,frames.get(n)))));
await mkdir(out);
await writeFile(join(out,'DexGraft.ico'),ico(frames),{flag:'wx'});
await writeFile(join(out,'DexGraft.icns'),icns,{flag:'wx'});
console.log('DexGraft icons built from app-icon.svg. ICO '+windows.length+' entries, ICNS '+Object.keys(apple).length+' entries.');
