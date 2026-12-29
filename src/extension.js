"use strict";
const vscode = require("vscode");
const path = require("node:path");
const {randomBytes}=require("node:crypto");
const {parseBytes,parseHighlight} = require("./backend");
const {compare} = require("./compare");
const VIEW = "psdDiff.viewer";
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const labelStatus = {added:"新增",removed:"删除",modified:"修改"};
const EMPTY = {width:0,height:0,depth:0,mode:"—",fileHash:"empty",compositeHash:null,preview:null,layers:[],warnings:[]};
const isPsd = uri => /\.(psd|psb)$/i.test(uri?.path || "");
function contentPage(body,interactive=false) {
  const nonce=randomBytes(16).toString("hex");
  return '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; script-src \'nonce-'+nonce+'\';"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
  'body{font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:16px}' +
  '.preview{min-height:126px;display:flex;align-items:center;justify-content:center;background-color:#777;background-image:conic-gradient(#999 25%,#777 0 50%,#999 0 75%,#777 0);background-size:20px 20px;border:1px solid var(--vscode-panel-border);padding:12px}' +
  '.preview img{max-width:100%;max-height:480px;height:auto;object-fit:contain}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.pair h3{margin:0 0 8px}.details{display:flex;align-items:baseline;justify-content:space-between;gap:8px;color:var(--vscode-descriptionForeground);font-size:12px;margin:8px 0}.preview-dimensions{min-width:0}.warn{color:var(--vscode-editorWarning-foreground)}' +
  'h2,h3{font-weight:500}h2{margin:0 0 8px}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:7px 8px;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}' +
  'thead{color:var(--vscode-descriptionForeground)}.added{background:var(--vscode-diffEditor-insertedLineBackground);color:var(--vscode-gitDecoration-addedResourceForeground)}.removed{background:var(--vscode-diffEditor-removedLineBackground);color:var(--vscode-gitDecoration-deletedResourceForeground)}.modified{color:var(--vscode-gitDecoration-modifiedResourceForeground)}.muted{color:var(--vscode-descriptionForeground)}.notice{padding:10px;border:1px solid var(--vscode-panel-border);margin:12px 0}.error{color:var(--vscode-errorForeground)}' +
  '.layer-header{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:20px}.layer-header h3{margin:0}.layer-header label{display:flex;align-items:center;gap:6px;font-size:12px;white-space:nowrap}.layer-filter:not(:has(.show-all:checked)) tr.unchanged{display:none}.layer-filter:has(.show-all:checked) .empty-change{display:none}.layer-filter tr.added{background:rgba(58,151,89,.22)}.layer-filter tr.removed{background:rgba(203,70,70,.22)}.layer-filter tr.property{background:rgba(204,160,36,.23)}.layer-filter tr.visual{background:rgba(48,139,217,.25)}.layer-filter tr td{color:var(--vscode-foreground)}.kind-icon{display:inline-block;width:1.3em;text-align:center;margin-right:4px;color:var(--vscode-descriptionForeground)}.change-detail{display:block;font-size:11px;color:var(--vscode-descriptionForeground);margin-top:2px}.layer-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;height:24px;font-size:12px;color:var(--vscode-descriptionForeground);margin:6px 0}.layer-count{flex-shrink:0;white-space:nowrap}.layer-filter .empty-change{padding:12px 4px;color:var(--vscode-descriptionForeground)}'+
  '.solo-header{display:flex;align-items:center;justify-content:flex-end;gap:5px;min-width:0;margin-left:auto;height:24px;color:var(--vscode-descriptionForeground)}.solo-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.solo-header button{display:grid;place-items:center;width:24px;height:24px;flex-shrink:0;padding:0;line-height:1;background:none;border:0;border-radius:3px;color:var(--vscode-foreground);cursor:pointer;font-size:18px}.solo-header button:hover{background:var(--vscode-toolbar-hoverBackground)}.layer-filter tr[data-layer]{cursor:pointer}.layer-filter tr[data-layer]:hover{outline:1px solid var(--vscode-focusBorder)}.layer-filter tr.selected-layer{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}.metadata-bar{margin:10px 0 4px}.metadata-bar h3{margin:0 0 6px}.metadata-bar tr.modified{background:rgba(204,160,36,.23);color:var(--vscode-foreground)}.metadata-bar td{overflow-wrap:anywhere}.metadata-bar td:first-child{width:35%}.artboard-bar{margin:10px 0 4px}.artboard-bar h3{margin:0 0 6px}.artboard-buttons{display:flex;flex-wrap:wrap;gap:6px}.artboard-buttons button{min-width:85px;width:max-content;white-space:nowrap;padding:5px 8px;border:1px solid var(--vscode-button-border,transparent);background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer;border-radius:3px}.artboard-buttons button[aria-pressed="true"]{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.artboard-buttons button:hover{outline:1px solid var(--vscode-focusBorder)}.eye-toggle{position:relative;padding:3px;border-radius:3px;cursor:pointer;color:var(--vscode-descriptionForeground)}.eye-toggle:hover{background:var(--vscode-toolbar-hoverBackground);color:var(--vscode-foreground)}.eye-toggle .show-all{position:absolute;opacity:0;width:1px;height:1px;margin:0}.eye-toggle:focus-within{outline:1px solid var(--vscode-focusBorder)}.eye-toggle svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.eye-toggle:has(.show-all:checked) .eye-slash{display:none}.eye-toggle:has(.show-all:checked){color:var(--vscode-foreground)}'+
  '.preview-stack{position:relative;display:inline-block;line-height:0;max-width:100%;max-height:480px}.preview-stack .base-preview{display:block;max-width:100%;max-height:480px}.preview-stack .pixel-highlight{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;object-fit:fill;pointer-events:none}.layer-controls{display:flex;align-items:center;gap:5px}.highlight-toggle{position:relative;padding:3px;border-radius:3px;cursor:pointer;color:var(--vscode-descriptionForeground)}.highlight-toggle:hover{background:var(--vscode-toolbar-hoverBackground);color:var(--vscode-foreground)}.highlight-toggle:focus-within{outline:1px solid var(--vscode-focusBorder)}.highlight-toggle .show-diff{position:absolute;opacity:0;width:1px;height:1px;margin:0}.highlight-toggle svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.highlight-toggle:has(.show-diff:checked){background:var(--vscode-toolbar-activeBackground,rgba(128,128,128,.22));color:var(--vscode-foreground)}.highlight-toggle:not(:has(.show-diff:checked)) .diff-rays{opacity:.45}.highlight-note{margin-left:auto;text-align:right;color:var(--vscode-descriptionForeground);font-size:12px;flex-shrink:0;max-width:60%;overflow-wrap:anywhere}.highlight-note .swatch{display:inline-block;width:.7em;height:.7em;border-radius:50%;margin-right:5px}' +
  '</style></head><body>'+body+(interactive?'<script nonce="'+nonce+'">const vscode=acquireVsCodeApi(); const input=document.querySelector(".show-all"); const diff=document.querySelector(".show-diff"); if(diff)diff.addEventListener("change",()=>vscode.postMessage({type:"showDiff",value:diff.checked})); document.querySelectorAll("[data-layer]").forEach(row=>{row.addEventListener("click",()=>vscode.postMessage({type:"layer",value:row.dataset.layer}));row.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();row.click();}});});document.querySelector("[data-clear-layer]")?.addEventListener("click",()=>vscode.postMessage({type:"layer",value:""}));document.querySelectorAll("[data-board]").forEach(button=>button.addEventListener("click",()=>vscode.postMessage({type:"artboard",value:button.dataset.board}))); if(input){const state=vscode.getState(); if(state&&typeof state.showAll==="boolean")input.checked=state.showAll; input.addEventListener("change",()=>{vscode.setState({showAll:input.checked});vscode.postMessage({type:"showAll",value:input.checked});});window.addEventListener("message",event=>{if(event.data?.type==="showAll"&&typeof event.data.value==="boolean"){input.checked=event.data.value;vscode.setState({showAll:input.checked});}});}</script>':"")+'</body></html>';
}
function preview(doc) {
  const valid=data=>typeof data==="string"&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data);
  const overlay=valid(doc.highlight?.image)?'<img class="pixel-highlight" alt="" aria-hidden="true" src="'+doc.highlight.image+'">':"";
  const img=valid(doc.preview)?'<span class="preview-stack"><img class="base-preview" alt="PSD 合成图" src="'+doc.preview+'">'+overlay+'</span>':'<span>'+esc(doc.previewStatus||"未保存合成预览")+'</span>';
  const note=doc.highlight?.enabled?'<span class="highlight-note">'+(overlay?'<span class="swatch" style="background:'+(doc.highlight.side==="before"?"#ff4156":"#27f276")+'"></span>'+ (doc.highlight.side==="before"?"旧版差异":"新版差异"):esc(doc.highlight.status||"当前预览没有可见像素差异"))+'</span>':"";
  return '<div class="preview"'+(doc.soloFrame&&!doc.preview&&doc.width>0&&doc.height>0?' style="aspect-ratio:'+doc.width+'/'+doc.height+';max-height:480px"':'')+'>'+img+'</div><div class="details"><span class="preview-dimensions">'+esc(doc.width)+' × '+esc(doc.height)+' · '+esc(doc.depth)+' bit · '+esc(doc.mode)+' · '+doc.layers.length+' 个图层</span>'+note+'</div>';
}
function warnings(doc) {return doc.warnings.map(w=>'<div class="warn">'+esc(w)+'</div>').join("");}
function summary(result) {
  let s=result.exact ? "文件内容完全相同。" : result.rows.length || result.documentFields.length || result.compositeChanged===true
    ? result.rows.length+" 个图层变化 · 合成图"+(result.compositeChanged===true?"有差异":result.compositeChanged===false?"相同":"未能比较")
    : result.complete && result.compositeChanged===false ? "图层属性与合成像素未检出差异；文件可能仅有保存元数据或其他未分析字段变化。" : "未检出已分析内容变化；分析可能不完整。";
  return '<section class="notice">'+esc(s)+(result.documentFields.length?'<p>画布属性：'+esc(result.documentFields.join("、"))+'</p>':'')+'</section>';
}
function diffRows(result) {
  return result.rows.length ? '<table><thead><tr><th>状态</th><th>图层</th><th>变化</th></tr></thead><tbody>'+result.rows.map(r=>'<tr class="'+r.status+'"><td>'+labelStatus[r.status]+'</td><td>'+esc(r.path)+'</td><td>'+esc(r.fields.join("、"))+'</td></tr>').join("")+'</tbody></table>' : '<p class="muted">没有已检测到的图层差异。</p>';
}
function layerIcon(kind){
  if(kind==="pixel")return "";
  const icons={group:"▰",artboard:"▣",type:"T",shape:"◇",smartobject:"◈",adjustment:"◐",fill:"◒"};
  return '<span class="kind-icon" title="'+esc(kind)+'">'+esc(icons[kind]||"◈")+'</span>';
}
function layerTable(doc,result,showAll=false,selectedLayer="",highlight=false,solo="") {
  const changes=new Map((result?.rows||[]).map(r=>[r.key,r]));
  const summary=result?'<div class="layer-summary"><span class="layer-count">'+result.rows.length+' 个图层有变化</span>'+solo+'</div>':"";
  const control=result?'<label class="eye-toggle" title="显示全部图层"><input class="show-all" type="checkbox" aria-label="显示全部图层"'+(showAll?" checked":"")+'><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.8"/><path class="eye-slash" d="M4 4l16 16"/></svg></label>':"";
  const diffControl=result?'<label class="highlight-toggle" title="高亮像素差异"><input class="show-diff" type="checkbox" aria-label="高亮像素差异"'+(highlight?" checked":"")+'><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7 17 12 12 17 7 12Z"/><path class="diff-rays" d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg></label>':"";
  const rows=doc.layers.map(l=>{
    const b=l.bounds,change=changes.get(l.key);
    const rowClass=change?(change.status==="modified"?(change.visual?"visual":"property"):change.status):(result?"unchanged":"");
    const detail=change?'<small class="change-detail">'+esc(change.status==="modified"?change.fields.join("、"):labelStatus[change.status])+'</small>':"";
    return '<tr class="'+rowClass+(l.key===selectedLayer?' selected-layer':'')+'"'+(change?' tabindex="0" data-layer="'+esc(l.key)+'"':'')+'><td style="padding-left:'+(8+Math.min(20,l.depth||0)*14)+'px">'+layerIcon(l.kind)+esc(l.name||l.path)+(l.visible?"":" <span class=\"muted\">隐藏</span>")+detail+'</td><td>'+esc(b[2]-b[0])+' × '+esc(b[3]-b[1])+'</td><td>'+Math.round(l.opacity*100/255)+'%</td></tr>';
  }).join("");
  return '<section class="layer-filter"><div class="layer-header"><h3>图层</h3><div class="layer-controls">'+diffControl+control+'</div></div>'+summary+'<table><thead><tr><th>图层</th><th>大小</th><th>透明度</th></tr></thead><tbody>'+rows+'</tbody></table>'+(result&&!doc.layers.some(l=>changes.has(l.key))?'<div class="empty-change">本侧没有变更图层。</div>':"")+'</section>';
}

