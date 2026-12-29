"use strict";
const vscode = require("vscode");
const path = require("node:path");
const {parseBytes} = require("./backend");
const {compare} = require("./compare");
const VIEW = "psdDiff.viewer";
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const labelStatus = {added:"新增",removed:"删除",modified:"修改"};
const EMPTY = {width:0,height:0,depth:0,mode:"—",fileHash:"empty",compositeHash:null,preview:null,layers:[],warnings:[]};
const isPsd = uri => /\.(psd|psb)$/i.test(uri?.path || "");
function contentPage(body) {
  return '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\';"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
  'body{font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:16px}' +
  '.preview{min-height:126px;display:flex;align-items:center;justify-content:center;background-color:#777;background-image:conic-gradient(#999 25%,#777 0 50%,#999 0 75%,#777 0);background-size:20px 20px;border:1px solid var(--vscode-panel-border);padding:12px}' +
  '.preview img{max-width:100%;max-height:480px;height:auto;object-fit:contain}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.pair h3{margin:0 0 8px}.details{color:var(--vscode-descriptionForeground);font-size:12px;margin:8px 0}.warn{color:var(--vscode-editorWarning-foreground)}' +
  'h2,h3{font-weight:500}h2{margin:0 0 8px}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:7px 8px;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}' +
  'thead{color:var(--vscode-descriptionForeground)}.added{background:var(--vscode-diffEditor-insertedLineBackground);color:var(--vscode-gitDecoration-addedResourceForeground)}.removed{background:var(--vscode-diffEditor-removedLineBackground);color:var(--vscode-gitDecoration-deletedResourceForeground)}.modified{color:var(--vscode-gitDecoration-modifiedResourceForeground)}.muted{color:var(--vscode-descriptionForeground)}.notice{padding:10px;border:1px solid var(--vscode-panel-border);margin:12px 0}.error{color:var(--vscode-errorForeground)}' +
  '</style></head><body>'+body+'</body></html>';
}
function preview(doc) {
  const img = doc.preview && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(doc.preview) ? '<img alt="PSD 合成图" src="'+doc.preview+'">' : '<span>未保存合成预览</span>';
  return '<div class="preview">'+img+'</div><div class="details">'+esc(doc.width)+' × '+esc(doc.height)+' · '+esc(doc.depth)+' bit · '+esc(doc.mode)+' · '+doc.layers.length+' 个图层</div>';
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
function layerTable(doc) {
  return '<table><thead><tr><th>图层</th><th>类型</th><th>大小</th><th>透明度</th></tr></thead><tbody>'+doc.layers.map(l=>{
    const b=l.bounds;
    return '<tr><td style="padding-left:'+(8+Math.min(20,l.depth||0)*14)+'px">'+esc(l.name||l.path)+(l.visible?"":" <span class=\"muted\">隐藏</span>")+'</td><td>'+esc(l.kind)+'</td><td>'+esc(b[2]-b[0])+' × '+esc(b[3]-b[1])+'</td><td>'+Math.round(l.opacity*100/255)+'%</td></tr>';
  }).join("")+'</tbody></table>';
}
function renderSingle(doc,result) {
  return contentPage('<h2>'+esc(doc.title)+'</h2>'+preview(doc.model)+warnings(doc.model)+(result?summary(result)+diffRows(result):"")+'<h3>图层</h3>'+layerTable(doc.model));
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
    const doc={uri,title,model,error,dispose:()=>{
      doc.disposed=true;
      clearTimeout(doc.refreshTimer);
      doc.refreshSource?.cancel();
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
    doc.refreshTimer=setTimeout(()=>{
      // Serial queue: await cancellation and process cleanup before starting the replacement.
      const pending=doc.refreshTask||Promise.resolve();
      doc.refreshTask=pending.catch(()=>{}).then(()=>{
        if(doc.disposed||doc.refreshRevision!==revision)return;
        const source=new vscode.CancellationTokenSource();
        doc.refreshSource=source;
        return this.refresh(doc,revision,source.token).finally(()=>{
          if(doc.refreshSource===source)doc.refreshSource=undefined;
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
        doc.model=model;doc.error=undefined;
        for(const panel of this.panels.get(doc.uri.toString())||[])panel.webview.html=renderSingle(doc);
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
    panel.webview.options={enableScripts:false,localResourceRoots:[]};
    panel.webview.html=doc.error?contentPage('<p class="error">'+esc(doc.error)+'</p>'):renderSingle(doc);
    this.log.appendLine(JSON.stringify({event:"preview",scheme:doc.uri.scheme,file:path.posix.basename(doc.uri.path)}));
    panel.onDidDispose(()=>{views.delete(panel);if(!views.size)this.panels.delete(key);});
    panel.onDidChangeViewState(()=>this.updateVisibleDiff());
    this.updateVisibleDiff();
  }
  updateVisibleDiff(){
    for(const group of vscode.window.tabGroups.all){
      const input=group.activeTab?.input;
      if(!input?.original||!input?.modified||!isPsd(input.original)||!isPsd(input.modified))continue;
      const a=this.docs.get(input.original.toString()), b=this.docs.get(input.modified.toString());
      if(!a?.model||!b?.model)continue;
      const result=compare(a.model,b.model);
      for(const d of [a,b])for(const panel of this.panels.get(d.uri.toString())||[])panel.webview.html=renderSingle(d,result);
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
