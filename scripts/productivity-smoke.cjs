// Real Electron renderer and disposable local data. No personal lists or audio changes.
const {app,BrowserWindow,Notification,shell}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),output=path.join(root,'.verification');fs.mkdirSync(output,{recursive:true});
const reuse=process.argv.find(a=>a.startsWith('--profile='))?.slice(10);
const profile=reuse?path.resolve(reuse):fs.mkdtempSync(path.join(output,'productivity-'));
if(!profile.toLowerCase().startsWith(output.toLowerCase()+path.sep))throw Error('Only verification profiles are allowed');
const label=process.argv.find(a=>a.startsWith('--label='))?.slice(8)||'productivity';
app.setPath('userData',profile);app.setAppPath(root);app.setLoginItemSettings=()=>{throw Error('No startup changes allowed');};
Notification.prototype.show=()=>{};
const opened=[];shell.openExternal=async url=>{opened.push(url);};
if(!reuse) {
 fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({firstRunComplete:true,firstRunRelease:'tour-v2',openAtLogin:false,heyCortana:false,isMovable:!process.argv.includes('--classic'),ttsEngine:'system'}));
 fs.writeFileSync(path.join(profile,'notebook.json'),JSON.stringify({notes:'Legacy note',introduced:true,todos:[{id:'legacy',text:'Legacy task',done:false}],profile:{name:'',home:'',work:'',weatherCity:''}}));
}
require('../main.js');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const checks=[],errors=[];
app.whenReady().then(async()=>{
 try {
  let win;for(let i=0;i<100&&!win;i++){win=BrowserWindow.getAllWindows()[0];if(!win)await delay(100);}
  if(!win)throw Error('No window');
  win.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
  await delay(5500);
  const js=code=>win.webContents.executeJavaScript('(async()=>{'+code+'})()');
  await js("window.spoken=[];speak=(text,done)=>{spoken.push(text);done?.();};Audio.prototype.play=()=>Promise.resolve();");
  const run=async(name,code)=>{
    try{const result=await js(code);checks.push({name,passed:result===true||result?.passed===true,detail:result});}
    catch(error){checks.push({name,passed:false,error:error.message});}
    console.log(checks.at(-1).passed?'PASS':'FAIL',name,checks.at(-1).passed?'':JSON.stringify(checks.at(-1)));
  };
  if(reuse) {
   await run('Lists, nickname and two timers survive process restart',"const saved=await ipcRenderer.invoke('get-notebook'),timers=await ipcRenderer.invoke('get-timers');return saved.notes==='Legacy note'&&saved.todos[0].id==='legacy'&&saved.profile.name==='Bluey'&&saved.lists[0].name==='Shopping'&&timers.length===2&&timers.every(t=>t.remaining>0);");
   await run('Collections and their saved links survive process restart',"const saved=(await ipcRenderer.invoke('get-notebook')).collections;return {passed:saved?.length===2&&saved[0].name==='Recipes'&&saved[0].items.some(item=>item.url==='https://example.com/pie'&&item.note==='Sunday lunch')&&saved[1].category==='places',saved};");
   await run('Recurring reminder survives restart',"return (await ipcRenderer.invoke('get-reminders')).some(r=>r.text==='Stretch'&&r.recurrence==='weekly');");
   await run('Restored timers remain independently cancellable',"const timers=await ipcRenderer.invoke('get-timers');await ipcRenderer.invoke('cancel-timer',timers[0].id);return (await ipcRenderer.invoke('get-timers')).length===1;");
  }else {
   await run('Renderer has no Node access; bridge rejects arbitrary operations and traversal',"let rejected=0;try{await ipcRenderer.invoke('arbitrary-shell');}catch{rejected++;}try{await cortana.decodeAnimation('../speech.ps1');}catch{rejected++;}return typeof require==='undefined'&&typeof process==='undefined'&&typeof cortana.invoke==='undefined'&&typeof cortana.send==='undefined'&&rejected===2&&await ipcRenderer.invoke('release-tts-file','C:/Windows/win.ini')===false;");
   await run('Named list creation preserves old Tasks and notes',"await handleListCommand('create a Shopping list');await handleListCommand('add Fresh Milk to my shopping list');const data=await ipcRenderer.invoke('get-notebook');return data.todos[0].id==='legacy'&&data.notes==='Legacy note'&&data.lists[0].items[0].text==='Fresh Milk';");
   await run('Typing and search-panel Execute update the same local list',"processQuery('add Bread to my shopping list');await new Promise(r=>setTimeout(r,150));const categories=await generateCategorizedResults('add Apples to my shopping list');showSearchPanel(categories);const item=allPanelItems.find(x=>x.el.textContent.includes('Use a built-in command'));if(!item)return {categories};item.action();await new Promise(r=>setTimeout(r,150));hideSearchPanel();return (await ipcRenderer.invoke('get-notebook')).lists[0].items.length===3;");
   await run('Exact list completion and reading retain capitalization',"await handleListCommand('mark Bread as done on my shopping list');await handleListCommand('read my shopping list');return resultsDisplay.textContent.includes('Fresh Milk')&&!spoken.at(-1).includes('Bread')&&(await ipcRenderer.invoke('get-notebook')).lists[0].items[1].done;");
   await run('Name command saves and identifies the user locally',"processQuery('call me Bluey');await new Promise(r=>setTimeout(r,150));processQuery('what is my name');await new Promise(r=>setTimeout(r,30));return notebookData.profile.name==='Bluey'&&resultsDisplay.textContent.includes('Bluey');");
   await run('Weekly voice command fills repeat form and persists',"processQuery('remind me to Stretch every Friday at 3 pm');await new Promise(r=>setTimeout(r,20));if(reminderTextInput.value!=='Stretch'||document.getElementById('reminder-repeat').value!=='weekly')return {text:reminderTextInput.value,repeat:document.getElementById('reminder-repeat').value};await onSaveReminder();return (await ipcRenderer.invoke('get-reminders')).some(r=>r.text==='Stretch'&&r.recurrence==='weekly');");
   await run('Reminder editing retains its recurrence',"const r=(await ipcRenderer.invoke('get-reminders')).find(r=>r.text==='Stretch');openNotebook('reminders');await renderNotebookReminders();document.querySelector('#notebook-reminder-list button').click();const correct=document.getElementById('reminder-repeat').value==='weekly';await onSaveReminder();return correct&&(await ipcRenderer.invoke('get-reminders')).find(x=>x.id===r.id).recurrence==='weekly';");
   await run('Enter runs the current named timer command while older web suggestions are visible',`
     closeNotebook({immediate:true}); searchBar.disabled=false; isBusy=false;
     let staleActionRan=false;
     searchBar.value='set a 2 hour';
     showSearchPanel([{name:'Web',items:[{title:'Search the web',icon:'web',action:()=>{staleActionRan=true;}}]}]);
     searchBar.value='set a 2 hour timer named QA in Cortana';
     searchBar.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
     await new Promise(r=>setTimeout(r,200));
     const timers=await ipcRenderer.invoke('get-timers');
     const timer=timers.find(item=>item.label==='QA');
     if(timer) await ipcRenderer.invoke('cancel-timer',timer.id);
     return !staleActionRan && !!timer && timer.remaining>7100000;
   `);
   await run('Named timer commands save two independent timers',"closeNotebook({immediate:true});processQuery('set a timer for 20 minutes named Tea in Cortana');await new Promise(r=>setTimeout(r,200));processQuery('set a timer for 30 minutes named Oven in Cortana');await new Promise(r=>setTimeout(r,200));const timers=await ipcRenderer.invoke('get-timers');return timers.length===2&&timers[0].label==='Tea'&&timers[1].label==='Oven';");
   await run('Invalid timer and ambiguous cancellation retain both timers',"await startTimer(1000,'hours',3600000000);await cancelNamedTimer('');return (await ipcRenderer.invoke('get-timers')).length===2&&document.querySelectorAll('.reminder-list-item').length===2;");
   await run('My day uses the Notebook page with nickname, tasks and running timers',"await showMyDay();const day=document.getElementById('notebook-day');return {passed:!day.hidden&&document.getElementById('notebook-title').textContent==='My day'&&day.textContent.includes('Bluey')&&day.textContent.includes('Fresh Milk')&&day.textContent.includes('Tea')&&day.textContent.includes('Legacy task')&&!resultsDisplay.classList.contains('day-summary'),hidden:day.hidden,title:document.getElementById('notebook-title').textContent,text:day.textContent,request:assistantRequestGeneration,page:notebookPage};");
   await run('List fields and task rows share flat Cortana controls', `
     openNotebook('todos');
     const fields = ['list-name', 'todo-text', 'notebook-name'].map(id => getComputedStyle(document.getElementById(id)));
     const checkbox = getComputedStyle(document.querySelector('.todo-item input'));
     const textFont = document.documentElement.classList.contains('classic-type') ? 'UI 1607' : isLinux ? 'Ubuntu Sans' : 'Segoe UI';
     return fields.every(style => style.backgroundColor === 'rgb(23, 23, 23)' && style.borderRadius === '0px' &&
       style.fontSize === '15px' && style.fontFamily.includes(textFont)) && checkbox.width === '20px' && checkbox.borderRadius === '0px';
   `);
   await run('Long list names and tasks wrap without covering their delete controls',"const previous=notebookData,selection=selectedListId;try{notebookData=structuredClone(previous);const result=CortanaLists.apply(notebookData,{action:'create',name:'L'.repeat(80)},()=>crypto.randomUUID());selectedListId=result.listId;notebookData.lists.find(list=>list.id===selectedListId).items.push({id:'long',text:'W'.repeat(512),done:false});renderTodos();await new Promise(r=>setTimeout(r,350));const heading=document.getElementById('list-heading').getBoundingClientRect(),remove=document.getElementById('delete-list').getBoundingClientRect(),label=document.querySelector('.todo-item label').getBoundingClientRect(),itemButton=document.querySelector('.todo-item button').getBoundingClientRect(),pane=document.querySelector('.notebook-content');return {passed:heading.right<=remove.left&&label.right<=itemButton.left&&pane.scrollWidth===pane.clientWidth,heading:heading.toJSON(),remove:remove.toJSON(),label:label.toJSON(),itemButton:itemButton.toJSON(),width:pane.clientWidth,scrollWidth:pane.scrollWidth};}finally{notebookData=previous;selectedListId=selection;renderTodos();}");
   await js("openNotebook('todos');document.querySelector('.todo-item input').focus();");
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await delay(150);
   await run('Keyboard Space checks and saves a task through the real control',"return document.querySelector('.todo-item input').checked&&(await ipcRenderer.invoke('get-notebook')).lists[0].items[0].done;");
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await delay(150);
   await run('Empty My day and read failures use clear page states',"const original=ipcRenderer.invoke,previous=notebookData;try{notebookData={...notebookData,todos:[],lists:[]};ipcRenderer.invoke=(channel,...args)=>['get-reminders','get-timers'].includes(channel)?Promise.resolve([]):original.call(ipcRenderer,channel,...args);await showMyDay();const empty=document.getElementById('notebook-day-content').textContent;ipcRenderer.invoke=(channel,...args)=>channel==='get-timers'?Promise.reject(Error('Unavailable')):original.call(ipcRenderer,channel,...args);await showMyDay();return empty.includes('No reminders today.')&&empty.includes('All clear.')&&empty.includes('No timers running.')&&document.getElementById('notebook-day-status').textContent.includes(\"couldn't load your day\");}finally{ipcRenderer.invoke=original;notebookData=previous;}");
   await js("await showMyDay();");await delay(350);
   fs.writeFileSync(path.join(output,label+'-day.png'),(await win.webContents.capturePage()).toPNG());
   await run('Hiding My day resets Home without leaving the smaller summary font',"ipcRenderer.emit('go-idle-and-close',{});await new Promise(r=>setTimeout(r,350));return !document.getElementById('notebook-sidebar').classList.contains('visible')&&getComputedStyle(resultsDisplay).fontSize==='28px'&&resultsDisplay.textContent.length>0;");
   win.show();win.focus();win.webContents.send('trigger-enter-animation',{timeSinceHidden:6000});await delay(500);
   await run('Reopening Home after My day restores normal text and the running timer',"return document.getElementById('navigation-home').getAttribute('aria-current')==='page'&&!document.getElementById('notebook-sidebar').classList.contains('visible')&&getComputedStyle(resultsDisplay).fontSize==='28px'&&getComputedStyle(resultsDisplay.querySelector('#timer-display')).fontSize==='24px';");
   await run('Home restores the 20px greeting after visiting My day',"const previous=timerEndTime;try{timerEndTime=null;setStateIdle();const greeting=resultsDisplay.querySelector('.idle-greeting');return !!greeting?.textContent&&getComputedStyle(greeting).fontSize==='20px';}finally{timerEndTime=previous;setStateIdle();}");
   await run('A late My day load cannot replace a newer Notebook page or speak over it',"const original=ipcRenderer.invoke;let release;ipcRenderer.invoke=(channel,...args)=>channel==='get-timers'?new Promise(r=>release=r):original.call(ipcRenderer,channel,...args);try{const before=spoken.length,pending=showMyDay();openNotebook('notes');release([]);await pending;return notebookPage==='notes'&&document.getElementById('notebook-day-content').childElementCount===0&&spoken.length===before;}finally{ipcRenderer.invoke=original;closeNotebook({immediate:true});}");
   await run('Leaving a typed My day through the Notebook overview returns Cortana to idle',"setStateActive();await showMyDay();const back=document.getElementById('notebook-back');back.click();const overview=notebookPage==='overview';back.click();await new Promise(r=>setTimeout(r,50));return {passed:overview&&!document.getElementById('notebook-sidebar').classList.contains('visible')&&animationContainer.className==='idle'&&resultsDisplay.textContent.length>0,container:animationContainer.className,text:resultsDisplay.textContent};");
   await run('Notebook, Settings and Home navigation discard an unsent typed query',"const values=[];for(const id of ['notebook-btn','settings-btn','navigation-home']){document.getElementById('navigation-home').click();searchBar.value='unsent query';searchBar.style.height='105px';document.getElementById(id).click();await new Promise(r=>setTimeout(r,50));values.push(searchBar.value+'|'+searchBar.style.height);}document.getElementById('navigation-home').click();await new Promise(r=>setTimeout(r,50));return {passed:values.every(v=>!v.startsWith('unsent'))&&animationContainer.className==='idle'&&!searchBar.disabled,values};");
   await run('Native audio state reads without changing playback or volume',"const state=await ipcRenderer.invoke('media-state');return {passed:state.success&&state.volume>=0&&state.volume<=100&&typeof state.muted==='boolean',...state};");
   await run('Search slides without fading and scrolls above expanded input',"setStateActive();searchBar.disabled=false;searchBar.value='A long query\\nAnother line\\nA third line';searchBar.style.height='105px';await new Promise(r=>setTimeout(r,50));showSearchPanel([{name:'Results',items:Array.from({length:30},(_,i)=>({title:'Result '+i,subtitle:'Sample',icon:'app',action:()=>{}}))}]);await new Promise(r=>setTimeout(r,40));const early=getComputedStyle(searchPanel.parentElement),earlyTransform=early.transform,opacity=early.opacity;await new Promise(r=>setTimeout(r,280));const box=document.querySelector('.search-container').getBoundingClientRect(),panel=searchPanel.getBoundingClientRect();selectedPanelIndex=29;updatePanelSelection();return {passed:opacity==='1'&&earlyTransform!=='none'&&panel.bottom<=box.top+1&&searchPanel.scrollTop>0&&document.querySelector('.search-container').getBoundingClientRect().top===box.top,earlyTransform,panel:panel.toJSON(),box:box.toJSON()};");
   fs.writeFileSync(path.join(output,label+'-search.png'),(await win.webContents.capturePage()).toPNG());
   await run('Search close and rapid reopen retain focus boundaries',"hideSearchPanel();if(!searchPanel.inert)return false;showSearchPanel([{name:'Sample',items:[{title:'Reopen',icon:'app',action:()=>{}}]}]);await new Promise(r=>setTimeout(r,300));const visible=getComputedStyle(searchPanel).visibility==='visible';hideSearchPanel();return visible&&searchPanel.inert;");
   await run('Late search suggestions cannot reopen over the Notebook',"const original=generateCategorizedResults;let release;generateCategorizedResults=()=>new Promise(r=>release=r);try{searchBar.value='Pending search';searchBar.disabled=false;const pending=onSearchInput();openNotebook();release([{name:'Late',items:[{title:'Old query',icon:'app',action:()=>{}}]}]);await pending;return !searchPanel.classList.contains('visible')&&searchPanel.inert;}finally{generateCategorizedResults=original;closeNotebook({immediate:true});}");
   await run('Native volume assignments repeat safely at the existing level and mute state',"const before=await ipcRenderer.invoke('media-state');if(!before.success)return before;const action=before.muted?'mute':'unmute';const first=await ipcRenderer.invoke('media-control',action),second=await ipcRenderer.invoke('media-control',action);const level=await ipcRenderer.invoke('media-control',{action:'setvolume',level:before.volume});const after=await ipcRenderer.invoke('media-state');return {passed:first.success&&second.success&&level.success&&after.muted===before.muted&&Math.abs(after.volume-before.volume)<0.1,before,after};");
   await run('Read a named list through Tasks aliases without intercepting other commands',"return CortanaLists.find(notebookData,'to-do').id==='tasks'&&CortanaLists.parse('explain linked lists')===null;");
   await run('Collection commands save beside the lists without changing them',"closeNotebook({immediate:true});const lists=JSON.stringify(notebookData.lists);for(const query of ['create a Recipes collection','save Banana bread to my recipes collection','save https://example.com/soup to my recipes collection']){processQuery(query);await new Promise(r=>setTimeout(r,150));}const button=[...resultsDisplay.querySelectorAll('button')].some(item=>item.textContent==='Open collection');processQuery('read my recipes collection');await new Promise(r=>setTimeout(r,50));const data=await ipcRenderer.invoke('get-notebook');return {passed:button&&resultsDisplay.textContent.includes('Recipes: Banana bread; https://example.com/soup.')&&data.collections[0].category==='recipes'&&data.collections[0].items[1].url==='https://example.com/soup'&&JSON.stringify(data.lists)===lists&&data.notes==='Legacy note'&&data.todos[0].id==='legacy',text:resultsDisplay.textContent,collections:data.collections};");
   await run('A failed save leaves the collection as it was and says so',"const original=ipcRenderer.invoke,before=JSON.stringify(notebookData.collections);ipcRenderer.invoke=(channel,...args)=>channel==='save-notebook'?Promise.resolve({success:false,error:'Disk full'}):original.call(ipcRenderer,channel,...args);try{await handleCollectionCommand('save Lost to my recipes collection');return {passed:JSON.stringify(notebookData.collections)===before&&resultsDisplay.textContent.includes(\"couldn't save that collection change\"),text:resultsDisplay.textContent};}finally{ipcRenderer.invoke=original;}");
   await run('A failed item save keeps the draft and a failed deletion leaves the item in place',`
     openNotebook('collections');showCollection(notebookData.collections[0].id);
     const original=ipcRenderer.invoke, title=document.getElementById('collection-item-title');
     const before=JSON.stringify(notebookData.collections);
     ipcRenderer.invoke=(channel,...args)=>channel==='save-notebook'?Promise.resolve({success:false,error:'Disk full'}):original.call(ipcRenderer,channel,...args);
     try {
       title.value='Retry me';
       document.getElementById('collection-item-form').requestSubmit();
       await notebookWrites;
       const retained=title.value==='Retry me'&&JSON.stringify(notebookData.collections)===before;
       document.querySelector('#collection-items .notebook-delete').click();
       await notebookWrites;
       return retained&&JSON.stringify(notebookData.collections)===before&&document.querySelectorAll('#collection-items .todo-item').length===2;
     } finally { ipcRenderer.invoke=original;title.value='';closeNotebook({immediate:true}); }
   `);
   await run('The Notebook creates a collection, saves a link with a note and shows it as a card',`
     openNotebook();document.querySelector('[data-page="collections"]').click();await new Promise(r=>setTimeout(r,350));
     if(notebookPage!=='collections'||document.getElementById('collection-overview').hidden)return {page:notebookPage};
     document.getElementById('collection-name').value='Places to visit';document.getElementById('collection-form').requestSubmit();await new Promise(r=>setTimeout(r,150));
     if(document.getElementById('collection-detail').hidden||document.getElementById('collection-heading').textContent!=='Places to visit'||document.getElementById('collection-category').value!=='places')return {detail:document.getElementById('collection-detail').hidden,category:document.getElementById('collection-category').value};
     document.getElementById('collection-item-title').value='Kyoto';document.getElementById('collection-item-url').value='not a link';document.getElementById('collection-item-form').requestSubmit();await new Promise(r=>setTimeout(r,50));
     const refused=document.getElementById('notebook-save-status').textContent.includes('Links need to start')&&document.getElementById('collection-item-title').value==='Kyoto';
     document.getElementById('collection-item-url').value='www.example.com/kyoto';document.getElementById('collection-item-note').value='Spring';document.getElementById('collection-item-form').requestSubmit();await new Promise(r=>setTimeout(r,150));
     const row=document.querySelector('#collection-items .todo-item'),saved=(await ipcRenderer.invoke('get-notebook')).collections[1];
     document.getElementById('notebook-back').click();await new Promise(r=>setTimeout(r,50));
     const cards=[...document.querySelectorAll('.collection-card')].map(card=>card.textContent);
     return {passed:refused&&row.textContent.includes('Kyoto')&&row.textContent.includes('www.example.com · Spring')&&saved.items[0].url==='https://www.example.com/kyoto'&&notebookPage==='collections'&&!document.getElementById('collection-overview').hidden&&cards.length===2&&cards[0].includes('Recipes')&&cards[0].includes('Recipes · 2 items')&&cards[1].includes('Places · 1 item'),refused,row:row.textContent,cards,saved};
   `);
   await js("document.querySelector('.collection-card').click();await new Promise(r=>setTimeout(r,50));document.getElementById('collection-item-title').value='Apple pie';document.getElementById('collection-item-url').value='https://example.com/pie';document.getElementById('collection-item-note').value='Sunday lunch';document.getElementById('collection-item-form').requestSubmit();await new Promise(r=>setTimeout(r,150));[...document.querySelectorAll('.collection-link')].at(-1).click();");await delay(150);
   checks.push({name:'A saved link opens once in the browser through the validated route',passed:opened.length===1&&opened[0]==='https://example.com/pie',detail:opened});console.log(checks.at(-1).passed?'PASS':'FAIL',checks.at(-1).name,checks.at(-1).passed?'':JSON.stringify(opened));
   await run('Escape leaves a collection, then Collections, then the Notebook',"const press=async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,50));};const steps=[];if(document.getElementById('collection-detail').hidden)return 'not in a collection';await press();steps.push(notebookPage+':'+!document.getElementById('collection-overview').hidden);await press();steps.push(notebookPage);await press();await new Promise(r=>setTimeout(r,300));steps.push(String(document.getElementById('notebook-sidebar').classList.contains('visible')));return {passed:steps.join()==='collections:true,overview,false',steps};");
   await run('Long collection names, titles and notes wrap without covering their delete controls',"const previous=notebookData;try{notebookData=structuredClone(previous);notebookData.collections.push({id:'long',name:'L'.repeat(80),category:'other',items:[{id:'i',title:'https://example.com/'+'w'.repeat(480),url:'https://example.com/'+'w'.repeat(480),note:'N'.repeat(512)}]});openNotebook('collections');showCollection(null);await new Promise(r=>setTimeout(r,350));const pane=document.querySelector('.notebook-content'),cardsFit=pane.scrollWidth===pane.clientWidth;showCollection('long');await new Promise(r=>setTimeout(r,350));const heading=document.getElementById('collection-heading').getBoundingClientRect(),remove=document.getElementById('delete-collection').getBoundingClientRect(),body=document.querySelector('.collection-item-body').getBoundingClientRect(),itemButton=document.querySelector('#collection-items .notebook-delete').getBoundingClientRect();return {passed:cardsFit&&heading.right<=remove.left&&body.right<=itemButton.left&&pane.scrollWidth===pane.clientWidth,cardsFit,heading:heading.toJSON(),remove:remove.toJSON(),body:body.toJSON(),itemButton:itemButton.toJSON(),width:pane.clientWidth,scrollWidth:pane.scrollWidth};}finally{notebookData=previous;selectedCollectionId=null;renderCollections();closeNotebook({immediate:true});}");
   win.show(); win.focus(); win.webContents.setBackgroundThrottling(false);
   await run('Collections rail opens starter templates and keeps them separate from saved collections',`
     document.getElementById('navigation-collections').click();
     await new Promise(r=>setTimeout(r,450));
     const starter=document.querySelector('.collection-starter');
     if(!starter||!starter.getClientRects().length||notebookPage!=='collections')return false;
     starter.click();
     const input=document.getElementById('collection-name');
     const correct=input.value==='Books'&&document.activeElement===input&&notebookData.collections.length===2;
     input.value='';showCollection(null);
     const selected=document.getElementById('navigation-collections').getAttribute('aria-current')==='page';
     return {passed:correct&&selected,correct,selected,active:document.activeElement?.id,count:notebookData.collections.length};
   `);
   await delay(550);
   fs.writeFileSync(path.join(output,label+'-collections.png'),(await win.webContents.capturePage()).toPNG());
   await js("showCollection(notebookData.collections[0].id);");await delay(450);
   fs.writeFileSync(path.join(output,label+'-collection.png'),(await win.webContents.capturePage()).toPNG());
   await js("openNotebook();");await delay(450);
   fs.writeFileSync(path.join(output,label+'-notebook.png'),(await win.webContents.capturePage()).toPNG());
   await run('Organizer quick actions and keyboard access to skill settings',`
     document.getElementById('quick-task').click();
     if(selectedListId!=='tasks'||document.activeElement.id!=='todo-text')return false;
     notebookBack();
     const organizer=document.getElementById('organizer-tab');
     organizer.focus();organizer.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
     return document.activeElement.id==='skills-tab'&&!document.getElementById('skills').hidden&&document.getElementById('organizer').hidden;
   `);
   await delay(450);
   fs.writeFileSync(path.join(output,label+'-skills.png'),(await win.webContents.capturePage()).toPNG());
   await run('Manage Skills opens the selected section and Home returns to the assistant',`
     document.querySelector('[data-skill="voice"]').click();
     const selected=document.activeElement.id==='skill-voice'&&settingsContainer.classList.contains('visible');
     document.getElementById('navigation-home').click();
     document.getElementById('organizer-tab').click();
     return selected&&!searchBar.disabled;
   `);
   await run('Quick reminder survives a late Notebook stop and keeps keyboard focus',`
     openNotebook();
     document.getElementById('quick-reminder').click();
     ipcRenderer.emit('speech-force-stop', {}, 'pane-opened');
     await new Promise(resolve => setTimeout(resolve, 300));
     return reminderContainer.classList.contains('visible') && document.activeElement === reminderTextInput;
   `);
   await js("closeNotebook({immediate:true});setStateIdle();");
   await js("clearSearchBar();searchBar.style.height='';openNotebook('todos');selectedListId=notebookData.lists[0].id;renderTodos();");await delay(350);
   fs.writeFileSync(path.join(output,label+'-lists.png'),(await win.webContents.capturePage()).toPNG());
   await js("closeNotebook({immediate:true});setStateActive();await showMyDay();");await delay(300);
   fs.writeFileSync(path.join(output,label+'-day.png'),(await win.webContents.capturePage()).toPNG());
  }
  fs.writeFileSync(path.join(output,label+'.json'),JSON.stringify({profile,checks,errors},null,2));
  console.log('PRODUCTIVITY_RESULT',JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length,errors}));
  app.exit(checks.every(c=>c.passed)&&!errors.length?0:1);
 }catch(error){console.error(error);app.exit(1);}
});
setTimeout(()=>app.exit(1),90000).unref();
