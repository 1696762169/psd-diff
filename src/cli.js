"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {parseArgs}=require("node:util");
const {parseBytes}=require("./backend");
const {compare}=require("./compare");
const root=path.resolve(__dirname,"..");
const LIMIT=256*1024*1024;
const empty={width:0,height:0,depth:0,mode:"",fileHash:"absent",compositeHash:null,layers:[],artboards:[],metadata:{},warnings:[]};
const help="PSD Diff CLI (read-only)\n  node src/cli.js --repo <repo> --file <relative/absolute path> [--base HEAD] [--target WORKTREE] [--old-file <path>] [--json]\n  node src/cli.js --before <PSD> --after <PSD> [--json]\n  Optional: --render-layer <key> | --render-artboard <key> --output-dir <directory>\n  Git version: HEAD, commit/tag/branch, INDEX, WORKTREE. Defaults: HEAD vs WORKTREE.\n  --python <executable> overrides the local .venv. No writes to compared files or Git index.";
function git(repo,args,binary=false,allowMissing=false){
  const r=spawnSync("git",["-C",repo,...args],{encoding:binary?null:"utf8",maxBuffer:LIMIT+1024*1024,windowsHide:true});
  if(r.error)throw r.error;
  if(r.status!==0){if(allowMissing)return null;throw Error(String(r.stderr||"git failed").trim());}
  return binary?r.stdout:r.stdout.trim();
}
function relativeFile(repo,file){
  const rel=path.relative(repo,path.resolve(repo,file));
  if(!rel||rel.startsWith(".."+path.sep)||rel===".."||path.isAbsolute(rel))throw Error("PSD path must be inside the selected repository");
  if(!/\.(psd|psb)$/i.test(rel))throw Error("Expected a PSD or PSB file");
  return rel.split(path.sep).join("/");
}
async function readLocal(filename,missing=false){
  try{const st=await fs.stat(filename);if(!st.isFile())throw Error("Not a regular file: "+filename);if(st.size>LIMIT)throw Error("File exceeds the 256 MiB limit");return await fs.readFile(filename);}
  catch(e){if(missing&&e.code==="ENOENT")return null;throw e;}
}
async function readVersion(repo,rel,version){
  if(version==="WORKTREE")return readLocal(path.join(repo,rel),true);
  let spec;
  if(version==="INDEX"){
    const entries=git(repo,["--literal-pathspecs","ls-files","--stage","--",rel]);
    if(!entries)return null;
    if(entries.split(/\r?\n/).some(line=>!/^[0-7]+ [0-9a-f]+ 0\t/.test(line)))throw Error("Unmerged index entry: "+rel);
    spec=":"+rel;
  }else{
    const rev=git(repo,["rev-parse","--verify","--end-of-options",version+"^{commit}"]);
    spec=rev+":"+rel;
  }
  const size=git(repo,["cat-file","-s",spec],false,true);
  if(size===null)return null;
  if(!/^\d+$/.test(size)||Number(size)>LIMIT)throw Error("Git blob exceeds the 256 MiB limit");
  return git(repo,["cat-file","blob",spec],true);
}
const shortDoc=d=>({dimensions:[d.width,d.height],layers:d.layers.length,artboards:(d.artboards||[]).map(({key,name,bounds})=>({key,name,bounds})),warnings:d.warnings});
async function main(){
  const {values:v}=parseArgs({options:{
    repo:{type:"string"},file:{type:"string"},"old-file":{type:"string"},base:{type:"string",default:"HEAD"},target:{type:"string",default:"WORKTREE"},
    before:{type:"string"},after:{type:"string"},json:{type:"boolean"},python:{type:"string"},help:{type:"boolean"},
    "render-layer":{type:"string"},"render-artboard":{type:"string"},"output-dir":{type:"string"}
  },strict:true});
  if(v.help){console.log(help);return;}
  let data,source;
  if(v.before||v.after){
    if(!v.before||!v.after||v.file||v.repo||v["old-file"])throw Error("Specify both --before and --after, or use --repo and --file.");
    data=await Promise.all([readLocal(path.resolve(v.before)),readLocal(path.resolve(v.after))]);
    source={before:path.resolve(v.before),after:path.resolve(v.after)};
  }else{
    if(!v.file)throw Error("Specify --file. See --help.");
    const repo=git(path.resolve(v.repo||process.cwd()),["rev-parse","--show-toplevel"]);
    const file=relativeFile(repo,v.file),oldFile=relativeFile(repo,v["old-file"]||v.file);
    data=await Promise.all([readVersion(repo,oldFile,v.base),readVersion(repo,file,v.target)]);
    source={repo,file,oldFile,base:v.base,target:v.target};
  }
  if(data.every(x=>!x))throw Error("File absent from both versions.");
  const parsed=await Promise.all(data.map(b=>b?parseBytes(b,root,v.python,undefined,{summary:true}):empty));
  const diff=compare(...parsed);
  const result={source,before:shortDoc(parsed[0]),after:shortDoc(parsed[1]),exact:diff.exact,complete:diff.complete,compositeChanged:diff.compositeChanged,counts:{added:0,removed:0,modified:0,metadata:diff.metadata.length},layers:diff.rows,metadata:diff.metadata};
  diff.rows.forEach(r=>result.counts[r.status]++);
  if(v["render-layer"]&&v["render-artboard"])throw Error("Select only one render mode.");
  if(v["render-layer"]||v["render-artboard"]){
    if(!v["output-dir"])throw Error("--output-dir is required for previews.");
    const key=v["render-layer"]||v["render-artboard"];
    const field=v["render-layer"]?"layers":"artboards";
    const dir=path.resolve(v["output-dir"]);await fs.mkdir(dir,{recursive:true});
    result.previews={};
    for(const [i,side] of ["before","after"].entries()){
      const model=parsed[i];
      if(!data[i]||!model[field]?.some(l=>l.key===key)){result.previews[side]={absent:true};continue;}
      let out=await parseBytes(data[i],root,v.python,undefined,v["render-layer"]?[key]:key);
      if(v["render-layer"])out=out[key];
      if(!out?.preview){result.previews[side]={error:out?.error||"Preview unavailable"};continue;}
      const filename=path.join(dir,side+".png");
      await fs.writeFile(filename,Buffer.from(out.preview.split(",")[1],"base64"),{flag:"wx"});
      result.previews[side]={path:filename,width:out.width,height:out.height,alphaBounds:out.alphaBounds};
    }
  }
  if(v.json)console.log(JSON.stringify(result));
  else{
    console.log("PSD Diff: "+(source.file||source.after));
    console.log("新增 "+result.counts.added+" / 删除 "+result.counts.removed+" / 修改 "+result.counts.modified+" / 元数据 "+result.counts.metadata);
    for(const r of result.layers)console.log(r.status+"\t"+r.key+"\t"+r.path+(r.fields.length?"\t"+r.fields.join("、"):""));
    for(const m of result.metadata)console.log("元数据\t"+m.label+"\t"+(m.before??"—")+" → "+(m.after??"—"));
    if(!diff.rows.length&&!diff.metadata.length)console.log(diff.exact?"文件完全相同":diff.complete&&diff.compositeChanged===false?"未发现图层、元数据或合成像素变化（可能仅保存元数据变化）":"未检测到上述实质字段变化，但存在未覆盖字段或合成差异");
    if(result.before.warnings.length||result.after.warnings.length)console.log("注意："+[...result.before.warnings,...result.after.warnings].join("；"));
    if(result.previews)console.log(JSON.stringify(result.previews));
  }
}
if(require.main===module)main().catch(e=>{console.error("PSD Diff: "+e.message);process.exitCode=1;});
module.exports={relativeFile,readVersion};
