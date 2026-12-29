const {createMutationQueue}=require('./preferences');
const {localize}=require('./i18n');
function safeArtwork(url) {
  if(typeof url!=='string'||url.length>3000000)return null;
  const trimmed=url.trim();
  if(/^https:\/\//i.test(trimmed))return trimmed;
  if(/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed))return trimmed;
  return null;
}
function normalizeTrack(raw) {
  if(!raw)return null;
  const title=typeof raw.title==='string'?raw.title.trim().slice(0,512):'';
  const artist=typeof raw.artist==='string'?raw.artist.trim().slice(0,512):'';
  const albumSource=typeof raw.album==='string'?raw.album:raw.albumTitle;
  const album=typeof albumSource==='string'?albumSource.trim().slice(0,512):'';
  const artwork=safeArtwork(raw.artwork);
  if(!title&&!artist&&!album&&!artwork)return null;
  return {title,artist,album,artwork};
}
function createMedia({getManager,volume,readThumbnail,nowPlaying,playerName,legacyFallback,dispose=()=>{}}) {
  // Windows can keep a paused session selected while another app is audible.
  // Use the same selection policy for status, metadata and transport controls.
  function selectSession(manager) {
    const current = manager.getCurrentSession();
    if (!manager.getSessions) return current;
    let sessions, info;
    try {
      info = current?.getPlaybackInfo();
      if (info?.playbackStatus === 4) return current;
      sessions = manager.getSessions();
      for (let i = 0; i < sessions.size; i++) {
        let candidate, playback, selected = false;
        try {
          candidate = sessions.getAt(i);
          playback = candidate.getPlaybackInfo();
          if (playback.playbackStatus === 4) {
            selected = true;
            dispose(current);
            return candidate;
          }
        } finally { dispose(playback); if (!selected) dispose(candidate); }
      }
    } catch { /* A player can disappear between enumeration and inspection. */ }
    finally { dispose(info); dispose(sessions); }
    return current;
  }
  const mutate=createMutationQueue();
  // media.ps1 and its fallback in main.js report this one in English.
  const audio=async(...args)=>{const result=await volume(...args);
    return result?.error==='Windows could not access the default playback device.'?{...result,error:localize('Windows could not access the default playback device.')}:result;};
  const actions={play:'tryPlayAsync',pause:'tryPauseAsync',stop:'tryStopAsync',next:'trySkipNextAsync',prev:'trySkipPreviousAsync'};
  async function playback(action) {
    const manager=await getManager();
    let session,info;
    try {
      session=selectSession(manager);
      if(!session) {
        if (typeof legacyFallback?.control === 'function') {
          const fallback = await legacyFallback.control(action).catch(() => null);
          if (fallback?.hasSession) {
            return fallback.success
              ? { success: true, ...(fallback.already && { already: true }) }
              : { success: false, error: localize(fallback.error || 'This player did not accept that media command.') };
          }
        }
        return {success:false,error:localize('No controllable media is open. Start a song or video in a supported player first.')};
      }
      info=session.getPlaybackInfo();const status=info.playbackStatus;
      if((action==='play'&&status===4)||(action==='pause'&&[3,5].includes(status))||(action==='stop'&&status===3))return {success:true,already:true};
      if(action==='playpause')action=status===4?'pause':'play';
      const success=await session[actions[action]](AbortSignal.timeout(5000));
      return success?{success:true}:{success:false,error:localize('This player did not accept that media command.')};
    } finally { dispose(info);dispose(session);dispose(manager); }
  }
  return {
    control:payload=>mutate(async()=>{
      const action=typeof payload==='string'?payload:payload?.action;
      try {
        if(['mute','unmute','setvolume','volup','voldown'].includes(action)) {
          const level=payload?.level;
          if(action==='setvolume'&&(!Number.isFinite(level)||level<0||level>100))return {success:false,error:localize('Choose a volume between 0 and 100 percent.')};
          return await audio(action,level);
        }
        if(action==='playpause'||Object.hasOwn(actions,action))return await playback(action);
        return {success:false,error:localize('Unknown media request.')};
      }catch{return {success:false,error:localize('Media controls are unavailable. Open a supported player and try again.')};}
    }),
    async state() {
      const state=await audio('state');
      let manager,session,info;
      try {
        manager=await getManager();session=selectSession(manager);info=session?.getPlaybackInfo();
        if (!session && typeof legacyFallback?.state === 'function') {
          const fallback = await legacyFallback.state().catch(() => null);
          if (fallback?.hasSession) {
            return {...state, player: fallback.player || 'wmplayer.exe', playbackStatus: fallback.playbackStatus ?? null};
          }
        }
        return {...state,player:session?.sourceAppUserModelId||null,playbackStatus:info?.playbackStatus??null};
      }catch{return {...state,player:null,playbackStatus:null};}
      finally { dispose(info);dispose(session);dispose(manager); }
    },
    async nowPlaying() {
      if(typeof nowPlaying==='function') {
        try {
          const result=await nowPlaying();
          if(!result||!result.success)return {success:false,error:result?.error||localize('Could not check what is playing right now.')};
          if(!result.hasSession)return {success:true,hasSession:false,player:null,playbackStatus:null,track:null};
          return {success:true,hasSession:true,player:result.player||null,playbackStatus:result.playbackStatus??null,track:normalizeTrack(result)};
        }catch{return {success:false,error:localize('Could not check what is playing right now.')};}
      }
      let manager,session,info,props,thumbnail;
      try {
        manager=await getManager();session=selectSession(manager);
        if(!session) {
          if (typeof legacyFallback?.nowPlaying === 'function') {
            const fallback = await legacyFallback.nowPlaying().catch(() => null);
            if (fallback?.hasSession) {
              const displayName = typeof fallback.playerName === 'string' && fallback.playerName.trim()
                ? fallback.playerName.trim().slice(0, 128) : 'Windows Media Player';
              return {
                success: true,
                hasSession: true,
                player: fallback.player || 'wmplayer.exe',
                playbackStatus: fallback.playbackStatus ?? null,
                track: normalizeTrack(fallback),
                playerName: displayName,
              };
            }
          }
          return {success:true,hasSession:false,player:null,playbackStatus:null,track:null};
        }
        info=session.getPlaybackInfo();
        props=typeof session.tryGetMediaPropertiesAsync==='function'?await session.tryGetMediaPropertiesAsync(AbortSignal.timeout(5000)).catch(()=>null):null;
        try { thumbnail=props?.thumbnail||null; } catch { /* Some players provide text only. */ }
        let artwork=props?.artwork||null;
        if(!artwork&&thumbnail&&typeof readThumbnail==='function') {
          try { artwork=await readThumbnail(thumbnail); } catch { artwork=null; }
        }
        const track=normalizeTrack(props?{title:props.title,artist:props.artist,album:props.album,albumTitle:props.albumTitle,artwork}:null);
        const player = session.sourceAppUserModelId || null;
        let displayName = props?.playerName;
        if (!displayName && player && playerName) {
          try { displayName = playerName(player); } catch { /* Unregistered Win32 player. */ }
        }
        return {success:true,hasSession:true,player,playbackStatus:info?.playbackStatus??null,track,
          ...(displayName && { playerName: displayName.slice(0, 128) })};
      }catch{return {success:false,error:localize('Media information is unavailable right now.')};}
      finally { dispose(thumbnail);dispose(props);dispose(info);dispose(session);dispose(manager); }
    },
  };
}
module.exports={createMedia};
