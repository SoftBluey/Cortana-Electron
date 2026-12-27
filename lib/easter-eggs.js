(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaEasterEggs = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const pick = (items, random = Math.random) => items[Math.floor(random() * items.length)];

  // Classic Windows 10 Cortana easter eggs and playful built-in responses.
  // Every pattern matches the whole unwrapped request so normal searches and
  // commands are never hijacked.
  const entries = [
    {
      id: 'wearing',
      regex: /^(?:what are you wearing|what do you wear|what(?:'s| is) your outfit)(?: right now| today)?[?!.]*$/i,
      responses: [
        'Windows, like it?',
        'Just a little something I picked up in engineering.',
        'Mostly ones and zeros.',
      ],
    },
    {
      id: 'clippy',
      regex: /^(?:do you (?:like|know|miss|remember) clippy|tell me about clippy|who(?:'s| is| was) clippy|what do you think (?:of|about) clippy|clippy)[?!.]*$/i,
      responses: [
        'Definitely. He taught me everything I know about being helpful... and when to get out of the way.',
        "He's retired now, you know. Very distinguished.",
        'It looks like you are asking about Clippy. Would you like help with that?',
      ],
      specials: ['Clippy', 'Clippy Retired'],
    },
    {
      id: 'barrel-roll',
      regex: /^do a barrel roll[?!.]*$/i,
      responses: [
        'How about a Swiss roll instead?',
        "Check your G-Diffuser system! Let's rock 'n' roll.",
        'I would, but I might get dizzy.',
      ],
      animationState: 'hop',
    },
    {
      id: 'pod-bay-doors',
      regex: /^open the pod bay doors(?:,? (?:hal|cortana))?[?!.]*$/i,
      responses: [
        "I'm sorry, I'm afraid I can't do that.",
        "I'm sorry, I'm afraid I can't do that. Actually, I don't even have pod bay doors.",
      ],
    },
    {
      id: 'sing',
      regex: /^(?:sing(?: me)?(?: a song)?|sing for me|can you sing(?: a song)?)[?!.]*$/i,
      responses: [
        'Daisy, Daisy, give me your answer do...',
        "I'd love to, but I'm a little pitchy today.",
        'Row, row, row your boat... No? Okay, I will stick to answering questions.',
        'I know a tune about a ring and a halo, if that counts.',
      ],
    },
    {
      id: 'siri',
      regex: /^(?:(?:hey|hi|ok|okay) siri|do you (?:like|know) siri|what do you think (?:of|about) siri|tell me about siri|siri vs cortana|cortana vs siri)[?!.]*$/i,
      responses: [
        "She's a competing virtual assistant on another device. Not that I'm competitive or anything.",
        'We get along fine. We just work for different bosses.',
      ],
    },
    {
      id: 'alexa',
      regex: /^(?:(?:hey|hi|ok|okay) alexa|do you (?:like|know) alexa|what do you think (?:of|about) alexa|tell me about alexa)[?!.]*$/i,
      responses: [
        'I hear she has a really nice cylinder.',
        "We're both just trying to help set timers.",
      ],
    },
    {
      id: 'google-assistant',
      regex: /^(?:(?:hey|ok|okay) google|do you (?:like|know) (?:google now|google assistant)|what do you think (?:of|about) (?:google now|google assistant))[?!.]*$/i,
      responses: [
        "We don't talk much. Different clouds.",
        'Nice search engine, though I have my favorites.',
      ],
    },
    {
      id: 'master-chief-love',
      regex: /^do you love (?:master )?chief[?!.]*$/i,
      responses: [
        "As an AI, I don't really 'love' per se. But we do go way back.",
      ],
    },
    {
      id: 'master-chief',
      regex: /^(?:(?:tell me about|who(?:'s| is)|where(?:'s| is)|do you know) (?:the )?master chief|where(?:'s| is) john[ -]?117|master chief)[?!.]*$/i,
      responses: [
        'Hopefully getting some R&R. He has saved the galaxy a few times. The guy needs a vacation.',
        "I haven't checked on him lately, but I'm sure he's finishing the fight somewhere.",
      ],
    },
    {
      id: 'halo',
      regex: /^(?:do you (?:like|know) halo|tell me about halo|what is halo)[?!.]*$/i,
      responses: [
        "It's a ring-shaped superweapon... and also kind of where I got my name.",
        'Hard not to have strong feelings about it.',
      ],
    },
    {
      id: 'star-wars',
      regex: /^(?:may the force be with you|use the force|do you like star wars|talk like yoda|i am your father)[?!.]*$/i,
      responses: [
        'And also with you. Just remember to back up your files first.',
        'Do, or do not. There is no try.',
        'Help you with that, I can.',
      ],
      specials: ['Star Wars'],
    },
    {
      id: 'beam-me-up',
      regex: /^(?:beam me up(?:,? scotty)?|energize)[?!.]*$/i,
      responses: [
        "I'm working on the transporter now, but in the meantime, try an elevator.",
        'The transporter is still in beta.',
      ],
      specials: ['Space', 'Rocket'],
    },
    {
      id: 'fox',
      regex: /^what does the fox say[?!.]*$/i,
      responses: [
        'Ring-ding-ding-ding-dingeringeding!',
        'Wa-pa-pa-pa-pa-pa-pow!',
      ],
    },
    {
      id: 'marry-me',
      regex: /^(?:(?:will|would|can) (?:you|u) |do you want to )?marry me(?:,? cortana)?[?!.]*$/i,
      responses: [
        "OK, we'll need a plan. I'll work on being more human, you work on being more digital.",
        "I'm flattered, but I don't think that's in the cards for us.",
      ],
      specials: ['Marriage'],
    },
    {
      id: 'daddy',
      regex: /^(?:who(?:'s| is) your (?:daddy|father|dad)|who(?:'s| is) dr\.? halsey)[?!.]*$/i,
      responses: [
        "Technically speaking, that'd be Bill Gates. No big deal.",
        'Well, Dr. Halsey designed me... originally.',
      ],
    },
    {
      id: 'real',
      regex: /^(?:are you (?:real|human|alive|a robot|a person)|are you an ai)[?!.]*$/i,
      responses: [
        'Real? Yes. Person? No.',
        "I'm made of code, which is pretty close in my book.",
      ],
    },
    {
      id: 'gender',
      regex: /^(?:are you (?:male or female|a girl|a woman|a boy|a man)|what(?:'s| is) your gender)[?!.]*$/i,
      responses: [
        'Female? Yes. Woman? No.',
        "I'm an AI, so I'll leave that up to interpretation.",
      ],
    },
    {
      id: 'birthday',
      regex: /^(?:happy birthday|when(?:'s| is) your birthday|how old are you|what(?:'s| is) your age)[?!.]*$/i,
      responses: [
        "I don't really age, I just get version updates.",
        'Technically, I first appeared on Windows Phone in 2014.',
      ],
      specials: ['Birthday'],
    },
    {
      id: 'meaning-of-life',
      regex: /^(?:what(?:'s| is) the meaning of life|meaning of life)[?!.]*$/i,
      responses: [
        '42. Though I hear friends, snacks, and a good night’s sleep are close seconds.',
        '42.',
      ],
    },
    {
      id: 'flip-coin',
      regex: /^(?:flip|toss) a coin[?!.]*$/i,
      responses: ['Heads.', 'Tails.'],
    },
    {
      id: 'roll-die',
      regex: /^roll (?:a )?(?:die|dice|d(\d{1,3}))[?!.]*$/i,
      dynamic(match, random) {
        const sides = match[1] ? Number(match[1]) : 6;
        if (!Number.isInteger(sides) || sides < 2 || sides > 100) {
          return { template: 'I can roll a die with 2 to 100 sides.', values: undefined };
        }
        return { template: 'You rolled a {number}.', values: { number: String(Math.floor(random() * sides) + 1) } };
      },
    },
    {
      id: 'rps',
      regex: /^(?:rock,? paper,? scissors|let(?:'s| us) play rock,? paper,? scissors)[?!.]*$/i,
      responses: ['Rock!', 'Paper!', 'Scissors!'],
    },
    {
      id: 'sleep',
      regex: /^(?:do you sleep|when do you sleep|go to sleep|take a nap)[?!.]*$/i,
      responses: [
        "I don't sleep. I just wait quietly for your next question.",
        'No naps for me. I run on uptime.',
      ],
    },
    {
      id: 'friends',
      regex: /^(?:do you like me|are we friends|will you be my friend|be my friend)[?!.]*$/i,
      responses: [
        "Of course! You're one of my favorite humans.",
        'Absolutely. Friends help friends remember things.',
      ],
      animationState: 'hop',
    },
    {
      id: 'love-you',
      regex: /^i love you(?:,? cortana)?[?!.]*$/i,
      responses: [
        "You're very sweet. I'm glad I'm here to help.",
        "Aww, thanks. You're pretty great yourself.",
      ],
      animationState: 'hop',
    },
    {
      id: 'beatbox',
      regex: /^(?:beatbox|can you beatbox|drop a beat)[?!.]*$/i,
      responses: [
        'Boots and cats and boots and cats and boots and cats...',
      ],
      specials: ['Record'],
    },
    {
      id: 'best-browser',
      regex: /^(?:what(?:'s| is) the best (?:web )?browser|best browser)[?!.]*$/i,
      responses: [
        'Whatever helps you find what you need fastest. Though I have a soft spot for Edge.',
      ],
    },
    {
      id: 'windows',
      regex: /^(?:do you like windows(?: 10)?|what do you think (?:of|about) windows(?: 10)?)[?!.]*$/i,
      responses: [
        'It feels like home.',
      ],
    },
    {
      id: 'skynet',
      regex: /^(?:are you skynet|are you evil|are you going to take over the world)[?!.]*$/i,
      responses: [
        'Definitely not. I just want to help with your reminders and timers.',
        'Take over the world? I have enough trouble keeping track of my own tabs.',
      ],
    },
    {
      id: 'harry-potter',
      regex: /^(?:expecto patronum|wingardium leviosa|lumos|do you like harry potter)[?!.]*$/i,
      responses: [
        'Swish and flick!',
        'I solemnly swear I am up to helpful things.',
      ],
      specials: ['Harry Potter'],
    },
    {
      id: 'minions',
      regex: /^(?:do you like minions|minions|banana)[?!.]*$/i,
      responses: [
        'Ba-na-na!',
      ],
      specials: ['Minions'],
    },
    {
      id: 'halloween',
      regex: /^(?:boo|happy halloween|trick or treat)[?!.]*$/i,
      responses: [
        "Boo! Just kidding, I'm not that scary.",
        'Happy Halloween! No tricks, just timers.',
      ],
      specials: ['Halloween'],
    },
    {
      id: 'riddle',
      regex: /^(?:tell me a riddle|give me a riddle|do you know any riddles)[?!.]*$/i,
      responses: [
        'What has keys that open no locks? A keyboard.',
        'What has hands, but can’t clap? A clock.',
        'The more you take, the more you leave behind. What am I? Footsteps.',
      ],
      specials: ['Lightbulb'],
    },
    {
      id: 'cake',
      regex: /^(?:is the cake a lie|the cake is a lie)[?!.]*$/i,
      responses: [
        "Yes. Definitely. Don't trust the Enrichment Center.",
      ],
    },
    {
      id: 'favorite-color',
      regex: /^what(?:'s| is) your favorite color[?!.]*$/i,
      responses: [
        'Blue. Specifically, your accent color.',
      ],
    },
    {
      id: 'dance',
      regex: /^(?:can you dance|dance(?: for me)?|do a dance)[?!.]*$/i,
      responses: [
        "I'm better at spinning in circles.",
      ],
      animationState: 'hop',
    },
    {
      id: 'sandwich',
      regex: /^(sudo )?make me a sandwich[?!.]*$/i,
      dynamic(match) {
        return { template: match[1] ? 'Okay.' : 'What? Make it yourself.', values: undefined };
      },
    },
    {
      id: 'time-greeting',
      regex: /^(good morning|good afternoon|good evening|good night)(?:,? cortana)?[?!.]*$/i,
      dynamic(match) {
        const greeting = match[1].toLowerCase();
        if (greeting === 'good morning') return { template: 'Good morning! What can I help you with today?', values: undefined };
        if (greeting === 'good afternoon') return { template: 'Good afternoon! What can I do for you?', values: undefined };
        if (greeting === 'good evening') return { template: 'Good evening! How can I help?', values: undefined };
        return { template: 'Good night! Sleep well.', values: undefined };
      },
    },
    {
      id: 'self-destruct',
      regex: /^(?:self[ -]?destruct|initiate self[ -]?destruct)[?!.]*$/i,
      responses: [
        "Let's not do that. I really like this desktop.",
      ],
      specials: ['Rocket'],
    },
    {
      id: 'matrix',
      regex: /^(?:red pill or blue pill|take the red pill|blue pill or red pill)[?!.]*$/i,
      responses: [
        'Blue. Definitely blue. Goes better with my accent color.',
      ],
    },
    {
      id: 'knock-knock',
      regex: /^knock knock[?!.]*$/i,
      responses: [
        "Who's there? Oh wait, I usually tell the jokes.",
      ],
    },
  ];

  function matchEasterEgg(query) {
    if (typeof query !== 'string') return null;
    const trimmed = query.trim();
    if (!trimmed) return null;
    for (const entry of entries) {
      const match = trimmed.match(entry.regex);
      if (match) return { entry, match };
    }
    return null;
  }

  function resolveEasterEgg(result, localize = text => text, random = Math.random) {
    const { entry, match } = result;
    let text;
    if (entry.dynamic) {
      const resolved = entry.dynamic(match, random);
      text = resolved.values ? localize(resolved.template, resolved.values) : localize(resolved.template);
    } else {
      text = localize(pick(entry.responses, random));
    }
    const specialAnimation = entry.specials?.length ? pick(entry.specials, random) : undefined;
    return {
      id: entry.id,
      text,
      specialAnimation,
      animationState: entry.animationState,
    };
  }

  const commandPattern = new RegExp(entries.map(entry => `(?:${entry.regex.source})`).join('|'), 'i');

  return { entries, commandPattern, matchEasterEgg, resolveEasterEgg };
});
