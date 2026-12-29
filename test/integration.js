"use strict";
const vscode=require("vscode");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){const value=fn();if(value)return value;await pause(250);}throw new Error("timed out waiting for condition");}
async function run(){
  const root=vscode.workspace.workspaceFolders[0].uri.fsPath;
  const result={};
  try{
    const ext=vscode.extensions.getExtension("szmsz.psd-diff");
    assert.ok(ext);
    const {provider}=await ext.activate();
    const git=(await vscode.extensions.getExtension("vscode.git").activate()).getAPI(1);
    const repository=await waitFor(()=>git.repositories[0]);
    await repository.status();
    const uri=vscode.Uri.file(path.join(root,"sample.psd"));
    await waitFor(()=>repository.state.workingTreeChanges.some(c=>c.uri.fsPath.toLowerCase()===uri.fsPath.toLowerCase()));
    await vscode.commands.executeCommand("git.openChange",uri);
    await waitFor(()=>[...provider.docs.values()].some(x=>x.uri.scheme==="git")&&[...provider.docs.values()].some(x=>x.uri.scheme==="file"),30000);
    await waitFor(()=>provider.panels.size>=2,15000);
    const entries=[...provider.docs.values()];
    result.documents=entries.map(d=>({scheme:d.uri.scheme,error:d.error,layers:d.model?.layers.length}));
    result.panels=provider.panels.size;
    await waitFor(()=>[...provider.panels.values()].every(panels=>[...panels].every(p=>p.webview.html.includes('class="show-all"')&&p.webview.html.includes('class="visual"'))),15000);
    result.filterAndColors=true;
    const workPanel=[...provider.panels.get(uri.toString())][0];
    assert.ok(workPanel.webview.html.includes('class="eye-toggle"'));
    assert.ok(workPanel.webview.html.includes("script-src"));
    const oldPanel=[...provider.panels.values()].flatMap(v=>[...v]).find(p=>p!==workPanel);
    assert.ok(oldPanel);
    provider.setShowAll(workPanel,{type:"showAll",value:true});
    assert.equal(oldPanel.psdShowAll,true);
    provider.setShowAll(oldPanel,{type:"showAll",value:false});
    assert.equal(workPanel.psdShowAll,false);
    provider.setShowAll(workPanel,{type:"showAll",value:true});
    result.eyeSync=true;
    assert.ok([workPanel,oldPanel].every(p=>p.webview.html.includes('class="show-diff"')&&!p.webview.html.includes('class="pixel-highlight"')));
    const warmPair=workPanel.psdHighlightPair;
    await waitFor(()=>warmPair.scopes.size>1&&warmPair.completed.size===warmPair.scopes.size,45000);
    await waitFor(()=>warmPair.cache.has(JSON.stringify(["document",""]))&&workPanel.psdResult.rows.every(r=>workPanel.psdDoc.layerCache.get(r.key)?.preview),25000);
    assert.ok([workPanel,oldPanel].every(p=>!p.psdHighlight));
    assert.ok(workPanel.webview.html.includes('class="preview-stack" style="width:min(100%,'));
    result.prewarm={documentAndLayers:true,centeredPreview:true};

    provider.setHighlight(workPanel,true);
    assert.equal(oldPanel.psdHighlight,true);
    await waitFor(()=>[workPanel,oldPanel].every(p=>p.webview.html.includes('class="pixel-highlight"')),30000);
    result.pixelHighlight={both:true,sync:true};
    assert.ok([workPanel,oldPanel].every(p=>/class="details"><span class="preview-dimensions">[^<]*<\/span><span class="highlight-note">/.test(p.webview.html)));
    result.pixelHighlight.inlineLegend=true;
    provider.setHighlight(oldPanel,false);
    assert.ok([workPanel,oldPanel].every(p=>!p.psdHighlight&&!p.webview.html.includes('class="pixel-highlight"')));
    provider.setHighlight(oldPanel,true);

    const changed=workPanel.psdResult.rows.find(r=>r.visual).key;
    const initialDocs=[...provider.docs.values()];
    await waitFor(()=>initialDocs.every(d=>d.layerCache.get(changed)?.preview),25000);
    provider.setLayer(workPanel,changed);assert.equal(oldPanel.psdLayer,changed);
    assert.ok([workPanel,oldPanel].every(p=>p.webview.html.includes('class="solo-header"')));
    assert.ok([workPanel,oldPanel].every(p=>/class="layer-summary"><span class="layer-count">[^<]*<\/span><span class="solo-header">/.test(p.webview.html)));
    result.soloInline=true;
    await waitFor(()=>workPanel.psdHighlightPair?.cache.has(provider.highlightScope(workPanel).cacheKey),30000);
    assert.ok(!workPanel.psdHighlightPair.cache.get(provider.highlightScope(workPanel).cacheKey).error);
    result.pixelHighlight.solo=true;

    provider.setLayer(oldPanel,changed);assert.equal(workPanel.psdLayer,"");
    result.solo={prefetch:true,sync:true};
    result.tabs=vscode.window.tabGroups.all.flatMap(g=>g.tabs.map(t=>({label:t.label,type:t.input?.constructor?.name,keys:Object.keys(t.input||{}),viewType:t.input?.viewType})));
    assert.ok(entries.every(d=>d.model?.layers.length && !d.error));
    const work=entries.find(d=>d.uri.scheme==="file"), original=entries.find(d=>d.uri.scheme==="git");
    const hash0=work.model.fileHash, oldHash=original.model.fileHash;
    const data=await fs.readFile(path.join(root,"refresh-source.bin"));
    await fs.writeFile(uri.fsPath,data);
    await waitFor(()=>work.model?.fileHash!==hash0 && work.model?.layers.length===3,20000);
    assert.equal(original.model.fileHash,oldHash);
    await waitFor(()=>workPanel.webview.html.includes('aria-label="显示全部图层" checked'));
    result.eyeStateSurvivesRefresh=true;
    await waitFor(()=>[workPanel,oldPanel].every(p=>p.psdHighlight&&p.webview.html.includes('class="show-diff"')));
    await waitFor(()=>workPanel.psdHighlightPair?.cache.has(provider.highlightScope(workPanel).cacheKey),30000);
    result.pixelHighlight.refresh=true;
    assert.ok([...provider.panels.get(work.uri.toString())].some(p=>p.webview.html.includes("3 个图层")));
    const hash1=work.model.fileHash;
    const bytes=await fs.readFile(path.join(root,"refresh-back.bin"));
    const temp=uri.fsPath+".tmp";
    await fs.writeFile(temp,bytes);await fs.rename(temp,uri.fsPath);
    await waitFor(()=>work.model?.fileHash!==hash1 && work.model?.fileHash===hash0,20000);
    assert.equal(original.model.fileHash,oldHash);
    result.refresh={directWrite:true,atomicReplace:true,oldVersionUnchanged:true};
    const originalModel=provider.model.bind(provider);
    let running=0,peak=0,cancelled=0,started=0;
    // Deliberately slow one refresh to exercise stale work cancellation and close.
    provider.model=async(uri,token,missing)=>{
      if(uri.scheme!=="file"||!token)return originalModel(uri,token,missing);
      started++;running++;peak=Math.max(peak,running);
      try{
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,5000);
          token.onCancellationRequested(()=>{cancelled++;clearTimeout(timer);resolve();});
        });
        if(token.isCancellationRequested)throw Error("cancelled");
        return originalModel(uri,token,missing);
      }finally{running--;}
    };
    provider.scheduleRefresh(work);
    await waitFor(()=>started===1);
    provider.scheduleRefresh(work);
    await waitFor(()=>started===2);
    assert.equal(peak,1);
    assert.equal(cancelled,1);
    const highlightPair=workPanel.psdHighlightPair;
    const tab=vscode.window.tabGroups.all.flatMap(g=>g.tabs).find(t=>t.label.includes("sample.psd"));
    assert.ok(tab);
    await vscode.window.tabGroups.close(tab);
    await waitFor(()=>work.disposed && running===0);
    assert.equal(cancelled,2);
    result.lifecycle={maxConcurrent:peak,cancelledOnNewSave:true,cancelledOnClose:true};
    assert.ok(!highlightPair||highlightPair.disposed&&highlightPair.cache.size===0);
    if(highlightPair?.dir){
      const dir=await highlightPair.dir;
      await highlightPair.cleanup;
      await assert.rejects(fs.stat(dir),{code:"ENOENT"});
      result.prewarm.cacheRemoved=true;
    }
    result.pixelHighlight.released=true;
    assert.equal(work.layerCache.size,0);assert.equal(work.layerQueue.size,0);assert.equal(work.model,undefined);
    provider.model=originalModel;
    const boardUri=vscode.Uri.file(path.join(root,"boards.psd"));
    await vscode.commands.executeCommand("git.openChange",boardUri);
    const boardDocs=await waitFor(()=>{
      const entries=[...provider.docs.values()].filter(d=>d.uri.path.endsWith("/boards.psd")&&d.model?.artboards?.length);
      return entries.length===2?entries:null;
    },25000);
    await waitFor(()=>boardDocs.every(d=>provider.panels.get(d.uri.toString())?.size),15000);
    const boardPanels=boardDocs.map(d=>[...provider.panels.get(d.uri.toString())][0]);
    await waitFor(()=>boardPanels.every(p=>p.psdPeers?.length===2));
    const big=boardDocs[0].model.artboards.find(b=>b.name==="Big").key;
    const boardWarm=boardPanels[0].psdHighlightPair;
    await waitFor(()=>boardWarm.scopes.size>2&&boardWarm.completed.size===boardWarm.scopes.size,75000);
    await waitFor(()=>boardDocs.every(d=>d.artboardCache.get(big)?.preview),25000);
    assert.ok(boardWarm.disk.has(JSON.stringify(["artboard",big])));
    result.prewarm.hiddenArtboard=true;

    provider.setArtboard(boardPanels[0],big);
    assert.ok(boardPanels.every(p=>p.psdBoard===big));
    await waitFor(()=>boardDocs.every(d=>d.artboardCache.get(big)?.preview),40000);
    assert.ok(boardPanels.every(p=>p.webview.html.includes('aria-pressed="true">Big')&&!p.webview.html.includes('>start_btn<')));
    provider.setArtboard(boardPanels[1],"");
    assert.ok(boardPanels.every(p=>p.psdBoard===""));
    provider.setHighlight(boardPanels[0],true);
    provider.setArtboard(boardPanels[0],big);
    await waitFor(()=>boardPanels[0].psdHighlightPair?.cache.has(provider.highlightScope(boardPanels[0]).cacheKey),45000);
    assert.ok(!boardPanels[0].psdHighlightPair.cache.get(provider.highlightScope(boardPanels[0]).cacheKey).error);
    provider.setHighlight(boardPanels[1],false);
    provider.setArtboard(boardPanels[0],"");
    result.artboard={sync:true,preview:true,filter:true,highlight:true};
    assert.ok(boardPanels.every(p=>!p.webview.html.includes('class="metadata-bar"')));
    await fs.writeFile(boardUri.fsPath,await fs.readFile(path.join(root,"refresh-source.bin")));
    await waitFor(()=>boardPanels.every(p=>p.webview.html.includes('class="metadata-bar"')&&p.webview.html.includes("画布尺寸")),20000);
    result.metadata={hiddenWhenEqual:true,changedVisible:true};
    result.ok=true;
  }catch(e){result.ok=false;result.error=String(e.stack||e);}
  finally{await fs.writeFile(path.join(root,"integration-result.json"),JSON.stringify(result,null,2));}
  if(!result.ok)throw Error(result.error);
}
module.exports={run};
