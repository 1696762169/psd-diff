"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const {parseBytes}=require("../src/backend");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const python=path.join(__dirname,"..",".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python");
test("cancel running Python and remove temporary PSD",async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"psd-cancel-test-"));
  const marker=path.join(dir,"python","started.json");
  let callback;
  const token={isCancellationRequested:false,onCancellationRequested(fn){callback=fn;return {dispose(){callback=undefined;}};}};
  let task;
  try{
    await fs.mkdir(path.join(dir,"python"));
    await fs.writeFile(path.join(dir,"python","inspect_psd.py"),"import os, sys, time, json\nfrom pathlib import Path\nPath(__file__).with_name('started.json').write_text(json.dumps({'pid':os.getpid(),'input':sys.argv[1]}))\ntime.sleep(30)\nprint('{}')\n");
    task=parseBytes(Buffer.from("test"),dir,python,token);
    const rejected=assert.rejects(task,{code:"PSD_CANCELLED"});
    let started;
    for(let i=0;i<100;i++){
      try{started=JSON.parse(await fs.readFile(marker,"utf8"));break;}catch(e){await sleep(50);}
    }
    assert.ok(started,"Python actually started");
    token.isCancellationRequested=true;callback();
    await rejected;
    assert.equal(callback,undefined);
    assert.throws(()=>process.kill(started.pid,0),e=>e.code==="ESRCH");
    await assert.rejects(fs.stat(path.dirname(started.input)),{code:"ENOENT"});
  }finally{
    if(callback){token.isCancellationRequested=true;callback();}
    if(task)await task.catch(()=>{});
    await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
});
test("already cancelled tasks do not spawn Python",async()=>{
  await assert.rejects(parseBytes(Buffer.from("test"),"nonexistent","nonexistent",{isCancellationRequested:true}),{code:"PSD_CANCELLED"});
});
