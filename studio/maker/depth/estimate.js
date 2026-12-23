// One short-lived worker per picture. Only the depth grid leaves the worker.
import * as ort from './ort.wasm.min.mjs';

ort.env.wasm.numThreads=1;
ort.env.wasm.wasmPaths=new URL('./',import.meta.url).href;
ort.env.wasm.proxy=false;

self.onmessage=async ({data:{width,height,pixels}})=>{
    try {
        const response=await fetch(new URL('depth-small.onnx',import.meta.url));
        if(!response.ok)throw Error('Missing offline depth model');
        const session=await ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()),{
            executionProviders:['wasm'],graphOptimizationLevel:'all'
        });
        const size=width*height, input=new Float32Array(size*3);
        for(let i=0;i<size;i++){
            input[i]=(pixels[i*4]/255-.485)/.229;
            input[i+size]=(pixels[i*4+1]/255-.456)/.224;
            input[i+2*size]=(pixels[i*4+2]/255-.406)/.225;
        }
        const tensor=new ort.Tensor('float32',input,[1,3,height,width]);
        const output=await session.run({[session.inputNames[0]]:tensor});
        const depth=output[session.outputNames[0]];
        // Reject extreme outliers and normalize relative inverse depth, near = 1.
        const sorted=depth.data.slice().sort();
        const low=sorted[Math.floor(size*.01)], high=sorted[Math.floor(size*.99)];
        if(!(high>low)||sorted.length!==size)throw Error('No depth contrast');
        const values=Uint8ClampedArray.from(depth.data,n=>255*(n-low)/(high-low));
        self.postMessage({values},[values.buffer]);
    }catch(error){self.postMessage({error:String(error.message)});}
};
