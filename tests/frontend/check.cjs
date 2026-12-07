const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require('playwright');
const {startPreview}=require('../../scripts/preview-card.cjs');
const engine=process.env.BROWSER||'chromium';
const out=path.join(__dirname,'../../test-results',engine);fs.mkdirSync(out,{recursive:true});

(async()=>{
 const server=await startPreview(0);
 const url=`http://127.0.0.1:${server.address().port}`;
 const browser=await engines[engine].launch({headless:true,...(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{})});const errors=[],cases=[];
 try{
  const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{Date.now=()=>1796637600000;});
  for(const width of [320,480,700])for(const theme of ['dark','signal','light'])for(const state of ['safe','yellow','red','yellow-empty','red-empty','loading','unavailable','delayed','cached']){
   await page.setViewportSize({width,height:700});await page.goto(`${url}/?fixture=1&state=${state}&theme=${theme}`);await page.waitForFunction(()=>window.ready);
   if(['yellow','red','delayed','cached'].includes(state))await page.waitForFunction(()=>card._phosphor?.isConnected);
   await page.evaluate(async()=>{await Promise.all([...card.shadowRoot.querySelectorAll('img')].map(i=>i.decode().catch(()=>{})));});
   await page.waitForTimeout(50);
   await page.evaluate(()=>{for(const a of card.shadowRoot.getAnimations({subtree:true})){a.pause();a.currentTime=1600;}});
   const geometry=await page.evaluate(()=>({height:card.getBoundingClientRect().height,pageOverflow:document.documentElement.scrollWidth>innerWidth,brokenImages:[...card.shadowRoot.querySelectorAll('img')].filter(i=>!i.complete||!i.naturalWidth).map(i=>i.src),radar:!!card._phosphor?.isConnected,statusImageBox:card.shadowRoot.querySelector('.status-image')?.getBoundingClientRect().toJSON()}));
   assert.equal(geometry.pageOverflow,false,`${state} ${width}: page overflow`);
   assert.equal(geometry.brokenImages.length,0);
   if(geometry.radar)assert.ok(await page.evaluate(()=>{const c=card._phosphor._canvas;return c.getContext('2d').getImageData(0,0,c.width,c.height).data.filter((v,i)=>i%4===3&&v>0).length>20000;}),'Radar canvas is blank');
   if(state==='red'||state==='red-empty')assert.equal(await page.locator('h2').textContent(),'ЧЕРВОНИЙ РІВЕНЬ');
   if(state==='yellow-empty')assert.ok(await page.locator('feColorMatrix').count());
   const texts=await page.evaluate(()=>[...card.shadowRoot.querySelectorAll('*')].filter(e=>!['STYLE','HA-ICON'].includes(e.tagName)&&!e.children.length&&e.textContent.trim()&&e.getClientRects().length&&getComputedStyle(e).display!=='none').map(e=>{
    const s=getComputedStyle(e),r=document.createRange();r.selectNodeContents(e);const b=r.getBoundingClientRect();
    // Inline elements have no client box in Firefox; use their rendered text bounds.
    let overflow=(e.clientWidth>0&&e.scrollWidth>e.clientWidth+1)||b.left < -1||b.right > innerWidth+1;
    for(let parent=e.parentElement;parent;parent=parent.parentElement){
     const ps=getComputedStyle(parent),pb=parent.getBoundingClientRect();
     if(['hidden','clip','auto','scroll'].includes(ps.overflowX)&&(b.left<pb.left-1||b.right>pb.right+1))overflow=true;
    }
    e.dataset.auditText='1';return{selector:e.className||e.tagName,text:e.textContent,color:s.color,fontSize:parseFloat(s.fontSize),fontWeight:parseInt(s.fontWeight)||400,textBox:{x:b.x,y:b.y,width:b.width,height:b.height},overflow};
   }));
   const id=`${state}-${width}-${theme}`;await page.screenshot({path:path.join(out,id+'.png')});
   await page.evaluate(()=>{for(const e of card.shadowRoot.querySelectorAll('[data-audit-text]')){e.style.color='transparent';e.style.textShadow='none';}});
   await page.screenshot({path:path.join(out,id+'-background.png')});cases.push({id,state,width,theme,texts,...geometry});
  }
  // Legacy defaults and explicit classic must render exactly as the published version.
  const regression=[];
  for(const theme of ['dark','signal','light'])for(const state of ['safe','yellow','red']){
   await page.setViewportSize({width:480,height:700});const buffers=[];
   const dom=[];for(const baseline of [1,0]){
    await page.goto(`${url}/?fixture=1&state=${state}&theme=${theme}&radar=classic&baseline=${baseline}`);await page.waitForFunction(()=>window.ready);
    await page.evaluate(async()=>{await Promise.all([...card.shadowRoot.querySelectorAll('img')].map(i=>i.decode().catch(()=>{})));for(const a of card.shadowRoot.getAnimations({subtree:true})){a.pause();a.currentTime=2000;}});
    await page.waitForTimeout(50);
    dom.push((await page.evaluate(()=>card.shadowRoot.innerHTML)).replace(/\?v=[\w.-]+/g,'?v=VERSION'));const buffer=await page.screenshot();buffers.push(buffer);fs.writeFileSync(path.join(out,`classic-${theme}-${state}-${baseline}.png`),buffer);
   }
   assert.equal(dom[0],dom[1],`Legacy DOM changed: ${state}/${theme}`);regression.push({state,theme,equal:buffers[0].equals(buffers[1]),domEqual:dom[0]===dom[1]});
  }
  await page.goto(`${url}/?fixture=1&state=red&theme=dark`);await page.waitForFunction(()=>card._phosphor?.isConnected);
  const motion=await page.evaluate(async()=>{
   const scope=card._phosphor,sweep=scope._sweep;const start=sweep.currentTime;
   card._render();await new Promise(r=>setTimeout(r,100));
   const preserved=card._phosphor===scope&&scope._sweep===sweep&&sweep.currentTime>=start;
   const initialPoints=[...scope._tracks.values()].map(p=>p.length);
   card._snapshot.targets[0].distance_km-=2;card._render();await new Promise(r=>setTimeout(r,50));
   const updatedPoints=[...scope._tracks.values()].map(p=>p.length);
   return{preserved,initialPoints,updatedPoints};
  });assert.equal(motion.preserved,true);
  await page.locator('.phosphor-pause').click();assert.equal(await page.evaluate(()=>card._phosphor._sweep.playState),'paused');
  await page.locator('.phosphor-pause').click();await page.waitForTimeout(50);assert.equal(await page.evaluate(()=>card._phosphor._sweep.playState),'running');
  await page.evaluate(()=>{card.style.marginTop='1200px';});await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>card._phosphor._sweep.playState),'paused');
  await page.evaluate(()=>{card.style.marginTop='0';});await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>card._phosphor._sweep.playState),'running');
  await page.evaluate(()=>{card._snapshot.dynamic_position=true;card._snapshot.targets[0].distance_km-=2;card._render();});await page.waitForTimeout(50);assert.ok(await page.evaluate(()=>[...card._phosphor._tracks.values()].every(p=>p.length<=1)));
  await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(50);assert.equal(await page.evaluate(()=>card._phosphor._sweep.playState),'paused');
  await page.evaluate(()=>{card._hass.themes.darkMode=false;card.setConfig({...card._config,radar_style:'classic'});});assert.equal(await page.locator('air-threat-phosphor-scope').count(),0);
  await page.evaluate(()=>{const editor=card.constructor.getConfigElement();editor.setConfig({});document.body.append(editor);window.editor=editor;});
  assert.equal(await page.locator('#radar-style').inputValue(),'classic');await page.locator('#radar-style').selectOption('phosphor');assert.equal(await page.evaluate(()=>editor._config.radar_style),'phosphor');
  for(const width of [320,480,700])for(const theme of ['dark','signal','light'])for(const lang of ['uk','en']){
   await page.setViewportSize({width,height:700});await page.goto(`${url}/?fixture=1&state=yellow&theme=${theme}&density=compact&lang=${lang}`);await page.waitForFunction(()=>card._phosphor?.isConnected);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:path.join(out,`compact-${lang}-${width}-${theme}.png`)});
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'render-results.json'),JSON.stringify({cases,errors,regression,motion},null,2));console.log(JSON.stringify({cases:cases.length,compactCases:18,errors,classicExactMatches:regression.filter(r=>r.equal).length,classicDomMatches:regression.filter(r=>r.domEqual).length,motion},null,2));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
