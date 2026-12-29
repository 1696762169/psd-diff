"use strict";
const {spawn} = require("node:child_process");
const fsp = require("node:fs/promises");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const MAX_INPUT = 256 * 1024 * 1024;
const MAX_OUTPUT = 32 * 1024 * 1024;
function executable(extensionPath, setting) {
  if (setting && setting.trim()) return setting.trim();
  const local = path.join(extensionPath, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  if (fs.existsSync(local)) return local;
  throw new Error("请在 psdDiff.pythonPath 指定已安装 psd-tools 的 Python，或在扩展项目中运行 uv sync。");
}
function cancelError(){return Object.assign(new Error("已取消"),{code:"PSD_CANCELLED"});}
async function parseFiles(inputs, extensionPath, pythonPath, token, argumentsFor) {
  if(token?.isCancellationRequested)throw cancelError();
  if (inputs.some(bytes=>bytes.byteLength > MAX_INPUT)) throw new Error("PSD 超过 256 MiB 的分析上限。");
  const temp = await fsp.mkdtemp(path.join(os.tmpdir(), "vscode-psd-diff-"));
  const files=inputs.map((_,i)=>path.join(temp,i?"after.psd":"input.psd"));
  try {
    await Promise.all(inputs.map((bytes,i)=>fsp.writeFile(files[i],bytes,{flag:"wx"})));
    if(token?.isCancellationRequested)throw cancelError();
    return await new Promise((resolve,reject)=>{
      const child = spawn(executable(extensionPath,pythonPath), ["-I","-B",path.join(extensionPath,"python","inspect_psd.py"),...argumentsFor(files)], {
        windowsHide:true, shell:false, stdio:["ignore","pipe","pipe"], env:{...process.env,PYTHONIOENCODING:"utf-8"}
      });
      let settled=false,total=0,stopReason,killDone=Promise.resolve(),timer,cancel; const chunks=[],errors=[];
      const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);cancel?.dispose();err?reject(err):resolve(value);};
      const stop=err=>{
        if(stopReason||settled)return;
        stopReason=err;
        if(child.exitCode!==null || !child.pid)return;
        if(process.platform==="win32"){
          // A Windows virtualenv may use a Python launcher. Kill its specific process tree.
          killDone=new Promise(done=>{
            const killer=spawn("taskkill.exe",["/pid",String(child.pid),"/t","/f"],{windowsHide:true,shell:false,stdio:"ignore"});
            killer.once("error",()=>{child.kill();done();});
            killer.once("close",code=>{if(code!==0)child.kill();done();});
          });
        }else child.kill("SIGKILL");
      };
      timer=setTimeout(()=>stop(new Error("PSD 解析超时")),60000);
      cancel=token?.onCancellationRequested(()=>stop(cancelError()));
      if(token?.isCancellationRequested)stop(cancelError());
      child.stdout.on("data",b=>{if(stopReason)return;total+=b.length;if(total>MAX_OUTPUT)stop(new Error("PSD 解析输出过大"));else chunks.push(b);});
      child.stderr.on("data",b=>{if(errors.length<15)errors.push(b);});
      child.on("error",e=>{if(!stopReason)stopReason=e;});
      // Wait until process and streams are closed before releasing the per-file slot and temporary input.
      child.on("close",async code=>{
        await killDone;
        if(stopReason)return finish(stopReason);
        if(code!==0)return finish(new Error(Buffer.concat(errors).toString("utf8").slice(-2000)||"PSD 解析失败"));
        try{finish(null,JSON.parse(Buffer.concat(chunks).toString("utf8")));}catch(e){finish(e);}
      });
    });
  } finally {await fsp.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}
function parseBytes(bytes, extensionPath, pythonPath, token, artboard) {
  return parseFiles([bytes],extensionPath,pythonPath,token,files=>[files[0],...(artboard?.summary?["--summary"]:Array.isArray(artboard)?["--layers",JSON.stringify(artboard)]:artboard?["--artboard",artboard]:[])]);
}
function parseHighlight(before,after,extensionPath,pythonPath,token,scope,key=""){
  return parseFiles([before,after],extensionPath,pythonPath,token,files=>[files[0],"--highlight",files[1],scope,key]);
}
module.exports={parseBytes,parseHighlight};
