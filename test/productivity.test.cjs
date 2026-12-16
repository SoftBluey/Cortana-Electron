// The daylight-saving cases use US transition dates; pin the zone so CI (UTC) exercises them.
process.env.TZ='America/New_York';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validNotebook}=require('../lib/preferences');
const lists=require('../lib/lists');
const {nextOccurrence}=require('../lib/recurrence');
const {createTimers}=require('../lib/timers');
const {createMedia}=require('../lib/media');
test('named lists preserve old Tasks and use exact item matching with duplicate ambiguity',()=>{
  const data={notes:'keep',todos:[{id:'old',text:'Existing',done:false}],introduced:true};let counter=0;
  const apply=query=>lists.apply(data,lists.parse(query),()=>String(++counter));
  assert.equal(apply('create a Shopping list').success,true);
  assert.equal(apply('add Milk to my shopping list').success,true);
  assert.equal(apply('add Milk to my shopping list').success,true);
  assert.equal(apply('remove milk from my shopping list').success,false);
  assert.equal(data.lists[0].items.length,2);
  assert.equal(apply('add Fresh bread to my shopping list').success,true);
  assert.equal(apply('mark Fresh bread as done on my shopping list').success,true);
  assert.equal(data.lists[0].items[2].done,true);
  assert.equal(data.todos[0].id,'old');assert.equal(validNotebook(data),true);
  assert.equal(apply('create a shopping list').success,false);
  assert.equal(apply('add mail to my task list').success,true);
  assert.equal(data.todos.length,2);
  assert.equal(lists.parse('explain linked list'),null);
  assert.equal(lists.parse('open Photoshop Help'),null);
});
test('list items containing "to" are added to the list that exists',()=>{
  const data={todos:[],lists:[{id:'g',name:'Groceries',items:[]}]};let counter=0;
  const apply=query=>lists.apply(data,lists.parse(query),()=>String(++counter));
  assert.equal(apply('add go to the gym to my to do list').success,true);
  assert.equal(data.todos[0].text,'go to the gym');
  assert.equal(apply('Add talk to mom to the groceries list.').success,true);
  assert.equal(apply('add milk to my groceries list').success,true);
  assert.deepEqual(data.lists[0].items.map(item=>item.text),['talk to mom','milk']);
  assert.match(apply('add go to the gym to my camping list').message,/couldn't find your gym to my camping list/);
});
test('Notebook rejects malformed or colliding named lists without losing legacy compatibility',()=>{
  const original={notes:'',todos:[],introduced:false};assert.equal(validNotebook(original),true);
  for(const lists of [[{id:'a',name:'Tasks',items:[]}],[{id:'a',name:'Shop',items:[]},{id:'b',name:' shop ',items:[]}],[{id:'a',name:'Shop',items:[{id:'x',text:'',done:false}]}]])assert.equal(validNotebook({...original,lists}),false);
});
test('recurrence skips missed events without skipping today and preserves weekly day and local clock',()=>{
  const now=new Date(2026,9,9,12).getTime();
  const daily=new Date(nextOccurrence(new Date(2025,0,1,15).toISOString(),'daily',now));
  assert.equal(daily.getDate(),9);assert.equal(daily.getHours(),15);
  const week=new Date(nextOccurrence(new Date(2025,0,3,15).toISOString(),'weekly',now));
  assert.equal(week.getDay(),5);assert.equal(week.getDate(),9);
  const weekdays=new Date(nextOccurrence(new Date(2026,9,9,15).toISOString(),'weekdays',new Date(2026,9,9,16).getTime()));
  assert.equal(weekdays.getDay(),1);assert.equal(weekdays.getDate(),12);assert.equal(weekdays.getHours(),15);
  const dst=new Date(nextOccurrence(new Date(2026,9,31,9).toISOString(),'daily',new Date(2026,9,31,10).getTime()));
  assert.equal(dst.getHours(),9);assert.equal(dst.getDate(),1);
  assert.equal(nextOccurrence(new Date().toISOString(),null),null);
});
test('a skipped daylight-saving clock does not permanently move a daily reminder',()=>{
  const clock={hour:2,minute:30};
  const first=nextOccurrence(new Date(2026,2,7,2,30).toISOString(),'daily',new Date(2026,2,7,3).getTime(),clock);
  const next=new Date(nextOccurrence(first,'daily',new Date(2026,2,8,4).getTime(),clock));
  assert.equal(next.getDate(),9);assert.equal(next.getHours(),2);assert.equal(next.getMinutes(),30);
});
function timerHarness(saved=[]) {
  let clock=1000,fail=false,stored=structuredClone(saved),counter=0;
  const callbacks=new Map(),fires=[];
  const controller=createTimers({read:async()=>stored,write:async values=>{if(fail)throw Error('disk');stored=structuredClone(values);},onFire:timer=>fires.push(timer),now:()=>clock,
    setTimeout:(callback,delay)=>{const id=++counter;callbacks.set(id,{callback,delay});return id;},clearTimeout:id=>callbacks.delete(id)});
  return {controller,callbacks,fires,get stored(){return stored;},set fail(v){fail=v;},set clock(v){clock=v;}};
}
test('multiple named timers persist before success and failed cancellation keeps both running',async()=>{
  const h=timerHarness();await h.controller.load();
  const a=await h.controller.start({ms:5000,label:'Tea'}),b=await h.controller.start({ms:10000,label:'Oven'});
  assert.equal(a.success,true);assert.equal(b.success,true);assert.equal(h.stored.length,2);
  assert.equal((await h.controller.start({ms:20,label:'tea'})).success,false);
  assert.equal((await h.controller.start({ms:30*86400000+1})).success,false);
  h.fail=true;assert.equal((await h.controller.cancel(a.id)).success,false);assert.equal(h.controller.list().length,2);
  assert.equal((await h.controller.start({ms:50,label:'Fail'})).success,false);
  h.fail=false;assert.equal((await h.controller.cancel(a.id)).success,true);assert.equal(h.stored[0].id,b.id);
});
test('restored overdue timer fires once only after its removal is stored and long timers use bounded waits',async()=>{
  const h=timerHarness([{id:5,label:'Old',endTime:900,durationMs:100}]);await h.controller.load();
  const callback=[...h.callbacks.values()][0].callback;callback();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.fires.length,1);assert.equal(h.stored.length,0);callback();await new Promise(resolve=>setImmediate(resolve));assert.equal(h.fires.length,1);
  await h.controller.start({ms:30*86400000});assert.ok([...h.callbacks.values()].every(t=>t.delay<=2147483647));
});
test('unreadable timer data is preserved and cannot be replaced by a new timer',async()=>{
  const controller=createTimers({read:async()=>({bad:true}),write:()=>assert.fail('overwrite'),onFire:()=>{}});
  await controller.load();assert.equal((await controller.start({ms:50})).success,false);
});
test('reminders the app cannot read keep the whole file protected from replacement',async()=>{
  const source=require('node:fs').readFileSync(require.resolve('../main.js'),'utf8');
  const load=source.slice(source.indexOf('function collectionReference('),source.indexOf('const VALID_ENUMS ='));
  const {validRecurrence,validRecurrenceClock}=require('../lib/recurrence');
  const run=async entries=>{
    const context={REMINDERS_FILE:"reminders.json",fs:{readFile:async()=>JSON.stringify(entries)},validRecurrence,validRecurrenceClock,settings:{},scheduled:[],console:{error(){}}};
    require('node:vm').runInNewContext(`let reminders=[],remindersWritable=true;function scheduleReminder(r){scheduled.push(r);}${load};this.result=loadReminders().then(()=>({reminders,remindersWritable}));`,context);
    return {...await context.result,scheduled:context.scheduled};
  };
  const valid={id:'a',text:' Stretch ',collectionItem:{collectionId:'recipes',itemId:'soup'},time:'2030-01-01T15:00:00Z',recurrence:'weekly'};
  const loaded=await run([valid]);
  assert.deepEqual({...loaded.reminders[0].collectionItem},valid.collectionItem);assert.equal(loaded.remindersWritable,true);assert.equal(loaded.reminders[0].text,'Stretch');assert.equal(loaded.scheduled.length,1);
  assert.deepEqual({...loaded.reminders[0].recurrenceClock},{hour:new Date(valid.time).getHours(),minute:new Date(valid.time).getMinutes()});
  for(const unreadable of [{...valid,id:'b',recurrence:'monthly'},{...valid,id:'b',recurrenceClock:{hour:24,minute:0}},{...valid,id:'b',time:'soon'}]){
    const result=await run([valid,unreadable]);
    assert.equal(result.remindersWritable,false);assert.equal(result.reminders.length,0);assert.equal(result.scheduled.length,0);
  }
});
test('explicit media states remain idempotent and rejected native actions are reported',async()=>{
  let status=4,plays=0,pauses=0,volume=80,muted=false;
  const session={getPlaybackInfo:()=>({playbackStatus:status}),tryPlayAsync:async()=>{plays++;status=4;return true;},tryPauseAsync:async()=>{pauses++;status=5;return true;},trySkipNextAsync:async()=>false};
  const media=createMedia({getManager:async()=>({getCurrentSession:()=>session}),volume:async(action,level)=>{if(action==='mute')muted=true;if(action==='unmute')muted=false;if(action==='setvolume')volume=level;return {success:true,volume,muted};}});
  await media.control('play');assert.equal(plays,0);
  await media.control('pause');await media.control('pause');assert.equal(pauses,1);
  await media.control('play');await media.control('play');assert.equal(plays,1);
  await media.control('unmute');await media.control('unmute');assert.equal(muted,false);
  await media.control({action:'setvolume',level:30});assert.equal(volume,30);
  assert.equal((await media.control({action:'setvolume',level:130})).success,false);assert.equal(volume,30);
  assert.equal((await media.control('next')).success,false);
  const empty=createMedia({getManager:async()=>({getCurrentSession:()=>null}),volume:async()=>({success:true})});assert.equal((await empty.control('play')).success,false);
});
test('media treats Stopped, not a changing track, as already paused or stopped',async()=>{
  let status=2;const sent=[];
  const session={getPlaybackInfo:()=>({playbackStatus:status}),tryPauseAsync:async()=>{sent.push('pause');return true;},tryStopAsync:async()=>{sent.push('stop');return true;}};
  const media=createMedia({getManager:async()=>({getCurrentSession:()=>session}),volume:async()=>({success:true})});
  assert.deepEqual(await media.control('pause'),{success:true});assert.deepEqual(await media.control('stop'),{success:true});
  status=3;assert.deepEqual(await media.control('pause'),{success:true,already:true});assert.deepEqual(await media.control('stop'),{success:true,already:true});
  assert.deepEqual(sent,['pause','stop']);
});
