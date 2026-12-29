"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs/promises");
const os=require("node:os");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
const cli=path.join(root,"src","cli.js");
const fixture=name=>path.join(__dirname,"fixtures","local",name+".psd");
function run(args){
 const p=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:"utf8",windowsHide:true,maxBuffer:4*1024*1024});
 assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
}
test("CLI standalone copies, concise JSON and on-demand layer preview",async()=>{
 const before=fixture("regiment-before"),after=fixture("regiment-after");
 try{await fs.stat(before);await fs.stat(after);}catch{return;}
 const args=["--before",before,"--after",after,"--json"];
 const diff=run(args);
 assert.ok(diff.counts.modified>=2);
 assert.equal(diff.compositeChanged,true);
 assert.ok(!JSON.stringify(diff).includes("data:image"));
 const key=diff.layers.find(l=>l.visual).key;
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"psd-cli-preview-"));
 try{
  const r=run([...args,"--render-layer",key,"--output-dir",dir]);
  assert.ok(r.previews.before.path&&r.previews.after.path);
  const png=await fs.readFile(r.previews.after.path);
  assert.equal(png.subarray(1,4).toString(),"PNG");
 }finally{
  for(const f of ["before.png","after.png"])await fs.rm(path.join(dir,f),{force:true});
  await fs.rmdir(dir);
 }
});
