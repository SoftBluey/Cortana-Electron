(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaPhrases = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // Match the whole request. Captures that contain user data retain their casing.
  const phrases = [
    [/^(?:what['’]?s the time|what time is it(?: right now| now)?|tell me (?:the current time|what time it is|the time)|what(?:['’]?s| is) (?:the )?current time|do you know (?:what time it is|the time)|(?:give me|check) the time|time(?: now)?|(?:what time is it|what(?:['’]?s| is) the time) (?:here|at the moment|in my area)(?: (?:right )?now)?)$/i, 'what time is it'],
    [/^(?:time|current time|the time|check the time|tell me the time|what time is it|what(?:['’]?s| is) the (?:current )?time|tell me (?:what )?time it is) (?:in|for) (.+?)(?: (?:right )?now| today)?$/i, 'what time is it in $1'],
    [/^(?:what(?:['’]?s| is) (?:today|the date today|today['’]?s date)|what day(?: of the week)? is (?:it today|it|today)|tell me (?:today['’]?s date|the date)|check (?:today['’]?s )?date|today['’]?s date|date today)$/i, 'what is the date'],
    [/^(?:how['’]?s|what['’]?s|what is|check|show(?: me)?|give me|tell me) (?:the )?(?:weather|forecast)(?: like)?(?: (?:today|outside|here|right now))?$/i, 'my weather'],
    [/^(?:how (?:hot|cold|warm) is it|what(?:['’]?s| is) (?:the )?(?:current )?temperature|what(?:['’]?s| is) it like outside)(?: (?:outside|here|right now|today))?$/i, 'my weather'],
    // Keep "for": "for tomorrow" is a period, and a forecast trusts a place unchecked only after "in".
    [/^(?:how (?:hot|cold|warm) is it|what(?:['’]?s| is) (?:the )?(?:current )?temperature|temperature|(?:what|how)(?:['’]?s| is) the (?:weather|forecast)(?: like)?|(?:check|show(?: me)?|give me|tell me) (?:the )?(?:weather|forecast)) (in|for) (.+)$/i, 'weather $1 $2'],
    [/^(?:what(?:['’]?s| is) (?:on my (?:schedule|agenda|calendar)|coming up|planned)(?: (?:for )?today)?|what(?:['’]?s| does) my day look like|check my (?:schedule|agenda|day)|show me my day|give me (?:my )?daily briefing|what do i have (?:on )?today)$/i, 'my day'],
    [/^(?:(?:show|open|check|view|read)(?: me)?(?: my| the)? (?:google )?calendar|my (?:google )?calendar|upcoming(?: calendar)? events|(?:what|do i have any) (?:calendar )?(?:events|meetings|appointments)(?: coming up)?)$/i, 'show my calendar'],
    [/^(?:(?:what(?:['’]?s| is) (?:on my (?:google )?(?:calendar|schedule|agenda))|what do i have(?: on| planned)?|do i have (?:anything|any (?:events|meetings|appointments))(?: on)?|(?:show|check)(?: me)? my (?:google )?(?:calendar|schedule)) (?:for )?(tomorrow|this week|next week))$/i, 'show my calendar $1'],
    [/^(?:(?:what(?:['’]?s| is)|when(?:['’]?s| is)) my next (?:calendar )?(?:event|meeting|appointment)|next (?:calendar )?(?:event|meeting|appointment))$/i, 'show my next calendar event'],
    [/^(?:sync|refresh)(?: my)? (?:google(?: account| calendar| tasks)?|calendar|tasks)$/i, 'sync my google account'],
    [/^(?:back ?up|save)(?: my)?(?: cortana)? settings(?: to (?:the )?(?:cloud|google drive|drive))?$/i, 'back up my settings'],
    [/^(?:show|read|list|check)(?: me)?(?: my| the)? (?:upcoming )?reminders$|^what reminders do i have$/i, 'show reminders'],
    [/^(?:(?:set|make|add|create|schedule) (?:me )?(?:a )?reminder(?: (?:to|for|about))?|don['’]?t let me forget(?: to)?) (.+)$/i, 'remind me to $1'],
    [/^(?:set|make|add|create) (?:me )?(?:a )?reminder$/i, 'set a reminder'],
    // Natural calendar scheduling ("schedule silly goober", "put dentist on my calendar Friday at 2", "book haircut tomorrow at 4")
    [/^(?:add|put) (?:an? )?(.+?) (?:to|on|onto|in|into) (?:my |the )?(?:google )?calendar(?: (.+))?$/i, (_, title, rest) => `schedule an event ${title}${rest ? ' ' + rest : ''}`],
    [/^set up (?:an? |the )?(meeting|call|appointment|event) (.+)$/i, 'schedule a $1 $2'],
    [/^book (?:me )?(?:an? )?(.+?(?:\s+(?:for|at|on|in|tomorrow|today|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b.*))$/i, 'schedule an event $1'],
    [/^schedule (?!(?:(?:an?|the) )?(?:event|appointment|calendar event|meeting|reminder|call)(?:\s|$)|(?:shut ?down|restart|reboot)\b)(?:an? )?(.+)$/i, 'schedule an event $1'],
    [/^(?:remove|delete|cancel) (?:the |my )?(.+?) (?:from|off) (?:my |the )?(?:google )?(?:calendar|schedule|agenda)$/i, 'remove calendar event $1'],
    [/^(?:cancel|delete|remove) (?:my |the )?(?:google )?(?:calendar|scheduled) (?:event|meeting|appointment) (.+)$/i, 'remove calendar event $1'],
    [/^(?:cancel|delete|remove) (?:my |the )?(.+?) (?:calendar event|appointment|meeting)$/i, 'remove calendar event $1'],
    [/^(?:cancel|delete|remove) (?:my |the )?(?:appointment|meeting|event) (?:for |with |about |called |named )?(.+)$/i, 'remove calendar event $1'],
    [/^(?:wake me up|set (?:me )?(?:an? )?alarm|alarm) (?:at|for|in) (.+)$/i, 'set an alarm for $1'],

    [/^(?:how (?:much time|long) (?:is )?(?:left|remaining)(?: on (?:my |the )?timer)?|how (?:long|much longer) (?:until|till|before) (?:my |the )?timer (?:ends|goes off|rings)|(?:show|list|check)(?: me)?(?: my| the)? (?:running |active )?timers?|(?:are there|do i have) any (?:active |running )?timers|is (?:my |the )?timer still running|timers?)$/i, 'show timers'],
    [/^(?:cancel|stop|delete|turn off) (?:my |the )?(?:running |active )?timer (?:named|called) (.+)$/i, 'cancel $1 timer'],
    [/^(?:turn off|cancel|stop) (?:the |my )?(?:running |active )?timer$/i, 'stop timer'],
    [/^(?:increase|raise|turn up|boost) (?:my |the )?(?:sound|volume)(?: a (?:little|bit|little bit))?$|^make (?:it|the (?:sound|volume)) (?:a (?:little|bit|little bit) )?louder$|^(?:a (?:little|bit) )?louder$/i, 'volume up'],
    [/^(?:decrease|lower|reduce|turn down) (?:my |the )?(?:sound|volume)(?: a (?:little|bit|little bit))?$|^make (?:it|the (?:sound|volume)) (?:a (?:little|bit|little bit) )?(?:quieter|softer)$|^(?:a (?:little|bit) )?(?:quieter|softer)$/i, 'volume down'],
    [/^turn (?:it|my volume|the volume|the sound) (up|down)(?: a (?:little|bit|little bit))?$/i, 'volume $1'],
    [/^(mute|unmute) (?:it|everything|my |the )?(?:sound|speakers|audio|volume|computer|pc)?$/i, '$1'],
    [/^(?:what(?:['’]?s| is) (?:my |the )?volume (?:at|set to)|how loud is it|check (?:my |the )?volume)$/i, 'volume status'],
    [/^(play|stop|pause|resume|unpause|continue)(?: playing)? (?:my |the |this |current )?(?:music|song|track|audio|media|video|playback)$/i, (_, v) => `${v.toLowerCase() === 'continue' ? 'resume' : v.toLowerCase()} music`],
    [/^(pause|resume|unpause) (?:it|what['’]?s playing)$/i, '$1 music'],
    [/^(?:skip(?: (?:this|the|my|a|current|the current))? (?:songs?|tracks?|music|one)|(?:go|skip|move|jump|change|switch)(?: ahead| forward)? (?:to )?(?:the )?next(?: (?:song|track))?|(?:play|put on) (?:the )?next (?:song|track)|skip (?:ahead|forward)|next (?:song|track))$/i, 'next track'],
    [/^(?:(?:go|skip|jump)(?: back)? (?:to )?(?:the )?(?:previous|last) (?:song|track)|(?:play|put on) (?:the )?(?:previous|last) (?:song|track)|go back a (?:song|track)|(?:previous|last) (?:song|track))$/i, 'previous track'],
    [/^(?:(?:what|which) (?:song|track|music)(?: is|'s)?(?: currently| right now)? playing(?: right now| now)?|what(?:'s| is)(?: currently| right now)? playing(?: right now| now)?|what (?:song|track) is (?:this|on)|what(?:'s| is) this (?:song|track)|show(?: me)?(?: the)? (?:song|track)(?: that(?:'s| is))?(?: currently)? playing|show(?: me)? what(?:'s| is) playing|show current (?:song|track)|(?:current|currently playing) (?:song|track)|now playing)$/i, 'what song is playing'],

    [/^(?:bring up|take me to|go to|show me|open|show) (?:my |the )?(notebook|notes|lists|collections|documents|pictures|downloads|desktop|videos)(?: folder)?$/i, 'show $1'],
    [/^(?:show|read|list)(?: me)? (?:my )?(?:tasks|to[ -]?dos)$/i, 'read my tasks list'],
    [/^(?:what(?:['’]?s| is) (?:on|in)|read out) (?:my |the )?(.+?) list$/i, 'read my $1 list'],
    // Lists split "add ... to ..." against existing list names, so leave it whole.
    [/^(?!add .+ to )(?:put|add) (.+) (?:on|onto|to) (?:my |the )?(.+?) list$/i, 'add $1 to my $2 list'],
    [/^(?:add|put) (.+) (?:to|on) my (?:google )?(?:tasks|to[ -]?dos)$/i, 'add $1 to my tasks list'],
    [/^(?:add|create|new) (?:a )?task(?: to|:)? (.+)$/i, 'add $1 to my tasks list'],
    [/^(?:create|make|start) (?:a )?(?:new )?list (?:called|named|for) (.+)$/i, 'create a $1 list'],
    [/^(?:what(?:['’]?s| is) in|read out) my (.+) collection$/i, 'read my $1 collection'],
    [/^(?:open up|bring up|pull up|launch|start|fire up) (notepad|calculator|paint|file explorer|settings|task manager)$/i, 'open $1'],
    [/^(?:tell me (?:another|a funny)|tell|say|give me another) (?:a )?joke$|^got any jokes$|^another joke$/i, 'tell me a joke'],
    [/^(?:what (?:commands|skills) (?:do you have|can i use)|show (?:me )?(?:your )?(?:commands|skills)|help me get started)$/i, 'help'],
  ];

  function unwrap(query) {
    let text = query.trim().replace(/\s+/g, ' ');
    // Preserve assistant easter eggs ("Hey Siri", "Hey Alexa", "Hey Google").
    const protectedAssistant = /^(?:hey|hi|ok|okay)\s+(?:siri|alexa|google)\b/i.test(text);
    text = text.replace(/^(?:hey |hi |okay |ok )?cortana[,.!]?\s+/i, '');
    if (!protectedAssistant) {
      // Strip standalone conversational greetings/fillers only when more words follow.
      text = text.replace(/^(?:hey|hi|yo|okay|ok|well|um|uh|so)(?:[,.!]+\s+|\s+(?=(?:please|can|could|would|will|go ahead|just|skip|next|prev|previous|play|pause|resume|unpause|stop|mute|unmute|turn|raise|lower|increase|decrease|set|start|cancel|delete|show|open|launch|remind|tell|what|how|check|give|add|put|create|make|do|sing|flip|toss|roll|beam|may|is|are|who)\b))/i, '');
    }
    text = text
      .replace(/^(?:(?:please|just|kindly)[,.]?\s+)*/i, '')
      .replace(/^(?:(?:can|could|would|will) you (?:(?:please|just|kindly)[,.]?\s+)*|would you mind |i(?:'d| would) like you to |i want you to )/i, '')
      .replace(/^(?:(?:please|just|go ahead and|kindly)[,.]?\s+)*/i, '')
      .replace(/[?.!]+$/, '')
      .replace(/(?:,?\s+(?:please|thanks|thank you|for me))+$/i, '')
      .replace(/[?.!]+$/, '')
      .trim();
    return text || query.trim();
  }

  function normalize(query, parseNumber) {
    if (query.length > 2048) return query;
    const text = unwrap(query);
    if (/^(?:open|run|launch|start) .*(?:[\\/]|:\/\/)/i.test(query)) return query;
    // Power, session and confirmation phrases must still match their original grammar exactly.
    if (/^(?:yes|lock|restart|reboot|shut|shutdown|sign|log|logout|signout)\b/i.test(text) || /^turn off(?: my| the)? (?:computer|pc|laptop|device|system|machine)\b/i.test(text)) return query;
    for (const [pattern, replacement] of phrases) {
      if (pattern.test(text)) return text.replace(pattern, replacement);
    }
    const volume = text.match(/^(?:(?:set|turn|change|put) )?(?:my |the )?(?:volume|sound) (?:at |to )?([\w -]+?)(?: ?%| per ?cent)?$/i);
    if (volume) {
      const amount = volume[1];
      if (/^-|-$|--/.test(amount)) return text;
      const level = /^\d{1,3}$/.test(amount) ? Number(amount) :
        /^one hundred$/i.test(amount) ? 100 : parseNumber(amount);
      if (Number.isInteger(level) && level >= 0 && level <= 100) return 'set volume to ' + level;
    }

    // Only rewrite durations in timer requests. Leave names and reminder text alone.
    if (/\btimer\b/i.test(text)) {
      const timer = text.replace(/^(?:set|create|make|start|begin|give|put on)(?: me)? (?:a |the )?(?=.+\btimer\b|timer )/i, 'set ')
        .replace(/^(?:a |an )?(?=timer (?:for )?)/i, 'set ')
        .replace(/^(?!(?:set|cancel|stop|delete) )(?=(?:\d+|[a-z-]+)(?: [a-z]+)?[ -](?:hours?|minutes?|seconds?|mins?|secs?) timer\b)/i, 'set ')
        .replace(/^set (timer (?:for )?)?(?:half (?:an? )?hour|(?:a )?half-hour)\b/i, (_, prefix = '') => 'set ' + prefix + '30 minutes')
        .replace(/^set (timer (?:for )?)?(?:a )?quarter (?:of )?an hour\b/i, (_, prefix = '') => 'set ' + prefix + '15 minutes')
        .replace(/^set (timer (?:for )?)?(?:an?|one|1) hour and a half\b/i, (_, prefix = '') => 'set ' + prefix + '90 minutes');
      // A compound duration is valid only in descending units.
      const mixed = timer.match(/^set (timer (?:for )?)?([a-z-]+|\d+) (hours?|minutes?)(?: and)? ([a-z-]+(?: [a-z]+)?|\d+) (minutes?|seconds?)( timer)?((?: (?:named|called) .+)?)$/i);
      if (mixed && !!mixed[1] !== !!mixed[6]) {
        const amount = word => /^\d+$/.test(word) ? Number(word) : /^an?$/i.test(word) ? 1 : parseNumber(word);
        const large = amount(mixed[2]), small = amount(mixed[4]);
        if (large > 0 && small >= 0 && small !== null && small < 60 && /^h/i.test(mixed[3]) === /^m/i.test(mixed[5])) {
          return 'set timer for ' + (large * 60 + small) + ' ' + mixed[5] + mixed[7];
        }
      }
      return timer;
    }
    return text;
  }
  return { normalize, unwrap };
});