function metadataTable(result,side){
  if(!result?.metadata?.length)return "";
  return '<section class="metadata-bar"><h3>元数据</h3><table><tbody>'+result.metadata.map(m=>{
    const value=side==="before"?m.before:m.after;
    return '<tr class="'+m.status+'"><td>'+esc(m.label)+'</td><td>'+esc(value??"—")+'</td></tr>';
  }).join("")+'</tbody></table></section>';
}
function artboardButtons(boards,selected){
  if(!boards.length)return "";
  return '<section class="artboard-bar"><h3>画板</h3><div class="artboard-buttons">'+[ {key:"",name:"全部"},...boards].map(b=>'<button type="button" title="'+esc(b.name)+'" data-board="'+esc(b.key)+'" aria-pressed="'+String(b.key===selected)+'">'+esc(b.name)+'</button>').join("")+'</div></section>';
}
function renderSingle(doc,result,showAll=false,selected="",boards=doc.model.artboards||[],side="after",selectedLayer="",soloInfo=null,highlight=null) {
  let model=doc.model, scoped=result;
  if(selected){
    const board=(model.artboards||[]).find(b=>b.key===selected);
    const cached=doc.artboardCache?.get(selected);
    const layers=model.layers.filter(l=>l.artboard===selected);
    const b=board?.bounds||[0,0,0,0];
    model={...model,layers,width:b[2]-b[0],height:b[3]-b[1],preview:cached?.preview||null,previewStatus:!board?"此版本没有该画板":cached?.error||"正在渲染画板预览…"};
    if(result)scoped={...result,rows:result.rows.filter(r=>r.artboardBefore===selected||r.artboardAfter===selected)};
  }
  let solo="";
  if(selectedLayer){
    const layer=doc.model.layers.find(l=>l.key===selectedLayer);
    const cached=doc.layerCache?.get(selectedLayer);
    const board=layer&&(doc.model.artboards||[]).find(b=>b.key===layer.artboard);
    const b=board?.bounds||[0,0,doc.model.width,doc.model.height];
    const w=layer?(cached?.width||b[2]-b[0]):soloInfo?.width||model.width;
    const h=layer?(cached?.height||b[3]-b[1]):soloInfo?.height||model.height;
    model={...model,width:w,height:h,preview:cached?.preview||null,previewStatus:!layer?"此版本没有该图层":cached?.error||"正在渲染图层预览…",soloFrame:true};
    const soloName=layer?.name||soloInfo?.name||"图层";
    solo='<span class="solo-header"><span class="solo-name" title="'+esc(soloName)+'">独显：'+esc(soloName)+'</span><button type="button" data-clear-layer title="退出图层独显" aria-label="退出图层独显">×</button></span>';
  }
  model={...model,highlight};
  return contentPage('<h2>'+esc(doc.title)+'</h2>'+preview(model)+metadataTable(result,side)+artboardButtons(boards,selected)+warnings(model)+layerTable(model,scoped,showAll,selectedLayer,!!highlight?.enabled,solo),true);
}
function renderPair(before,after) {
  const result=compare(before,after);
  return contentPage('<h2>PSD 版本差异</h2>'+summary(result)+'<div class="pair"><section><h3>旧版</h3>'+preview(before)+warnings(before)+'</section><section><h3>新版</h3>'+preview(after)+warnings(after)+'</section></div><h3>图层差异</h3>'+diffRows(result));
}
class Provider {
  constructor(context,log){this.context=context;this.log=log;this.docs=new Map();this.panels=new Map();}
  async model(uri,token,missing=false){
    try {
      const bytes=await vscode.workspace.fs.readFile(uri);
      if(bytes.byteLength===0 && missing)return EMPTY;
      const setting=vscode.workspace.getConfiguration("psdDiff",uri).get("pythonPath");
      return await parseBytes(bytes,this.context.extensionPath,setting,token);
    } catch(e) {
      if(missing && (e.code==="FileNotFound"||e.code==="ENOENT"))return EMPTY;
      throw e;
    }
  }
  async openCustomDocument(uri,openContext,token){
    const title=path.posix.basename(uri.path)+(uri.scheme==="git"?"（Git 版本）":"");
    let model,error;
    try {model=await this.model(uri,token,true);}
    catch(e){error=String(e.message||e);}
    const key=uri.toString();
    const doc={uri,title,model,error,artboardCache:new Map(Object.entries(model?.artboardCrops||{})),layerCache:new Map(),layerQueue:new Set(),layerPrepared:new Set(),dispose:()=>{
      doc.disposed=true;
      for(const panel of this.panels.get(key)||[])this.releaseHighlight(panel);
      clearTimeout(doc.refreshTimer);
      doc.refreshSource?.cancel();
      doc.artboardSource?.cancel();
      doc.layerSource?.cancel();doc.layerQueue.clear();doc.layerCache.clear();doc.layerPrepared.clear();doc.artboardCache.clear();doc.model=undefined;
      doc.watcher?.dispose();
      this.docs.delete(key);
      this.panels.delete(key);
    }};
    if(uri.scheme==="file"){
      const pattern=new vscode.RelativePattern(vscode.Uri.file(path.dirname(uri.fsPath)),path.basename(uri.fsPath));
      doc.watcher=vscode.workspace.createFileSystemWatcher(pattern);
      const onChange=()=>this.scheduleRefresh(doc);
      doc.watcher.onDidChange(onChange);
      doc.watcher.onDidCreate(onChange);
      doc.watcher.onDidDelete(onChange);
    }
    this.docs.set(key,doc);
    this.log.appendLine(JSON.stringify({event:"document",scheme:uri.scheme,file:path.posix.basename(uri.path),layers:model?.layers.length,error}));
    return doc;
  }
  scheduleRefresh(doc) {
    if(doc.disposed)return;
    const revision=(doc.refreshRevision||0)+1;
    doc.refreshRevision=revision;
    clearTimeout(doc.refreshTimer);
    doc.refreshSource?.cancel();
    for(const panel of this.panels.get(doc.uri.toString())||[])this.invalidateHighlight(panel.psdHighlightPair);
    doc.artboardSource?.cancel();doc.layerSource?.cancel();doc.layerQueue.clear();doc.refreshing=true;
    doc.refreshTimer=setTimeout(()=>{
      // Serial queue: await cancellation and process cleanup before starting the replacement.
      const pending=doc.refreshTask||Promise.resolve();
      doc.refreshTask=pending.catch(()=>{}).then(()=>{
        if(doc.disposed||doc.refreshRevision!==revision)return;
        const source=new vscode.CancellationTokenSource();
        doc.refreshSource=source;
        return this.refresh(doc,revision,source.token).finally(()=>{
          if(doc.refreshSource===source)doc.refreshSource=undefined;
          doc.refreshing=false;this.pumpLayers(doc);
          for(const p of this.panels.get(doc.uri.toString())||[])if(p.psdHighlight)this.ensureHighlight(p);
          source.dispose();
        });
      }).catch(e=>this.log.appendLine(String(e.message||e)));
    },350);
  }
  async refresh(doc,revision,token) {
    const valid=()=>!doc.disposed&&!token.isCancellationRequested&&doc.refreshRevision===revision;
    // Photoshop may save via a temporary file and rename, or write in stages.
    // Retry transient parse errors, and never publish an obsolete parse.
    for(let attempt=0;attempt<5 && valid();attempt++){
      try{
        const model=await this.model(doc.uri,token,false);
        if(!valid())return;
        doc.model=model;doc.error=undefined;doc.artboardCache=new Map(Object.entries(model.artboardCrops||{}));doc.layerCache.clear();doc.layerPrepared.clear();doc.layerQueue.clear();
        for(const panel of this.panels.get(doc.uri.toString())||[]){panel.psdSignature=undefined;this.paint(doc,panel);}
        this.updateVisibleDiff();
        this.log.appendLine(JSON.stringify({event:"refresh",file:path.basename(doc.uri.fsPath),layers:model.layers.length}));
        return;
      }catch(e){
        if(!valid())return;
        if(attempt===4){
          doc.error=String(e.message||e);
          for(const panel of this.panels.get(doc.uri.toString())||[])panel.webview.html=contentPage('<p class="error">'+esc(doc.error)+'</p>');
          return;
        }
        await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
      }
    }
  }
  resolveCustomEditor(doc,panel){
    const key=doc.uri.toString();
    const views=this.panels.get(key)||new Set();
    views.add(panel);this.panels.set(key,views);
    panel.webview.options={enableScripts:true,localResourceRoots:[]};
    panel.psdShowAll=false;panel.psdHighlight=false;panel.psdBoard="";panel.psdLayer="";panel.psdDoc=doc;
    panel.webview.onDidReceiveMessage(message=>{
      if(message?.type==="artboard")this.setArtboard(panel,message.value);
      else if(message?.type==="layer")this.setLayer(panel,message.value);
      else if(message?.type==="showDiff")this.setHighlight(panel,message.value);
      else this.setShowAll(panel,message);
    });
    this.paint(doc,panel);
    this.log.appendLine(JSON.stringify({event:"preview",scheme:doc.uri.scheme,file:path.posix.basename(doc.uri.path)}));
    panel.onDidDispose(()=>{this.releaseHighlight(panel);for(const peer of panel.psdPeers||[])if(peer!==panel)peer.psdPeers=undefined;panel.psdPeers=undefined;panel.psdDoc=undefined;panel.psdResult=undefined;panel.psdBoardChoices=undefined;panel.psdSoloInfo=undefined;views.delete(panel);if(!views.size)this.panels.delete(key);});
    panel.onDidChangeViewState(()=>this.updateVisibleDiff());
    this.updateVisibleDiff();
  }

