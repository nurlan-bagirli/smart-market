import {mkdirSync,copyFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
const require=createRequire(import.meta.url);
const root=join(process.cwd(),'public','ocr');
const workerDir=dirname(require.resolve('tesseract.js/package.json'));
const coreDir=dirname(require.resolve('tesseract.js-core/package.json'));
mkdirSync(join(root,'core'),{recursive:true});
mkdirSync(join(root,'lang'),{recursive:true});
copyFileSync(join(workerDir,'dist','worker.min.js'),join(root,'worker.min.js'));
copyFileSync(join(workerDir,'dist','worker.min.js.LICENSE.txt'),join(root,'worker.min.js.LICENSE.txt'));
copyFileSync(join(coreDir,'LICENSE'),join(root,'core','LICENSE'));
for(const file of ['tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm','tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm']){
 copyFileSync(join(coreDir,file),join(root,'core',file));
}
for(const lang of ['aze','aze_cyrl','eng','rus']){
 const dir=dirname(require.resolve('@tesseract.js-data/'+lang+'/package.json'));
 copyFileSync(join(dir,'4.0.0_best_int',lang+'.traineddata.gz'),join(root,'lang',lang+'.traineddata.gz'));
}
console.log('Prepared same-origin OCR worker, WASM and four language models.');
