// Uses a disposable profile. Fixtures exercise the real IPC and UI without opening a browser.
const { app, BrowserWindow, shell } = require('electron');
const fs = require('node:fs'), path = require('node:path'), https = require('node:https');
const { EventEmitter } = require('node:events');
const root = path.resolve(__dirname, '..'), output = path.join(root, '.verification');
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(output, 'weather-update-')));
app.setAppPath(root); app.setLoginItemSettings = () => {};
fs.writeFileSync(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify({firstRunComplete:true,firstRunRelease:'tour-v2',openAtLogin:false,heyCortana:false,isMovable:!process.argv.includes('--classic')}));
const label = process.argv.find(value => value.startsWith('--label='))?.slice(8) || 'weather-update';
const version = require('../package.json').version, checks = [], errors = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
require('../main.js');
app.whenReady().then(async () => {
  try {
    let win;
    for (let i=0;i<100&&!win;i++) { win=BrowserWindow.getAllWindows()[0];if(!win)await delay(50); }
    if(!win)throw Error('No window');
    win.webContents.on('console-message', event => { if(event.level==='error')errors.push(event.message); });
    await delay(5000);
    const js = code => win.webContents.executeJavaScript('(async()=>{' + code + '})()');
    const run = async (name, action) => {
      const result = await action(); const passed = result===true || result?.passed===true;
      checks.push({name,passed,result});console.log(passed?'PASS':'FAIL', name, passed?'':JSON.stringify(result));
      if(!passed)throw Error(name);
    };
    await js("speak=(text,done)=>done?.();Audio.prototype.play=()=>Promise.resolve();notebookData.profile.weatherCity='Chicago';");
    if(!process.argv.includes('--offline')) {
      await run('Live air quality for the saved city comes from the actual service', () => js(`
        const expected=/^The air quality in Chicago, Illinois is [a-z ]+ right now, with a US AQI of \\d+\\.$/;
        processQuery('air quality');for(let i=0;i<160&&!expected.test(resultsDisplay.textContent);i++)await new Promise(r=>setTimeout(r,100));
        return {passed:expected.test(resultsDisplay.textContent),text:resultsDisplay.textContent};
      `));
      await run('Live saved-city weather reaches Chicago through the actual service', () => js(`
        window.weatherLive=[];const original=window.fetch;
        window.fetch=(url,...args)=>{if(String(url).includes('open-meteo.com'))weatherLive.push(String(url));return original(url,...args);};
        try{processQuery('My weather');for(let i=0;i<160&&!resultsDisplay.textContent.includes('Currently in Chicago');i++)await new Promise(r=>setTimeout(r,100));
          return {passed:resultsDisplay.textContent.includes('Currently in Chicago')&&weatherLive.some(url=>url.includes('name=Chicago'))&&!weatherLive.some(url=>url.includes('name=My')),urls:weatherLive,text:resultsDisplay.textContent};
        }finally{window.fetch=original;}
      `));
      await run('Live forecasts for tomorrow, tonight and the weekend come from the actual service', () => js(`
        const seen=[];
        for(const [query,expected] of [['weather tomorrow',/^Tomorrow in Chicago, Illinois: .+, with a high of -?\\d+°[CF] and a low of -?\\d+°[CF]/],
            ['weather tonight',/^Tonight in Chicago, Illinois: .+, with a low of -?\\d+°[CF]/],['my weather this weekend',/^This weekend in Chicago, Illinois\\. (Today|Saturday): /]]){
          processQuery(query);for(let i=0;i<160&&!expected.test(resultsDisplay.textContent);i++)await new Promise(r=>setTimeout(r,100));
          seen.push(resultsDisplay.textContent);if(!expected.test(resultsDisplay.textContent)||/unknown conditions/.test(resultsDisplay.textContent))return {query,seen};}
        return {passed:true,seen};
      `));
      await run('Live GitHub release check uses the running app version', () => js(`
        const result=await ipcRenderer.invoke('check-for-updates');
        return {passed:!result.error&&result.currentVersion===${JSON.stringify(version)}&&typeof result.remoteVersion==='string',...result};
      `));
    }
    await run('Weather phrases use the saved city and explicit places override it', () => js(`
      const original=window.fetch;const requests=[];
      window.fetch=async url=>{url=String(url);requests.push(url);return {ok:true,json:async()=>url.includes('geocoding-api')?{results:[{name:'Test city',admin1:'Test region',country:'Test country',latitude:1,longitude:2}]}:{current_weather:{temperature:20,windspeed:4,weathercode:0}}};};
      const phrases=['My weather',"What's my weather?",'What’s my weather?','weather',"What's the weather?",'what is the weather like today','weather here','weather near me','weather in my area','weather for me','forecast','show me my weather'];
      try {
        for(const query of phrases){requests.length=0;processQuery(query);await new Promise(r=>setTimeout(r,20));const geo=requests.find(url=>url.includes('geocoding-api'));if(!geo||new URL(geo).searchParams.get('name')!=='Chicago')return {query,requests};}
        for(const [query,city] of [['weather in London','London'],["what is the weather like in New York?",'New York'],['São Paulo weather','São Paulo'],['weather in St. Louis today','St. Louis']]){requests.length=0;processQuery(query);await new Promise(r=>setTimeout(r,20));if(new URL(requests[0]).searchParams.get('name')!==city)return {query,requests};}
        return true;
      }finally{window.fetch=original;}
    `));
    await run('Forecast phrases look up the place, not the day, and describe the requested period', () => js(`
      const original=window.fetch,requests=[];
      const time=['2026-12-12','2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18'],hours=[];
      for(let hour=0;hour<48;hour++)hours.push(new Date(Date.now()+hour*3600000).toISOString().slice(0,16));
      window.fetch=async url=>{url=String(url);requests.push(url);return {ok:true,json:async()=>url.includes('geocoding-api')?{results:[{name:{work:'Workum'}[new URL(url).searchParams.get('name')]||new URL(url).searchParams.get('name'),admin1:'Test region',country:'Test country',latitude:1,longitude:2}]}
        :url.includes('hourly=')?{utc_offset_seconds:0,hourly:{time:hours,weather_code:hours.map(()=>61),temperature_2m:hours.map(()=>4.4),precipitation_probability:hours.map(()=>80)}}
        :{utc_offset_seconds:0,daily:{time,weather_code:time.map(()=>3),temperature_2m_max:time.map(()=>7.6),temperature_2m_min:time.map(()=>-0.4),precipitation_probability_max:time.map(()=>30)}}};};
      try{for(const [query,city,parameter,expected] of [['weather tomorrow','Chicago','daily=','Tomorrow in Chicago, Test region: overcast, with a high of 8°C and a low of 0°C, and a 30% chance of precipitation.'],
          ["what's tomorrow's weather in London?",'London','daily=','Tomorrow in London'],['weather in Friday Harbor on Friday','Friday Harbor','daily=','Friday in Friday Harbor'],
          ['Paris weather this weekend','Paris','daily=','This weekend in Paris, Test region. Today: overcast'],
          ['forecast for tonight','Chicago','hourly=','Tonight in Chicago, Test region: slight rain, with a low of 4°C, and a 80% chance of precipitation.']]){
          requests.length=0;processQuery(query);await new Promise(r=>setTimeout(r,20));
          if(requests.length!==2||new URL(requests[0]).searchParams.get('name')!==city||!requests[1].includes(parameter)||requests[1].includes('current_weather')||!resultsDisplay.textContent.includes(expected))return {query,requests,text:resultsDisplay.textContent};}
        // Outside "in" or "of", a place whose geocoded name differs is not used.
        requests.length=0;processQuery('weather tomorrow at work');await new Promise(r=>setTimeout(r,20));
        if(requests.length!==1||!resultsDisplay.textContent.includes('not sure which place'))return {query:'weather tomorrow at work',requests,text:resultsDisplay.textContent};
        return true;
      }finally{window.fetch=original;}
    `));
    await run('Missing city and distant forecasts never geocode grammar words', () => js(`
      const original=window.fetch,profile=notebookData.profile;let calls=0;
      window.fetch=()=>{calls++;throw Error('Unexpected lookup');};
      try{for(const saved of ['',undefined]){notebookData.profile={...profile,weatherCity:saved};for(const query of ['my weather',"what's my weather",'weather in']){processQuery(query);if(!resultsDisplay.textContent.includes('Which city'))return {query,text:resultsDisplay.textContent};}}
        for(const query of ['weather next week','weather in Chicago tomorrow night','forecast for next friday','weather tomorrow at noon']){processQuery(query);if(!resultsDisplay.textContent.includes("further ahead"))return {query,text:resultsDisplay.textContent};}return calls===0;
      }finally{window.fetch=original;notebookData.profile=profile;}
    `));
    await run('Search-panel Execute uses the same saved-city weather route', () => js(`
      const originalFetch=window.fetch,originalInvoke=ipcRenderer.invoke;let city;
      window.fetch=async url=>{city??=new URL(String(url)).searchParams.get('name');return {ok:true,json:async()=>String(url).includes('geocoding-api')?{results:[{name:'Chicago',country:'US',latitude:1,longitude:2}]}:{current_weather:{temperature:20,windspeed:4,weathercode:0}}};};
      ipcRenderer.invoke=(channel,...args)=>channel==='search-web'?Promise.resolve([]):originalInvoke.call(ipcRenderer,channel,...args);
      try{const categories=await generateCategorizedResults("what's my weather?");showSearchPanel(categories);const item=allPanelItems.find(item=>item.el.textContent.includes('Use a built-in command'));if(!item)return false;item.action();await new Promise(r=>setTimeout(r,20));hideSearchPanel();return city==='Chicago';}
      finally{window.fetch=originalFetch;ipcRenderer.invoke=originalInvoke;}
    `));
    await run('Air quality uses the saved city or the named place and reports the band', () => js(`
      const original=window.fetch,requests=[];let reading=42;
      window.fetch=async url=>{url=String(url);requests.push(url);return {ok:true,json:async()=>url.includes('geocoding-api')?{results:[{name:'Test city',admin1:'Test region',country:'Test country',latitude:1,longitude:2}]}:{current:{us_aqi:reading}}};};
      try{for(const [query,city,value,expected] of [['air quality','Chicago',42,'The air quality in Test city, Test region is good right now, with a US AQI of 42.'],
          ["what's the air quality in New Delhi?",'New Delhi',180,'is unhealthy right now, with a US AQI of 180.'],['aqi in London','London',null,"Sorry, I couldn't get the air quality for Test city, Test region."],
          ['Test city aqi','Test city',7,'The air quality in Test city, Test region is good right now, with a US AQI of 7.']]){
          requests.length=0;reading=value;processQuery(query);await new Promise(r=>setTimeout(r,20));
          if(requests.length!==2||new URL(requests[0]).searchParams.get('name')!==city||!requests[1].startsWith('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=1&longitude=2&current=us_aqi')||!resultsDisplay.textContent.includes(expected))return {query,requests,text:resultsDisplay.textContent};}
        // A place before the keyword must be the geocoded name itself, so a fuzzy match is not read.
        requests.length=0;processQuery('London aqi');await new Promise(r=>setTimeout(r,20));
        if(requests.length!==1||!resultsDisplay.textContent.includes('not sure which place'))return {query:'London aqi',requests,text:resultsDisplay.textContent};
        requests.length=0;const profile=notebookData.profile;notebookData.profile={...profile,weatherCity:''};
        try{for(const query of ['air quality','aqi in']){processQuery(query);if(!resultsDisplay.textContent.includes('Which city'))return {query,text:resultsDisplay.textContent};}}finally{notebookData.profile=profile;}
        return requests.length===0;
      }finally{window.fetch=original;}
    `));
    // Let the app's launch-time update check finish so the mocked checks below do not join it.
    await js('await cortana.checkForUpdates();');
    const originalGet=https.get, originalOpen=shell.openExternal;
    const linux = process.platform === 'linux' && require('../lib/linux');
    const originalLinuxOpen = linux.openReleasePage;
    if (linux) linux.openReleasePage = url => shell.openExternal(url);
    let fixture, calls=0, opened=[];
    shell.openExternal=async url=>{opened.push(url);};
    https.get=(url,options,callback)=>{
      if(String(url)!=='https://api.github.com/repos/SoftBluey/Cortana-Electron/releases/latest')return originalGet(url,options,callback);
      calls++; const selected=fixture,req=new EventEmitter();
      req.destroy=error=>{queueMicrotask(()=>req.emit('error',error));};
      req.setTimeout=(_ms,onTimeout)=>{if(selected.timeout)queueMicrotask(onTimeout);return req;};
      setTimeout(()=>{
        if(selected.timeout)return;
        if(selected.networkError){req.emit('error',Error('Simulated offline'));return;}
        const res=new EventEmitter();res.statusCode=selected.status||200;res.resume=()=>{};res.setEncoding=()=>{};
        callback(res);if(res.statusCode!==200)return;
        if(selected.aborted){res.emit('aborted');return;}
        res.emit('data',selected.raw??JSON.stringify(selected.release));res.emit('end');
      },20);return req;
    };
    const release=tag=>({tag_name:tag,html_url:'https://github.com/SoftBluey/Cortana-Electron/releases/tag/'+tag});
    try{
      await js('await showSettingsUI();');
      fixture={release:release('v99.0.0')};calls=0;
      await run('Concurrent real IPC update checks share one request',()=>js(`const results=await Promise.all([cortana.checkForUpdates(),cortana.checkForUpdates()]);return results.every(r=>r.available&&r.currentVersion===${JSON.stringify(version)}&&r.remoteVersion==='99.0.0');`).then(result=>result&&calls===1));
      await run('Newer-release banner opens only its verified GitHub page',async()=>{
        const result=await js("const banner=document.getElementById('update-available'),button=document.getElementById('update-button');const visible=banner.style.display==='block'&&!button.disabled&&banner.textContent.includes('99.0.0');button.click();await new Promise(r=>setTimeout(r,50));return visible;");
        return result&&opened.length===1&&opened[0]===release('v99.0.0').html_url;
      });
      await run('Update popup waits for reminders, is silent and can be dismissed per version', async () => {
        const visible = await js(`
          closeSettings(true);
          const panel = document.getElementById('update-alert');
          const shown = () => panel.getClientRects().length && !panel.inert;
          if (!shown() || alertAudio || activeAlert || !panel.textContent.includes('99.0.0')) return false;
          renderAlert({alert:{id:'test', kind:'timer', label:'Tea', played:true},waiting:0});
          if(shown() || document.getElementById('cortana-alert').hidden) return false;
          renderAlert({alert:null,waiting:0});
          await new Promise(r=>setTimeout(r,550));
          return !!shown() && !alertAudio && document.getElementById('update-hint').hidden;
        `);
        if (!visible) return false;
        fs.writeFileSync(path.join(output, label + '-alert.png'), (await win.webContents.capturePage()).toPNG());
        const dismissed = await js(`
          const button=document.getElementById('update-dismiss');button.focus();button.click();
          await cortana.checkForUpdates();
          await new Promise(r=>setTimeout(r,300));
          return document.getElementById('update-alert').hidden && !document.getElementById('update-button').disabled;
        `);
        fixture={release:release('v99.0.1')};
        return dismissed && js("await cortana.checkForUpdates();return !document.getElementById('update-alert').hidden;");
      });
      await run('Browser failure offers a copy action and keeps the update usable', async () => {
        shell.openExternal=async()=>{throw Error('No browser');};
        return js("await document.getElementById('update-open').onclick();return !document.getElementById('update-copy').hidden && !document.getElementById('update-open').disabled && document.getElementById('update-hint').textContent.includes('Could not open');");
      });
      await run('Copy action uses the verified page even if a renderer supplies a different URL', async () => {
        const { clipboard } = require('electron');
        const original = clipboard.writeText;
        let copied;
        try {
          clipboard.writeText = value => { copied = value; };
          return await js("return cortana.copyUpdateRelease('https://example.com/');") && copied === release('v99.0.1').html_url;
        } finally { clipboard.writeText = original; }
      });
      await js("await showSettingsUI();");
      for(const tag of ['v'+version,'v1.0.0']){
        fixture={release:release(tag)};
        await run('Equal or older release cannot offer a downgrade ('+tag+')',()=>js("const result=await cortana.checkForUpdates();return !result.error&&!result.available&&document.getElementById('update-available').style.display==='none'&&document.getElementById('update-button').disabled;"));
      }
      const failures=[['HTTP failure',{status:503}],['network failure',{networkError:true}],['timeout',{timeout:true}],['interrupted response',{aborted:true}],['invalid JSON',{raw:'{broken'}],['oversized response',{raw:JSON.stringify(release('v99.0.0'))+' '.repeat(1024*1024)}],['draft',{release:{...release('v99.0.0'),draft:true}}],['prerelease',{release:{...release('v99.0.0'),prerelease:true}}],['untrusted release URL',{release:{...release('v99.0.0'),html_url:'https://example.com/download'}}]];
      for(const [name,value]of failures){fixture=value;await run('Update check recovers safely from '+name,()=>js(`await document.getElementById('check-updates-button').onclick();const result=await cortana.openUpdateRelease();return !document.getElementById('check-updates-button').disabled&&document.getElementById('update-feedback').textContent.includes('Could not check')&&document.getElementById('update-button').disabled&&!result.success;`));}
      fixture={release:release('v'+version)};
      await run('Retry after an update failure restores the normal UI',()=>js("await document.getElementById('check-updates-button').onclick();return document.getElementById('update-feedback').textContent.includes('latest release')&&!document.getElementById('check-updates-button').disabled;"));
    }finally{https.get=originalGet;shell.openExternal=originalOpen;if(linux)linux.openReleasePage=originalLinuxOpen;}
    fs.writeFileSync(path.join(output,label+'.json'),JSON.stringify({checks,errors},null,2));
    console.log('WEATHER_UPDATE_RESULT',JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length,errors}));
    app.exit(errors.length?1:0);
  }catch(error){fs.writeFileSync(path.join(output,label+'.json'),JSON.stringify({checks,errors,error:error.message},null,2));console.error(error);app.exit(1);}
});
setTimeout(()=>app.exit(1),60000).unref();