  paint(doc,panel){
    if(doc.error){panel.webview.html=contentPage('<p class="error">'+esc(doc.error)+'</p>');return;}
    const boards=panel.psdBoardChoices||doc.model.artboards||[];
    if(panel.psdBoard&&!boards.some(b=>b.key===panel.psdBoard))panel.psdBoard="";
    panel.webview.html=renderSingle(doc,panel.psdResult,panel.psdShowAll,panel.psdBoard,boards,panel.psdSide,panel.psdLayer,panel.psdSoloInfo,this.highlightView(panel));
    if(panel.psdLayer)this.queueLayerPreviews(doc,[panel.psdLayer],true);
    else if(panel.psdBoard)this.ensureArtboard(doc,panel.psdBoard);
    if(panel.psdHighlight)this.ensureHighlight(panel);
  }
  setArtboard(panel,key){
    if(typeof key!=="string"||(key&&!(panel.psdBoardChoices||panel.psdDoc.model.artboards||[]).some(b=>b.key===key)))return;
    for(const peer of panel.psdPeers||[panel]){
      peer.psdBoard=key;peer.psdLayer="";peer.psdSoloInfo=undefined;
      peer.psdBoardChangedAt=Date.now();
      if(peer.psdDoc.artboardPending!==key)peer.psdDoc.artboardSource?.cancel();
      this.paint(peer.psdDoc,peer);
    }
  }
  ensureArtboard(doc,key){
    if(doc.disposed||doc.artboardCache.has(key)||doc.artboardPending===key||!(doc.model.artboards||[]).some(b=>b.key===key))return;
    doc.artboardSource?.cancel();
    const source=new vscode.CancellationTokenSource();
    doc.artboardSource=source;doc.artboardPending=key;
    const model=doc.model;
    const pending=doc.refreshTask||Promise.resolve();
    doc.refreshTask=pending.catch(()=>{}).then(async()=>{
      if(doc.disposed||source.token.isCancellationRequested||doc.model!==model)return;
      try{
        const bytes=await vscode.workspace.fs.readFile(doc.uri);
        const setting=vscode.workspace.getConfiguration("psdDiff",doc.uri).get("pythonPath");
        const preview=await parseBytes(bytes,this.context.extensionPath,setting,source.token,key);
        if(!doc.disposed&&!source.token.isCancellationRequested&&doc.model===model)doc.artboardCache.set(key,preview);
      }catch(e){if(!source.token.isCancellationRequested&&doc.model===model)doc.artboardCache.set(key,{error:"无法渲染画板："+String(e.message||e)});}
    }).finally(()=>{
      if(doc.artboardSource===source){
        doc.artboardSource=undefined;doc.artboardPending=undefined;
        if(!doc.disposed&&!source.token.isCancellationRequested)for(const p of this.panels.get(doc.uri.toString())||[])if(p.psdBoard===key)this.paint(doc,p);
      }
      source.dispose();
    });
  }

