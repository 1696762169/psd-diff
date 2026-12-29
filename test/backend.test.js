"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs/promises");
const {parseBytes}=require("../src/backend");
const {compare}=require("../src/compare");
const repo=path.resolve(__dirname,"..");
const fixture=name=>path.join(__dirname,"fixtures","local",name+".psd");
for(const name of ["small_ui","common_ui","regiment"]){
  test("real PSD: "+name, async ()=>{
    let bytes;
    try{bytes=await Promise.all([fs.readFile(fixture(name+"-before")),fs.readFile(fixture(name+"-after"))]);}
    catch(e){if(e.code==="ENOENT")return;throw e;}
    const [a,b]=await Promise.all(bytes.map(v=>parseBytes(v,repo)));
    assert.ok(a.layers.length>0 && b.layers.length>0);
    assert.ok(a.preview.startsWith("data:image/png;base64,"));
    const r=compare(a,b);
    console.log(name,JSON.stringify({layers:[a.layers.length,b.layers.length],exact:r.exact,compositeChanged:r.compositeChanged,complete:r.complete,rows:r.rows,warnings:[...a.warnings,...b.warnings]}));
    if(name==="regiment")assert.ok(r.rows.length>0);
  });
}
