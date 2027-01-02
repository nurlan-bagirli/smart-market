/** Same-origin OCR assets avoid a third-party CDN dependency at the store. */
export async function createLocalOcrWorker(languages:string){
  const {createWorker}=await import("tesseract.js");
  const root=window.location.origin+(process.env.NEXT_PUBLIC_BASE_PATH||"")+"/ocr";
  const loading=createWorker(languages,1,{workerPath:root+"/worker.min.js",corePath:root+"/core",langPath:root+"/lang",workerBlobURL:false});
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    return await Promise.race([loading,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("OCR başlatmaq uzun çəkdi. Yenidən cəhd et və ya qiyməti əl ilə yaz.")),45000);})]);
  }catch(error){
    void loading.then(worker=>worker.terminate()).catch(()=>{});
    throw error;
  }finally{if(timer)clearTimeout(timer);}
}
