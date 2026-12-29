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
    assert.ok(a.metadata.canvas&&a.metadata.dpi&&a.metadata.icc);
    assert.deepEqual([...a.warnings,...b.warnings],[]);
    assert.ok(a.preview.startsWith("data:image/png;base64,"));
    const r=compare(a,b);
    console.log(name,JSON.stringify({layers:[a.layers.length,b.layers.length],exact:r.exact,compositeChanged:r.compositeChanged,complete:r.complete,rows:r.rows,warnings:[...a.warnings,...b.warnings]}));
    if(name==="regiment")assert.ok(r.rows.length>0);
    if(name==="common_ui")assert.deepEqual(r.metadata,[]);
  });
}

test("Photoshop order, real UI resources with nested groups",async()=>{
  let bytes;try{bytes=await fs.readFile(fixture("ui_resources"));}catch(e){if(e.code==="ENOENT")return;throw e;}
  const model=await parseBytes(bytes,repo);
  assert.ok(model.layers.length>=100);
  const roots=model.layers.filter(l=>l.depth===0);
  assert.deepEqual(roots.map(l=>l.name),["Main","Big"]);
  const byParent=new Map();
  for(const l of model.layers){const prev=byParent.get(l.parent);
    if(prev!==undefined)assert.ok(prev>l.order,"siblings must be top-to-bottom: "+l.path);
    byParent.set(l.parent,l.order);
  }
  const firstBig=model.layers.findIndex(l=>l.name==="Big"&&l.depth===0);
  assert.ok(firstBig>1 && model.layers[1].depth>0);
  console.log("UI resources:",model.layers.length,"layers; root order:",roots.map(l=>l.name).join(", "));
});

test("UI resources visibility and pixel regression",async()=>{
  let bytes;try{bytes=await Promise.all(["before","after"].map(v=>fs.readFile(fixture("ui_resources-"+v))));}catch(e){if(e.code==="ENOENT")return;throw e;}
  const [a,b]=await Promise.all(bytes.map(v=>parseBytes(v,repo)));
  assert.deepEqual([...a.warnings,...b.warnings],[]);
  const r=compare(a,b);
  console.log("UI resources diff:",JSON.stringify(r.rows));
  assert.ok(!r.rows.some(x=>["id:196","id:193","id:220","id:41","id:34","id:17"].includes(x.key)),"derived bounds/vector changes should not be marked");
  const oldBig=a.layers.find(l=>l.key==="id:183"),newBig=b.layers.find(l=>l.key==="id:183");
  assert.equal(r.rows.some(x=>x.key==="id:183"&&x.fields.length===1),oldBig.visible!==newBig.visible);
  assert.ok(r.rows.some(x=>x.key==="id:3"&&x.fields.length===1));
  assert.ok(r.rows.some(x=>x.visual&&x.path.endsWith("/start_btn")),"real paint change must remain");
  for(const key of ["id:31","id:3","id:220","id:41","id:17","id:193"]){
    const old=a.layers.find(l=>l.key===key),now=b.layers.find(l=>l.key===key);
    assert.ok(old.bounds[2]>old.bounds[0] && now.bounds[2]>now.bounds[0],"hidden group should have a nonzero content boundary");
    assert.deepEqual(old.bounds,now.bounds,"unchanged group geometry should stay stable: "+key);
    console.log(old.name,old.bounds,now.bounds);
  }
});

test("artboard previews render hidden boards on demand",async()=>{
  let bytes;try{bytes=await fs.readFile(fixture("ui_resources-before"));}catch(e){if(e.code==="ENOENT")return;throw e;}
  const model=await parseBytes(bytes,repo);
  assert.deepEqual(model.artboards.map(b=>b.name),["Main","Big"]);
  const board=model.artboards.find(b=>b.name==="Big");
  const main=model.artboards.find(b=>b.name==="Main");
  assert.equal(model.artboardCrops[main.key].source,"saved-composite");
  assert.equal(model.artboardCrops[board.key],undefined);
  const preview=await parseBytes(bytes,repo,undefined,undefined,board.key);
  assert.equal(preview.source,"rendered");
  assert.equal(preview.width,2520);assert.equal(preview.height,1440);
  assert.ok(preview.preview.startsWith("data:image/png;base64,"));
  assert.ok(model.layers.some(l=>l.name==="standard"&&l.artboard===board.key));
});

test("isolated changed layers use full artboard frame",async()=>{
 let bytes;try{bytes=await fs.readFile(fixture("ui_resources-after"));}catch(e){if(e.code==="ENOENT")return;throw e;}
 const previews=await parseBytes(bytes,repo,undefined,undefined,["id:21","id:3"]);
 assert.equal(previews["id:21"].width,1920);assert.equal(previews["id:21"].height,1080);
 assert.deepEqual(previews["id:21"].alphaBounds,[1170,409,1537,1057],"selected pixels must remain in their real position on the whole board");
 assert.ok(previews["id:21"].preview.startsWith("data:image/png;base64,"));
 const png=Buffer.from(previews["id:21"].preview.split(",")[1],"base64");
 assert.equal(png[25],6,"RGBA PNG ensures transparent surrounding area");
 assert.ok(previews["id:3"].preview);
});
