// Verify the real close lifecycle without modifying the installed app's profile.
const { app, BrowserWindow, ipcMain, globalShortcut } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const root=path.resolve(__dirname,'..'),output=path.join(root,'.verification');fs.mkdirSync(output,{recursive:true});
const movable=process.argv.includes('--movable'),dismiss=process.argv.includes('--dismiss'),cancel=process.argv.includes('--cancel');
const reduced=process.argv.includes('--reduced');
const label=process.argv.find(arg=>arg.startsWith('--label='))?.slice(8)||'close';
app.setPath('userData',fs.mkdtempSync(path.join(output,'close-')));app.setAppPath(root);app.setLoginItemSettings=()=>{};
const shortcut='CommandOrControl+Shift+Alt+F12';let reopen;
const originalRegister=globalShortcut.register.bind(globalShortcut);
globalShortcut.register=(key,callback)=>{if(key===shortcut)reopen=callback;return originalRegister(key,callback);};
fs.writeFileSync(path.join(app.getPath('userData'),'settings.json'),JSON.stringify({firstRunComplete:true,firstRunRelease:'tour-v2',openAtLogin:false,heyCortana:false,isMovable:movable,closeToTray:dismiss,assistantHotkey:shortcut,hotkeyStartsListening:false}));
require('../main.js');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let started,acknowledged=false,ackMs,quitObserved=false;
ipcMain.prependListener('hide-window',()=>{if(started!==undefined){acknowledged=true;ackMs=performance.now()-started;}});
function save(result){fs.writeFileSync(path.join(output,label+'.json'),JSON.stringify(result,null,2));console.log('CLOSE_RESULT',JSON.stringify(result));}
app.whenReady().then(async()=>{
 try{
  let win;for(let i=0;i<100&&!win;i++){win=BrowserWindow.getAllWindows()[0];if(!win)await delay(50);}
  if(!win)throw Error('No window');
  if (process.argv.includes('--late-ack')) {
   // Model a close acknowledgement already queued when the native window closes.
   const sender = win.webContents;
   win.destroy();
   if (!win.isDestroyed()) throw Error('The native window was not destroyed.');
   if (!ipcMain.emit('hide-window', { sender })) throw Error('No close acknowledgement handler was registered.');
   save({passed:true,lateAcknowledgement:true});
   app.exit(0);
   return;
  }
  await delay(5000);win.show();win.focus();
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
   features:[{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]
  });
  const js=code=>win.webContents.executeJavaScript('(async()=>{'+code+'})()');
  await js(`
   appContainer.classList.add('visible');
   window.closeProbe={events:[]};
   appContainer.addEventListener('transitionend', event=>{
    if(event.target===appContainer) closeProbe.events.push({
     property:event.propertyName, elapsed:event.elapsedTime, entering:appContainer.classList.contains('visible')
    });
   });
  `);
  await delay(350);
  app.on('before-quit',()=>{
   if(quitObserved||started===undefined)return;quitObserved=true;
   const passed=!dismiss&&!cancel&&acknowledged&&(reduced||ackMs>=130);
   save({passed,dismiss,movable,viaNativeClose:process.argv.includes('--native'),acknowledged,ackMs,quitObserved});
   if(!passed)app.exit(1);
  });
  const hiddenWindow = dismiss && !cancel ? new Promise(resolve => win.once('hide', resolve)) : null;
  started=performance.now();
  if(process.argv.includes('--native'))win.close();else await js("document.getElementById('close-btn').click();");
  if(cancel){
   await delay(40);if(!reopen)throw Error('Reopen shortcut unavailable');reopen();
   await delay(650);const visible=await js("return appContainer.classList.contains('visible');");
   const passed=win.isVisible()&&visible&&!acknowledged&&!quitObserved;
   save({passed,cancelled:true,visible:win.isVisible(),containerVisible:visible,acknowledged,quitObserved});app.exit(passed?0:1);
  }else if(dismiss){
   await hiddenWindow;
   const hidden=!win.isVisible();
   if(!reopen)throw Error('Reopen shortcut unavailable');
   const exitEvents = await js('return closeProbe.events.splice(0);');
   reopen();
   // Windows masks the native entrance before the renderer starts its slide.
   // Wait for the actual transition rather than timing both phases from reopen().
   const entrance=await js(`
    const deadline = performance.now() + 2000;
    while (performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20));
      if (appContainer.classList.contains('visible') &&
          (matchMedia('(prefers-reduced-motion: reduce)').matches ||
            closeProbe.events.some(event => event.entering && event.property === 'transform'))) break;
    }
    return { visible: appContainer.classList.contains('visible'), events: closeProbe.events };
   `);
   const events = [...exitEvents, ...entrance.events];
   const motionPassed=reduced ? events.length===0 :
    exitEvents.some(e=>!e.entering&&e.property==='transform'&&e.elapsed>=.18) &&
    entrance.events.some(e=>e.entering&&e.property==='transform'&&e.elapsed>=.26);
   const passed=hidden&&acknowledged&&!quitObserved&&win.isVisible()&&entrance.visible&&motionPassed;
   save({passed,dismiss:true,movable,reduced,ackMs,events,hidden,reopened:win.isVisible(),quitObserved});
   app.exit(passed?0:1);
  }else{
   await delay(2000);throw Error('Quit did not finish');
  }
 }catch(error){save({passed:false,error:error.message,acknowledged,ackMs});app.exit(1);}
});
setTimeout(()=>app.exit(1),15000).unref();
