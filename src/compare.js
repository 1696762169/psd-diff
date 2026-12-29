"use strict";

const FIELDS = {
  path: "名称或分组", parent: "父组", order: "顺序", kind: "类型",
  bounds: "位置或尺寸", visible: "可见性", opacity: "不透明度",
  fillOpacity: "填充透明度", blend: "混合模式", clipping: "剪贴",
  pixelHash: "像素", maskHash: "蒙版", vectorMask: "矢量蒙版", tags: "高级图层属性"
};

function checkField(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function sameVector(a,b,tolerance){
  if(a===b)return true;
  if(!a||!b||typeof a!=="object"||typeof b!=="object")return false;
  if(Array.isArray(a)!==Array.isArray(b))return false;
  const ka=Object.keys(a),kb=Object.keys(b);
  if(ka.length!==kb.length||ka.some(k=>!Object.hasOwn(b,k)))return false;
  for(const k of ka){
    if(k==="coords"){
      if(a[k].length!==b[k].length||a[k].some((v,i)=>Math.abs(v-b[k][i])>tolerance))return false;
    }else if(typeof a[k]==="object"||typeof b[k]==="object"){
      if(!sameVector(a[k],b[k],tolerance))return false;
    }else if(a[k]!==b[k])return false;
  }
  return true;
}
function compare(before, after) {
  if (!before || !after) throw new Error("需要两个版本进行比较");
  const oldMap = new Map(before.layers.map(layer => [layer.key, layer]));
  const newMap = new Map(after.layers.map(layer => [layer.key, layer]));
  const rows = [];
  for (const layer of after.layers) {
    const old = oldMap.get(layer.key);
    if (!old) rows.push({status:"added", key:layer.key, artboardAfter:layer.artboard, path:layer.path, fields:[]});
    else {
      const tolerance=0.001+(Math.max(before.width,before.height)+Math.max(after.width,after.height))/16777216;
      const keys = Object.keys(FIELDS).filter(k => {
        // Ordinary groups have no intrinsic rectangle: bbox is derived from visible descendants.
        if(k==="bounds"&&old.kind==="group"&&layer.kind==="group")return false;
        if(k==="vectorMask")return !sameVector(old[k],layer[k],tolerance);
        return !checkField(old[k],layer[k]);
      });
      const fields=keys.map(k=>FIELDS[k]);
      if (fields.length) rows.push({status:"modified", key:layer.key, artboardBefore:old.artboard, artboardAfter:layer.artboard, visual:keys.includes("pixelHash")||keys.includes("maskHash")||keys.includes("vectorMask"), path:layer.path, beforePath:old.path, fields});
    }
  }
  for (const layer of before.layers) if (!newMap.has(layer.key)) rows.push({status:"removed", key:layer.key, artboardBefore:layer.artboard, path:layer.path, fields:[]});
  const documentFields = ["width","height","depth","mode"].filter(k=>!checkField(before[k],after[k]));
  const compositeChanged = before.compositeHash && after.compositeHash ? before.compositeHash !== after.compositeHash : null;
  const exact = before.fileHash === after.fileHash;
  const complete = !before.warnings.length && !after.warnings.length && before.layers.every(l=>l.complete) && after.layers.every(l=>l.complete);
  const metadata=[];
  const oldMeta=before.metadata||{},newMeta=after.metadata||{};
  for(const key of new Set([...Object.keys(oldMeta),...Object.keys(newMeta)])){
    const a=oldMeta[key],b=newMeta[key];
    if(a&&b&&checkField(a.value,b.value))continue;
    metadata.push({key,label:b?.label||a?.label,before:a?.display,after:b?.display,status:!a?"added":!b?"removed":"modified"});
  }
  return {rows, documentFields, metadata, compositeChanged, exact, complete};
}
module.exports = {compare};
