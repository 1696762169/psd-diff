"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {parseHighlight,parseWarm}=require("../src/backend");
const os=require("node:os");
const repo=path.resolve(__dirname,"..");
const python=path.join(repo,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python");
test("原始像素方向性、透明度与外发光",()=>{
  execFileSync(python,["-B",path.join(__dirname,"highlight_pixels.py")],{windowsHide:true,stdio:"pipe"});
});
test("实际 PSD 的双侧差异、独显和新增文件",async()=>{
  let a,b;
  try{[a,b]=await Promise.all(["before","after"].map(v=>fs.readFile(path.join(__dirname,"fixtures/local/regiment-"+v+".psd"))));}
  catch(e){if(e.code==="ENOENT")return;throw e;}
  const result=await parseHighlight(a,b,repo,undefined,undefined,"document");
  assert.ok(result.before?.startsWith("data:image/png;base64,")&&result.after?.startsWith("data:image/png;base64,"));
  assert.notEqual(result.before,result.after);
  assert.deepEqual(await parseHighlight(a,a,repo,undefined,undefined,"document"),{before:null,after:null});
  const added=await parseHighlight(Buffer.alloc(0),b,repo,undefined,undefined,"document");
  assert.equal(added.before,null);assert.ok(added.after?.startsWith("data:image/png;base64,"));
});

test("批量打开 PSD 后预渲染整图、画板与变更图层",async()=>{
  let a,b;
  try{[a,b]=await Promise.all(["before","after"].map(v=>fs.readFile(path.join(__dirname,"fixtures/local/ui_resources-"+v+".psd"))));}
  catch(e){if(e.code==="ENOENT")return;throw e;}
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"psd-warm-test-"));
  try{
    const requests=[{scope:"document",key:""},{scope:"artboard",key:"id:186"},{scope:"artboard",key:"id:183"},{scope:"layer",key:"id:21"}];
    const records=[];
    await parseWarm(a,b,requests,dir,repo,undefined,undefined,r=>records.push(r));
    assert.deepEqual(records.map(({scope,key})=>({scope,key})),requests);
    for(const [i,r] of records.entries()){
      const cached=JSON.parse(await fs.readFile(path.join(dir,r.file),"utf8"));
      assert.ok(!cached.error,JSON.stringify(cached));
      if(i>0)assert.ok(cached.beforePreview?.preview&&cached.afterPreview?.preview);
      if(i===3){
        const expected=await parseHighlight(a,b,repo,undefined,undefined,"layer","id:21");
        assert.ok(cached.before||cached.after);
        assert.deepEqual({before:cached.before,after:cached.after},expected);
      }
    }
  }finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
