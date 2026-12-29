"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {compare}=require("../src/compare");
const layer=(key, props={})=>({key,path:key,parent:"",order:0,kind:"pixel",bounds:[0,0,4,4],visible:true,opacity:255,fillOpacity:255,blend:"NORMAL",clipping:false,pixelHash:"pixelA",maskHash:"maskA",tags:{},complete:true,...props});
const doc=(layers,props={})=>({width:4,height:4,depth:8,mode:"RGB",fileHash:"A",compositeHash:"A",warnings:[],layers,...props});
test("identical files",()=>{const a=doc([layer("1")]);const r=compare(a,a);assert.equal(r.exact,true);assert.equal(r.rows.length,0);});
test("metadata-only changes",()=>{const a=doc([layer("1")]);const r=compare(a,{...a,fileHash:"B"});assert.equal(r.exact,false);assert.equal(r.compositeChanged,false);assert.equal(r.rows.length,0);});
test("pixels / masks / add / remove",()=>{const a=doc([layer("1"),layer("2")]);const b=doc([layer("1",{pixelHash:"pixelB",maskHash:"maskB"}),layer("3")],{fileHash:"B",compositeHash:"B"});const r=compare(a,b);assert.equal(r.compositeChanged,true);assert.deepEqual(r.rows.map(x=>x.status),["modified","added","removed"]);assert.equal(r.rows[0].fields.length,2);});
test("incomplete parsing",()=>{const a=doc([layer("1")]);const r=compare(a,doc([layer("1",{complete:false})],{warnings:["warning"]}));assert.equal(r.complete,false);});

test("group derived bounds are ignored; actual pixel bounds are not",()=>{const a=doc([layer("group",{kind:"group",bounds:[0,0,0,0]}),layer("paint")]);const b=doc([layer("group",{kind:"group",bounds:[0,0,100,100]}),layer("paint",{bounds:[0,0,5,5]})]);assert.deepEqual(compare(a,b).rows.map(r=>r.key),["paint"]);});
test("vector normalization tolerance, but real vector changes remain visual",()=>{const v=coords=>({vsms:{version:3,flags:0,records:[{selector:0,header:"x",points:[{selector:1,coords}]}]}});const a=doc([layer("shape",{kind:"shape",vectorMask:v([300,1492])})]);const b=doc([layer("shape",{kind:"shape",vectorMask:v([300.0001,1491.9999])})],{width:2520,height:2576});assert.equal(compare(a,b).rows.length,0);b.layers[0].vectorMask=v([301,1492]);assert.equal(compare(a,b).rows[0].visual,true);});

test("document metadata only reports changed meaningful values",()=>{
 const m=(label,value,display=value)=>({label,value,display});
 const a=doc([],{metadata:{canvas:m("canvas",[4,4],"4 x 4"),dpi:m("DPI",72),author:m("author","A"),board:m("artboard",[0,0,4,4])}});
 const b=doc([],{metadata:{canvas:m("canvas",[4,4],"4 x 4"),dpi:m("DPI",300),author:m("author","B"),icc:m("ICC","sRGB")}});
 assert.deepEqual(compare(a,b).metadata.map(x=>[x.key,x.status]),[["dpi","modified"],["author","modified"],["board","removed"],["icc","added"]]);
 assert.deepEqual(compare(a,a).metadata,[]);
});
