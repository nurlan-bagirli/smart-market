import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findPriceRegions,readVisualPrices,preferredVisualPrice,cropPriceRaster} from '../src/lib/shelf-vision.ts';
const scene=(w=200,h=180)=>{
 const pixels=new Uint8Array(w*h).fill(235);
 const rect=(x,y,width,height)=>{for(let iy=y;iy<y+height;iy++)for(let ix=x;ix<x+width;ix++)pixels[iy*w+ix]=25;};
 return {pixels,w,h,rect};
};
test('spatial grouping combines large manat and raised cents regardless of position',async()=>{
 for(const [x,y] of [[12,65],[78,20]]){
  const {pixels,w,h,rect}=scene();
  rect(x,y,15,48);rect(x+19,y,23,48);
  rect(x+49,y-9,12,22);rect(x+63,y-9,12,22);
  const regions=findPriceRegions(pixels,w,h);
  assert.ok(regions.some(r=>r.cents&&r.main.w>=40&&r.cents.w>=24));
  const result=await readVisualPrices(regions,async b=>({text:b.h>=45?'18':b.h>=20&&b.w>=24?'99':'',confidence:95}));
  assert.equal(preferredVisualPrice(result),18.99);
 }
});
test('plain decimal groups are accepted, tiny numbers do not outrank the price',async()=>{
 const {pixels,w,h,rect}=scene();
 for(const x of [30,51,77,98])rect(x,76,16,49);
 rect(70,114,4,4);rect(12,137,8,15);rect(22,137,8,15);
 const r=findPriceRegions(pixels,w,h);
 const result=await readVisualPrices(r,async b=>({text:b.w>75&&b.h>40?'14.99':'',confidence:94}));
 assert.equal(preferredVisualPrice(result),14.99);
});
test('does not auto-select competing similarly sized OCR results',()=>{
 assert.equal(preferredVisualPrice([{value:12.49,size:50,confidence:94,split:false},{value:13.49,size:48,confidence:94,split:false}]),null);
 assert.equal(preferredVisualPrice([{value:12.49,size:50,confidence:45,split:false}]),null);
});
test('rejects incomplete cents, plain integers and unintended percentages',async()=>{
 const r=[{main:{x:1,y:1,w:20,h:30},cents:{x:23,y:1,w:10,h:12},polarity:1,size:30}];
 for(const fragment of ['9','99%','999','']){
  const result=await readVisualPrices(r,async b=>({text:b.h===30?'18':fragment,confidence:95}));
  assert.equal(result.length,0);
 }
});
test('blank image and invalid raster contain no detected price',()=>{
 assert.deepEqual(findPriceRegions(new Uint8Array(400).fill(255),20,20),[]);
 assert.deepEqual(findPriceRegions(new Uint8Array(4),20,20),[]);
});
test('numeric crop puts white border around the normalized glyphs',()=>{
 const {pixels,w,h,rect}=scene();
 rect(11,13,12,20);
 const p=cropPriceRaster(pixels,w,h,{x:10,y:12,w:14,h:22},1);
 assert.equal(p.data[0],255);
 assert.ok(p.data.includes(0));
 assert.equal(p.data.length,p.width*p.height);
});