  setLayer(panel,key){
    if(typeof key!=="string"||(key&&!panel.psdResult?.rows.some(r=>r.key===key)))return;
    if(key===panel.psdLayer)key="";
    const peers=panel.psdPeers||[panel];
    let chosen;
    if(key){
      const source=peers.find(p=>p.psdDoc.model.layers.some(l=>l.key===key));
      const layer=source?.psdDoc.model.layers.find(l=>l.key===key);
      const board=source?.psdDoc.model.artboards?.find(b=>b.key===layer?.artboard);
      const b=board?.bounds||[0,0,source?.psdDoc.model.width||0,source?.psdDoc.model.height||0];
      chosen={name:layer?.name||"图层",board:board?.key||"",width:b[2]-b[0],height:b[3]-b[1]};
    }
    for(const peer of peers){
      peer.psdLayer=key;peer.psdSoloInfo=chosen;
      if(chosen?.board)peer.psdBoard=chosen.board;
      this.paint(peer.psdDoc,peer);
    }
  }
  queueLayerPreviews(doc,keys,priority=false){
    if(doc.disposed||!doc.model)return;
    const known=new Set(doc.model.layers.map(l=>l.key));
    for(const key of keys){
      if(!known.has(key)||doc.layerCache.has(key)||doc.layerBatch?.includes(key)||(!priority&&doc.layerPrepared.has(key)))continue;
      if(priority){doc.layerQueue.delete(key);doc.layerQueue=new Set([key,...doc.layerQueue]);}
      else doc.layerQueue.add(key);
    }
    this.pumpLayers(doc);
  }
  pumpLayers(doc){
    if(doc.disposed||doc.refreshing||doc.layerSource||!doc.layerQueue.size)return;
    const keys=[...doc.layerQueue].slice(0,2);
    keys.forEach(k=>doc.layerQueue.delete(k));
    doc.layerBatch=keys;
    const source=new vscode.CancellationTokenSource(),model=doc.model;
    doc.layerSource=source;
    const pending=doc.refreshTask||Promise.resolve();
    doc.refreshTask=pending.catch(()=>{}).then(async()=>{
      if(doc.disposed||source.token.isCancellationRequested||doc.model!==model)return;
      try{
        const bytes=await vscode.workspace.fs.readFile(doc.uri);
        const setting=vscode.workspace.getConfiguration("psdDiff",doc.uri).get("pythonPath");
        const previews=await parseBytes(bytes,this.context.extensionPath,setting,source.token,keys);
        if(!doc.disposed&&!source.token.isCancellationRequested&&doc.model===model){
          for(const key of keys){
            doc.layerPrepared.add(key);
            const value=previews[key]||{error:"未能生成图层预览"};
            // Bound in-memory cache by encoded size; retain the currently selected layer.
            doc.layerCache.set(key,value);
          }
          const active=new Set([...(this.panels.get(doc.uri.toString())||[])].map(p=>p.psdLayer));
          let size=[...doc.layerCache.values()].reduce((n,v)=>n+(v.preview?.length||0),0);
          for(const [key,value] of doc.layerCache){
            if(size<=24*1024*1024)break;
            if(active.has(key))continue;
            doc.layerCache.delete(key);size-=value.preview?.length||0;
          }
        }
      }catch(e){
        if(!doc.disposed&&!source.token.isCancellationRequested&&doc.model===model)for(const key of keys){doc.layerPrepared.add(key);doc.layerCache.set(key,{error:"无法渲染图层："+String(e.message||e)});}
      }
    }).finally(()=>{
      if(doc.layerSource===source){
        doc.layerSource=undefined;doc.layerBatch=undefined;
        if(!doc.disposed&&!source.token.isCancellationRequested){
          for(const p of this.panels.get(doc.uri.toString())||[])if(keys.includes(p.psdLayer))this.paint(doc,p);
        }
      }
      source.dispose();
      this.pumpLayers(doc);
    });
  }
  highlightScope(panel){
    const scope=panel.psdLayer?"layer":panel.psdBoard?"artboard":"document";
    const key=panel.psdLayer||panel.psdBoard||"";
    return {scope,key,cacheKey:JSON.stringify([scope,key])};
  }
  highlightView(panel){
    if(!panel.psdHighlight)return null;
    const pair=panel.psdHighlightPair,side=panel.psdSide||"after";
    const cached=pair?.cache.get(this.highlightScope(panel).cacheKey);
    return {enabled:true,side,image:cached?.[side]||null,status:cached?.error||(cached?"当前预览没有可见像素差异":"正在计算像素差异…")};
  }
  invalidateHighlight(pair){
    if(!pair)return;
    pair.source?.cancel();pair.cache.clear();pair.pending=undefined;
  }
  releaseHighlight(panel){
    const pair=panel.psdHighlightPair;
    if(!pair)return;
    panel.psdHighlightPair=undefined;
    pair.panels.delete(panel);
    if(pair.panels.size<2){
      this.invalidateHighlight(pair);pair.disposed=true;
      for(const other of pair.panels)if(other.psdHighlightPair===pair)other.psdHighlightPair=undefined;
      pair.panels.clear();
    }
  }
  setHighlight(panel,value){
    if(typeof value!=="boolean"||!panel.psdResult)return;
    const peers=panel.psdPeers||[panel],pair=panel.psdHighlightPair;
    for(const peer of peers){peer.psdHighlight=value;peer.psdHighlightChangedAt=Date.now();}
    if(!value){pair?.source?.cancel();if(pair)pair.pending=undefined;}
    for(const peer of peers)if(peer.psdDoc?.model)this.paint(peer.psdDoc,peer);
  }
  ensureHighlight(panel){
    const pair=panel.psdHighlightPair;
    if(!pair||pair.disposed||!panel.psdHighlight||pair.a.refreshing||pair.b.refreshing)return;
    const {scope,key,cacheKey}=this.highlightScope(panel);
    if(pair.cache.has(cacheKey)||pair.pending===cacheKey)return;
    pair.source?.cancel();
    const source=new vscode.CancellationTokenSource();
    pair.source=source;pair.pending=cacheKey;
    const am=pair.a.model,bm=pair.b.model;
    const valid=()=>!pair.disposed&&!source.token.isCancellationRequested&&pair.a.model===am&&pair.b.model===bm;
    const oldTask=pair.task||Promise.resolve();
    pair.task=oldTask.catch(()=>{}).then(async()=>{
      if(!valid())return;
      try{
        const read=d=>d.model===EMPTY?Promise.resolve(Buffer.alloc(0)):vscode.workspace.fs.readFile(d.uri);
        const [a,b]=await Promise.all([read(pair.a),read(pair.b)]);
        if(!valid())return;
        const setting=vscode.workspace.getConfiguration("psdDiff",pair.b.uri).get("pythonPath");
        const value=await parseHighlight(a,b,this.context.extensionPath,setting,source.token,scope,key);
        if(!valid())return;
        pair.cache.set(cacheKey,value);
        let size=[...pair.cache.values()].reduce((n,v)=>n+(v.before?.length||0)+(v.after?.length||0),0);
        for(const [k,v] of pair.cache){
          if(size<=16*1024*1024&&pair.cache.size<=8)break;
          if(k===cacheKey)continue;
          pair.cache.delete(k);size-=(v.before?.length||0)+(v.after?.length||0);
        }
      }catch(e){if(valid())pair.cache.set(cacheKey,{error:"无法高亮像素差异："+String(e.message||e)});}
    }).finally(()=>{
      if(pair.source===source){
        pair.source=undefined;pair.pending=undefined;
        if(valid())for(const p of pair.panels)if(p.psdHighlight&&p.psdDoc?.model&&this.highlightScope(p).cacheKey===cacheKey)this.paint(p.psdDoc,p);
      }
      source.dispose();
    });
  }
  setShowAll(panel,message){
    if(message?.type!=="showAll"||typeof message.value!=="boolean")return;
    for(const peer of panel.psdPeers||[panel]){
      peer.psdShowAll=message.value;
      peer.psdShowAllChangedAt=Date.now();
      if(peer!==panel)peer.webview.postMessage({type:"showAll",value:message.value});
    }
  }
  updateVisibleDiff(){
    const pair=(a,b)=>{
      if(!a?.model||!b?.model||a.error||b.error)return;
      const result=compare(a.model,b.model);
      const signature=a.model.fileHash+":"+b.model.fileHash;
      const boards=[...new Map([...(a.model.artboards||[]),...(b.model.artboards||[])].map(x=>[x.key,x])).values()];
      const peers=[...(this.panels.get(a.uri.toString())||[]),...(this.panels.get(b.uri.toString())||[])].filter(p=>p.visible);
      if(peers.length===2){
        const existing=peers.map(p=>p.psdHighlightPair).find(h=>h&&!h.disposed&&h.a===a&&h.b===b&&h.signature===signature);
        const highlightPair=existing||{a,b,signature,cache:new Map(),panels:new Set()};
        const latestHighlight=peers.reduce((x,y)=>(y.psdHighlightChangedAt||0)>(x.psdHighlightChangedAt||0)?y:x);
        for(const peer of peers){
          if(peer.psdHighlightPair!==highlightPair){peer.psdSignature=undefined;this.releaseHighlight(peer);peer.psdHighlightPair=highlightPair;highlightPair.panels.add(peer);}
          peer.psdHighlight=!!latestHighlight.psdHighlight;peer.psdHighlightChangedAt=latestHighlight.psdHighlightChangedAt||0;
        }
        const latest=peers.reduce((x,y)=>(y.psdShowAllChangedAt||0)>(x.psdShowAllChangedAt||0)?y:x);
        const latestBoard=peers.reduce((x,y)=>(y.psdBoardChangedAt||0)>(x.psdBoardChangedAt||0)?y:x);
        for(const peer of peers){peer.psdPeers=peers;peer.psdShowAll=!!latest.psdShowAll;peer.psdShowAllChangedAt=latest.psdShowAllChangedAt||0;peer.psdBoard=latestBoard.psdBoard||"";peer.psdBoardChangedAt=latestBoard.psdBoardChangedAt||0;}
      }
      for(const d of [a,b]){
        for(const panel of this.panels.get(d.uri.toString())||[]){
          if(panel.psdSignature===signature)continue;
          panel.psdSignature=signature;panel.psdResult=result;panel.psdBoardChoices=boards;panel.psdSide=d===a?"before":"after";
          this.paint(d,panel);
        }
        this.queueLayerPreviews(d,result.rows.map(r=>r.key));
      }
    };
    for(const group of vscode.window.tabGroups.all){
      const input=group.activeTab?.input;
      if(input?.original&&input?.modified&&isPsd(input.original)&&isPsd(input.modified)){
        pair(this.docs.get(input.original.toString()),this.docs.get(input.modified.toString()));
      }
    }
    // Stable VS Code custom-editor diff tabs may have no exposed original/modified fields.
    // Pair visible views only when there is exactly one old and one new URI for the same path.
    const groups=new Map();
    for(const d of this.docs.values()){
      if(![...(this.panels.get(d.uri.toString())||[])].some(p=>p.visible))continue;
      const key=d.uri.path.toLowerCase();
      const values=groups.get(key)||[];
      values.push(d);groups.set(key,values);
    }
    for(const values of groups.values()){
      if(values.length!==2)continue;
      const file=values.find(d=>d.uri.scheme==="file"),git=values.find(d=>d.uri.scheme==="git");
      if(file&&git){pair(git,file);continue;}
      if(values.every(d=>d.uri.scheme==="git")){
        const ref=d=>{try{return JSON.parse(d.uri.query).ref;}catch{return undefined;}};
        const head=values.find(d=>ref(d)==="HEAD"),index=values.find(d=>ref(d)==="");
        if(head&&index)pair(head,index);
      }
    }
  }
}
async function activate(context){
  const log=vscode.window.createOutputChannel("PSD Diff");
  const provider=new Provider(context,log);
  context.subscriptions.push(log,vscode.window.registerCustomEditorProvider(VIEW,provider,{supportsMultipleEditorsPerDocument:true}));
  context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs(()=>provider.updateVisibleDiff()));
  context.subscriptions.push(vscode.commands.registerCommand("psdDiff.compareChanges",async resource=>{
    try{
      const uri=resource instanceof vscode.Uri?resource:resource?.resourceUri||vscode.window.activeTextEditor?.document.uri;
      if(!isPsd(uri)){vscode.window.showWarningMessage("请在资源管理器或 Git 变更列表中选择 PSD 文件。");return;}
      const extension=vscode.extensions.getExtension("vscode.git");
      if(!extension)throw new Error("VS Code 内置 Git 扩展不可用。");
      const api=(extension.isActive?extension.exports:await extension.activate()).getAPI(1);
      const repository=api.getRepository(uri);
      if(!repository)throw new Error("此 PSD 不属于已打开的 Git 仓库。");
      const inIndex=repository.state.indexChanges.some(c=>c.uri.fsPath===uri.fsPath);
      const inWork=repository.state.workingTreeChanges.some(c=>c.uri.fsPath===uri.fsPath)||repository.state.untrackedChanges?.some(c=>c.uri.fsPath===uri.fsPath);
      let staged=inIndex&&!inWork;
      if(inIndex&&inWork){
        const choice=await vscode.window.showQuickPick([{label:"工作区与暂存区",staged:false},{label:"暂存区与 HEAD",staged:true}],{placeHolder:"这个文件同时有暂存和未暂存的改动"});
        if(!choice)return;staged=choice.staged;
      }
      const original=api.toGitUri(uri,staged||!inIndex?"HEAD":"");
      const modified=staged?api.toGitUri(uri,""):uri;
      const panel=vscode.window.createWebviewPanel("psdDiff.report",path.basename(uri.fsPath)+" — PSD 差异",vscode.ViewColumn.Active,{enableScripts:false,localResourceRoots:[]});
      panel.webview.html=contentPage("<p>正在分析两个版本…</p>");
      const [a,b]=await Promise.all([provider.model(original,undefined,true),provider.model(modified,undefined,true)]);
      panel.webview.html=renderPair(a,b);
    }catch(e){vscode.window.showErrorMessage("PSD Diff："+String(e.message||e));}
  }));
  return {provider};
}
function deactivate(){}
module.exports={activate,deactivate};
