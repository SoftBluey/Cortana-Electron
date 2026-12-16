const {createMutationQueue}=require('./preferences');
function safeArtwork(url) {
  if(typeof url!=='string')return null;
  const trimmed=url.trim();
  if(/^https:\/\//i.test(trimmed))return trimmed;
  if(/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed))return trimmed;
  return null;
}
function normalizeTrack(raw) {
  if(!raw)return null;
  const title=typeof raw.title==='string'?raw.title.trim():'';
  const artist=typeof raw.artist==='string'?raw.artist.trim():'';
  const albumSource=typeof raw.album==='string'?raw.album:raw.albumTitle;
  const album=typeof albumSource==='string'?albumSource.trim():'';
  const artwork=safeArtwork(raw.artwork);
  if(!title&&!artist&&!album&&!artwork)return null;
  return {title,artist,album,artwork};
}
function createMedia({getManager,volume,readThumbnail,nowPlaying,dispose=()=>{}}) {
  const mutate=createMutationQueue();
  const actions={play:'tryPlayAsync',pause:'tryPauseAsync',stop:'tryStopAsync',next:'trySkipNextAsync',prev:'trySkipPreviousAsync'};
  async function playback(action) {
    const manager=await getManager();
    let session,info;
    try {
      session=manager.getCurrentSession();
      if(!session)return {success:false,error:'No controllable media is open. Start a song or video in a supported player first.'};
      info=session.getPlaybackInfo();const status=info.playbackStatus;
      if((action==='play'&&status===4)||(action==='pause'&&[3,5].includes(status))||(action==='stop'&&status===3))return {success:true,already:true};
      if(action==='playpause')action=status===4?'pause':'play';
      const success=await session[actions[action]](AbortSignal.timeout(5000));
      return success?{success:true}:{success:false,error:'This player did not accept that media command.'};
    } finally { dispose(info);dispose(session);dispose(manager); }
  }
  return {
    control:payload=>mutate(async()=>{
      const action=typeof payload==='string'?payload:payload?.action;
      try {
        if(['mute','unmute','setvolume','volup','voldown'].includes(action)) {
          const level=payload?.level;
          if(action==='setvolume'&&(!Number.isFinite(level)||level<0||level>100))return {success:false,error:'Choose a volume between 0 and 100 percent.'};
          return await volume(action,level);
        }
        if(action==='playpause'||Object.hasOwn(actions,action))return await playback(action);
        return {success:false,error:'Unknown media request.'};
      }catch{return {success:false,error:'Media controls are unavailable. Open a supported player and try again.'};}
    }),
    async state() {
      const audio=await volume('state');
      let manager,session,info;
      try {
        manager=await getManager();session=manager.getCurrentSession();info=session?.getPlaybackInfo();
        return {...audio,player:session?.sourceAppUserModelId||null,playbackStatus:info?.playbackStatus??null};
      }catch{return {...audio,player:null,playbackStatus:null};}
      finally { dispose(info);dispose(session);dispose(manager); }
    },
    async nowPlaying() {
      if(typeof nowPlaying==='function') {
        try {
          const result=await nowPlaying();
          if(!result||!result.success)return {success:false,error:result?.error||'Could not check what is playing right now.'};
          if(!result.hasSession)return {success:true,hasSession:false,player:null,playbackStatus:null,track:null};
          return {success:true,hasSession:true,player:result.player||null,playbackStatus:result.playbackStatus??null,track:normalizeTrack(result)};
        }catch{return {success:false,error:'Could not check what is playing right now.'};}
      }
      let manager,session,info,props,thumbnail;
      try {
        manager=await getManager();session=manager.getCurrentSession();
        if(!session)return {success:true,hasSession:false,player:null,playbackStatus:null,track:null};
        info=session.getPlaybackInfo();
        props=typeof session.tryGetMediaPropertiesAsync==='function'?await session.tryGetMediaPropertiesAsync(AbortSignal.timeout(5000)).catch(()=>null):null;
        thumbnail=props?.thumbnail||null;
        let artwork=props?.artwork||null;
        if(!artwork&&thumbnail&&typeof readThumbnail==='function') {
          artwork=await readThumbnail(thumbnail).catch(()=>null);
        }
        const track=normalizeTrack(props?{title:props.title,artist:props.artist,album:props.album,albumTitle:props.albumTitle,artwork}:null);
        return {success:true,hasSession:true,player:session.sourceAppUserModelId||null,playbackStatus:info?.playbackStatus??null,track};
      }catch{return {success:false,error:'Media information is unavailable right now.'};}
      finally { dispose(thumbnail);dispose(props);dispose(info);dispose(session);dispose(manager); }
    },
  };
}
module.exports={createMedia};
