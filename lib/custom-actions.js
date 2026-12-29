(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaCustomActions = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const MAX_CUSTOM_ACTIONS = 50;
  const MAX_TRIGGER_LENGTH = 256;
  const MAX_ALIASES = 10;
  const MAX_ACTION_COUNT_PER_SEQUENCE = 20;
  const MAX_VALUE_LENGTH = 4096;
  const MAX_COMMAND_STEP_LENGTH = 500;
  const MIN_WAIT_SECONDS = 0.5;
  const MAX_WAIT_SECONDS = 60;

  const VALID_ACTION_TYPES = new Set([
    'speak',
    'open_app',
    'open_url',
    'play_sound',
    'run_command',
    'wait',
    'cortana_command',
    'click_button',
    'press_key',
  ]);
  const VALID_MATCH_MODES = new Set(['phrase', 'exact']);
  const VALID_CONDITION_TYPES = new Set([
    'day_of_week',
    'time_between',
    'reminders_today_contain',
    'tasks_contain',
  ]);
  const VALID_DAYS = new Set([
    'weekdays', 'weekend',
    'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
  ]);
  const MODIFIER_KEYS = new Map([
    ['ctrl', 'Ctrl'], ['control', 'Ctrl'],
    ['alt', 'Alt'],
    ['shift', 'Shift'],
    ['win', 'Win'], ['meta', 'Win'], ['super', 'Win'],
  ]);
  const NAMED_KEYS = new Map([
    ['space', 'Space'], ['enter', 'Enter'], ['return', 'Enter'], ['escape', 'Escape'], ['esc', 'Escape'],
    ['tab', 'Tab'], ['backspace', 'Backspace'], ['delete', 'Delete'], ['del', 'Delete'], ['insert', 'Insert'],
    ['home', 'Home'], ['end', 'End'], ['pageup', 'PageUp'], ['pagedown', 'PageDown'],
    ['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'],
    ['pause', 'Pause'], ['printscreen', 'PrintScreen'],
    ['volumemute', 'VolumeMute'], ['volumedown', 'VolumeDown'], ['volumeup', 'VolumeUp'],
    ['mediaplaypause', 'MediaPlayPause'], ['medianexttrack', 'MediaNextTrack'],
    ['mediaprevioustrack', 'MediaPreviousTrack'], ['mediastop', 'MediaStop'],
  ]);
  for (let i = 1; i <= 12; i++) NAMED_KEYS.set(`f${i}`, `F${i}`);

  const identity = (text, values) => {
    if (!values) return text;
    return text.replace(/\{(\w+)\}/g, (_, key) => (key in values ? values[key] : `{${key}}`));
  };

  function hasControlChars(str) {
    return typeof str === 'string' && /[\x00-\x1F\x7F]/.test(str);
  }

  function normalizeUrl(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > MAX_VALUE_LENGTH || hasControlChars(trimmed)) return '';
    try {
      const url = new URL(trimmed);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
    } catch (_) {}
    return '';
  }

  function parseWaitSeconds(value) {
    if (typeof value === 'number') {
      return Number.isFinite(value) && value >= MIN_WAIT_SECONDS && value <= MAX_WAIT_SECONDS ? value : null;
    }
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= MIN_WAIT_SECONDS && num <= MAX_WAIT_SECONDS ? num : null;
  }

  function parseAliasesInput(text, primaryTrigger = '') {
    if (typeof text !== 'string') return [];
    const primaryNorm = primaryTrigger.trim().toLowerCase();
    const seen = new Set(primaryNorm ? [primaryNorm] : []);
    const result = [];
    for (const part of text.split(/[,\r\n]+/)) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(trimmed);
    }
    return result;
  }

  function parseClickButton(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 256 || hasControlChars(trimmed)) return null;
    const pipe = trimmed.indexOf('|');
    if (pipe === -1) return { windowTitle: '', buttonName: trimmed };
    const windowTitle = trimmed.slice(0, pipe).trim();
    const buttonName = trimmed.slice(pipe + 1).trim();
    if (!buttonName) return null;
    return { windowTitle, buttonName };
  }

  function parseKeyCombo(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 64 || hasControlChars(trimmed)) return null;
    const rawParts = trimmed.split('+').map(part => part.trim()).filter(Boolean);
    if (rawParts.length === 0 || rawParts.length > 5) return null;
    const modifiers = [];
    const seenMods = new Set();
    let mainKey = '';
    for (let i = 0; i < rawParts.length; i++) {
      const lower = rawParts[i].toLowerCase();
      const mod = MODIFIER_KEYS.get(lower);
      if (mod && i < rawParts.length - 1) {
        if (seenMods.has(mod)) return null;
        seenMods.add(mod);
        modifiers.push(mod);
        continue;
      }
      if (i !== rawParts.length - 1) return null;
      if (NAMED_KEYS.has(lower)) mainKey = NAMED_KEYS.get(lower);
      else if (/^[a-z0-9]$/i.test(rawParts[i])) mainKey = rawParts[i].toUpperCase();
      else return null;
    }
    if (!mainKey) return null;
    return { modifiers, key: mainKey, normalized: [...modifiers, mainKey].join('+') };
  }

  function parseTimeRange(value) {
    if (typeof value !== 'string') return null;
    const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const sh = Number(match[1]), sm = Number(match[2]), eh = Number(match[3]), em = Number(match[4]);
    if (sh > 23 || eh > 23 || sm > 59 || em > 59) return null;
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    const pad = n => String(n).padStart(2, '0');
    return { startMin, endMin, normalized: `${pad(sh)}:${pad(sm)}-${pad(eh)}:${pad(em)}` };
  }

  function validateCondition(condition, localize = identity) {
    if (condition === undefined || condition === null) return { valid: true, error: '' };
    if (typeof condition !== 'object' || Array.isArray(condition)) {
      return { valid: false, error: localize('Invalid condition format.') };
    }
    for (const key of Object.keys(condition)) {
      if (!['type', 'value', 'negate'].includes(key)) {
        return { valid: false, error: localize('Invalid condition format.') };
      }
    }
    if (typeof condition.type !== 'string' || !VALID_CONDITION_TYPES.has(condition.type)) {
      return { valid: false, error: localize('Choose a valid condition.') };
    }
    if (condition.negate !== undefined && typeof condition.negate !== 'boolean') {
      return { valid: false, error: localize('Invalid condition format.') };
    }
    if (typeof condition.value !== 'string' || !condition.value.trim() || condition.value.length > MAX_TRIGGER_LENGTH || hasControlChars(condition.value)) {
      return { valid: false, error: localize('Enter a condition value before saving.') };
    }
    if (condition.type === 'day_of_week' && !VALID_DAYS.has(condition.value.trim().toLowerCase())) {
      return { valid: false, error: localize('Choose a valid day of the week.') };
    }
    if (condition.type === 'time_between' && !parseTimeRange(condition.value)) {
      return { valid: false, error: localize('Enter a 24-hour time range like 09:00-17:00.') };
    }
    return { valid: true, error: '' };
  }

  function sanitizeConditionForSave(condition) {
    if (!condition || !VALID_CONDITION_TYPES.has(condition.type)) return undefined;
    let value = typeof condition.value === 'string' ? condition.value.trim() : '';
    if (condition.type === 'day_of_week') value = value.toLowerCase();
    else if (condition.type === 'time_between') {
      const parsed = parseTimeRange(value);
      if (parsed) value = parsed.normalized;
    }
    const clean = { type: condition.type, value: value.slice(0, MAX_TRIGGER_LENGTH) };
    if (condition.negate === true) clean.negate = true;
    return clean;
  }

  function isSameLocalDay(dateA, dateB) {
    return dateA.getFullYear() === dateB.getFullYear() &&
      dateA.getMonth() === dateB.getMonth() &&
      dateA.getDate() === dateB.getDate();
  }

  function evaluateCondition(condition, { now = new Date(), reminders = [], notebook = {} } = {}) {
    if (!condition || !VALID_CONDITION_TYPES.has(condition.type)) return true;
    let matched = false;
    const rawValue = String(condition.value || '').trim();
    const needle = rawValue.toLowerCase();
    if (condition.type === 'day_of_week') {
      const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const day = now.getDay();
      if (needle === 'weekdays') matched = day >= 1 && day <= 5;
      else if (needle === 'weekend') matched = day === 0 || day === 6;
      else matched = dayNames[day] === needle;
    } else if (condition.type === 'time_between') {
      const range = parseTimeRange(rawValue);
      if (range) {
        const mins = now.getHours() * 60 + now.getMinutes();
        matched = range.startMin <= range.endMin
          ? mins >= range.startMin && mins <= range.endMin
          : mins >= range.startMin || mins <= range.endMin;
      }
    } else if (condition.type === 'reminders_today_contain') {
      if (needle && Array.isArray(reminders)) {
        matched = reminders.some(item => {
          if (!item || typeof item.text !== 'string') return false;
          const when = new Date(item.time);
          return !Number.isNaN(when.getTime()) && isSameLocalDay(when, now) && item.text.toLowerCase().includes(needle);
        });
      }
    } else if (condition.type === 'tasks_contain') {
      if (needle && notebook && typeof notebook === 'object') {
        const texts = [];
        if (Array.isArray(notebook.todos)) {
          for (const todo of notebook.todos) {
            if (todo && !todo.done && typeof todo.text === 'string') texts.push(todo.text);
          }
        }
        if (Array.isArray(notebook.lists)) {
          for (const list of notebook.lists) {
            if (list && Array.isArray(list.items)) {
              for (const item of list.items) {
                if (item && !item.done && typeof item.text === 'string') texts.push(item.text);
              }
            }
          }
        }
        matched = texts.some(text => text.toLowerCase().includes(needle));
      }
    }
    return condition.negate ? !matched : matched;
  }

  function validateStep(step, localize = identity) {
    if (typeof step !== 'object' || step === null || Array.isArray(step)) {
      return { valid: false, error: localize('Invalid action step.') };
    }
    for (const key of Object.keys(step)) {
      if (key !== 'type' && key !== 'value') return { valid: false, error: localize('Invalid action step.') };
    }
    if (typeof step.type !== 'string' || !VALID_ACTION_TYPES.has(step.type)) {
      return { valid: false, error: localize('Unknown action type.') };
    }
    if (typeof step.value !== 'string' || !step.value.trim()) {
      return { valid: false, error: localize('Fill in each step before saving.') };
    }
    if (step.value.length > MAX_VALUE_LENGTH || hasControlChars(step.value)) {
      return { valid: false, error: localize('Step value is too long or contains invalid characters.') };
    }
    if (step.type === 'open_url') {
      if (!normalizeUrl(step.value)) {
        return { valid: false, error: localize('Enter a valid http:// or https:// website address.') };
      }
    } else if (step.type === 'wait') {
      if (parseWaitSeconds(step.value) === null) {
        return { valid: false, error: localize('Enter a wait time between 0.5 and 60 seconds.') };
      }
    } else if (step.type === 'cortana_command') {
      if (step.value.trim().length > MAX_COMMAND_STEP_LENGTH) {
        return { valid: false, error: localize('Cortana commands can be up to 500 characters.') };
      }
    } else if (step.type === 'click_button') {
      if (!parseClickButton(step.value)) {
        return { valid: false, error: localize('Enter a button name (or Window | Button).') };
      }
    } else if (step.type === 'press_key') {
      if (!parseKeyCombo(step.value)) {
        return { valid: false, error: localize('Enter a key or shortcut like Space, Enter, or Ctrl+S.') };
      }
    }
    return { valid: true, error: '' };
  }

  function validateAction(action, localize = identity) {
    if (typeof action !== 'object' || action === null || Array.isArray(action)) {
      return { valid: false, error: localize('Invalid custom actions format.') };
    }
    const allowedKeys = new Set(['trigger', 'actions', 'aliases', 'matchMode', 'enabled', 'condition', 'elseSpeak']);
    for (const key of Object.keys(action)) {
      if (!allowedKeys.has(key)) return { valid: false, error: localize('Invalid custom actions format.') };
    }
    if (typeof action.trigger !== 'string' || !action.trigger.trim()) {
      return { valid: false, error: localize('Enter a trigger phrase.') };
    }
    if (action.trigger.length > MAX_TRIGGER_LENGTH || hasControlChars(action.trigger)) {
      return { valid: false, error: localize('Trigger phrases can be up to 256 characters.') };
    }
    if (action.aliases !== undefined) {
      if (!Array.isArray(action.aliases) || action.aliases.length > MAX_ALIASES) {
        return { valid: false, error: localize('You can add up to 10 alternate phrases.') };
      }
      for (const alias of action.aliases) {
        if (typeof alias !== 'string' || !alias.trim() || alias.length > MAX_TRIGGER_LENGTH || hasControlChars(alias)) {
          return { valid: false, error: localize('Alternate phrases can be up to 256 characters.') };
        }
      }
    }
    if (action.matchMode !== undefined && !VALID_MATCH_MODES.has(action.matchMode)) {
      return { valid: false, error: localize('Invalid custom actions format.') };
    }
    if (action.enabled !== undefined && typeof action.enabled !== 'boolean') {
      return { valid: false, error: localize('Invalid custom actions format.') };
    }
    if (action.condition !== undefined) {
      const condCheck = validateCondition(action.condition, localize);
      if (!condCheck.valid) return condCheck;
    }
    if (action.elseSpeak !== undefined) {
      if (typeof action.elseSpeak !== 'string' || action.elseSpeak.length > MAX_VALUE_LENGTH || hasControlChars(action.elseSpeak)) {
        return { valid: false, error: localize('Fallback reply is too long or contains invalid characters.') };
      }
    }
    if (!Array.isArray(action.actions) || action.actions.length === 0) {
      return { valid: false, error: localize('Add a step for Cortana to carry out.') };
    }
    if (action.actions.length > MAX_ACTION_COUNT_PER_SEQUENCE) {
      return { valid: false, error: localize('Each custom action can have up to 20 steps.') };
    }
    for (let i = 0; i < action.actions.length; i++) {
      const result = validateStep(action.actions[i], localize);
      if (!result.valid) {
        return { valid: false, error: localize('Step {step}: {error}', { step: i + 1, error: result.error }) };
      }
    }
    return { valid: true, error: '' };
  }

  function validateActions(actions, localize = identity) {
    if (!Array.isArray(actions)) return { valid: false, error: localize('Invalid custom actions format.') };
    if (actions.length > MAX_CUSTOM_ACTIONS) {
      return { valid: false, error: localize('You can save up to 50 custom actions.') };
    }
    for (const action of actions) {
      const result = validateAction(action, localize);
      if (!result.valid) return result;
    }
    return { valid: true, error: '' };
  }

  function sanitizeStepForSave(step) {
    const type = step?.type;
    let value = typeof step?.value === 'string' ? step.value.trim() : '';
    if (type === 'open_url') {
      const normalized = normalizeUrl(value);
      if (normalized) value = normalized;
    } else if (type === 'wait') {
      const secs = parseWaitSeconds(value);
      if (secs !== null) value = String(secs);
    } else if (type === 'cortana_command') {
      value = value.slice(0, MAX_COMMAND_STEP_LENGTH);
    } else if (type === 'press_key') {
      const combo = parseKeyCombo(value);
      if (combo) value = combo.normalized;
    } else if (type === 'click_button') {
      const btn = parseClickButton(value);
      if (btn) value = btn.windowTitle ? `${btn.windowTitle} | ${btn.buttonName}` : btn.buttonName;
    } else {
      value = value.slice(0, MAX_VALUE_LENGTH);
    }
    return { type, value };
  }

  function sanitizeActionForSave(action) {
    const trigger = typeof action?.trigger === 'string' ? action.trigger.trim() : '';
    const clean = {
      trigger,
      actions: Array.isArray(action?.actions) ? action.actions.map(sanitizeStepForSave) : [],
    };
    const aliases = Array.isArray(action?.aliases)
      ? parseAliasesInput(action.aliases.join(','), trigger)
      : [];
    if (aliases.length > 0) clean.aliases = aliases;
    if (action?.matchMode === 'exact') clean.matchMode = 'exact';
    if (action?.enabled === false) clean.enabled = false;
    const cond = sanitizeConditionForSave(action?.condition);
    if (cond) {
      clean.condition = cond;
      const elseSpeak = typeof action?.elseSpeak === 'string' ? action.elseSpeak.trim() : '';
      if (elseSpeak) clean.elseSpeak = elseSpeak.slice(0, MAX_VALUE_LENGTH);
    }
    return clean;
  }

  function normalizeTriggerText(text) {
    return String(text || '').trim().replace(/\s+/g, ' ').replace(/[?.!]+$/, '').trim().toLowerCase();
  }

  function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function phraseMatches(queryNorm, triggerNorm) {
    if (!triggerNorm) return false;
    if (queryNorm === triggerNorm) return true;
    const startsWord = /^[\p{L}\p{N}_]/u.test(triggerNorm);
    const endsWord = /[\p{L}\p{N}_]$/u.test(triggerNorm);
    const prefix = startsWord ? '(?<![\\p{L}\\p{N}_])' : '(?:^|\\s)';
    const suffix = endsWord ? '(?![\\p{L}\\p{N}_])' : '(?:$|\\s|[?.!,])';
    return new RegExp(prefix + escapeRegex(triggerNorm) + suffix, 'u').test(queryNorm);
  }

  function getTriggers(action) {
    const triggers = [];
    if (action?.trigger) triggers.push(action.trigger);
    if (Array.isArray(action?.aliases)) {
      for (const alias of action.aliases) {
        if (alias) triggers.push(alias);
      }
    }
    return triggers;
  }

  function matchCustomAction(actions, query) {
    if (!Array.isArray(actions) || typeof query !== 'string') return null;
    const rawLower = query.trim().toLowerCase();
    const normQuery = normalizeTriggerText(query);
    if (!rawLower && !normQuery) return null;

    let best = null;
    let bestExact = false;
    let bestLen = -1;

    for (const action of actions) {
      if (!action || action.enabled === false || !Array.isArray(action.actions) || action.actions.length === 0) continue;
      const exactOnly = action.matchMode === 'exact';
      for (const phrase of getTriggers(action)) {
        const rawTrigger = phrase.trim().toLowerCase();
        const normTrigger = normalizeTriggerText(phrase);
        if (!normTrigger && !rawTrigger) continue;

        const isExact = rawLower === rawTrigger || (normTrigger && normQuery === normTrigger);
        if (isExact) {
          const len = normTrigger.length || rawTrigger.length;
          if (!bestExact || len > bestLen) {
            best = action;
            bestExact = true;
            bestLen = len;
          }
          continue;
        }
        if (exactOnly || bestExact) continue;
        if (phraseMatches(normQuery, normTrigger)) {
          const len = normTrigger.length;
          if (len > bestLen) {
            best = action;
            bestLen = len;
          }
        }
      }
    }
    return best;
  }

  return {
    MAX_CUSTOM_ACTIONS,
    MAX_TRIGGER_LENGTH,
    MAX_ALIASES,
    MAX_ACTION_COUNT_PER_SEQUENCE,
    MAX_VALUE_LENGTH,
    MAX_COMMAND_STEP_LENGTH,
    MIN_WAIT_SECONDS,
    MAX_WAIT_SECONDS,
    VALID_ACTION_TYPES,
    VALID_MATCH_MODES,
    VALID_CONDITION_TYPES,
    VALID_DAYS,
    hasControlChars,
    normalizeUrl,
    parseWaitSeconds,
    parseAliasesInput,
    parseClickButton,
    parseKeyCombo,
    parseTimeRange,
    validateCondition,
    sanitizeConditionForSave,
    evaluateCondition,
    validateStep,
    validateAction,
    validateActions,
    sanitizeStepForSave,
    sanitizeActionForSave,
    getTriggers,
    matchCustomAction,
  };
});
