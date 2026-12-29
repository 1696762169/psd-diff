"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {parseHighlight}=require("../src/backend");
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
