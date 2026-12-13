(function () {
const DEFAULT_SNOOZE_MINUTES = 5;
const MAX_SNOOZE_MINUTES = 30 * 24 * 60;
const i18n = () => (typeof module === 'object' && module.exports ? require('./i18n') : globalThis.CortanaI18n);

function parseAlertCommand(query) {
  const text = query.trim().toLowerCase().replace(/[.!?]+$/, '')
    .replace(/^snooze(?: (?:the |this |my )?(?:alarm|alert|timer|reminder))? (?:for )?(.+? mins?|.+? minutes?)$/, 'snooze for $1')
    .replace(/^(?:give me |snooze for )?([a-z0-9-]+(?: [a-z-]+)?) more minutes?$/, 'snooze for $1 minutes')
    .replace(/^snooze for a minute$/, 'snooze for 1 minute')
    .replace(/^(?:turn off|stop|dismiss) (?:it|the ringing)$/, 'dismiss');
  if (/^(?:please )?(?:stop|dismiss|silence|deactivate)(?: (?:the |this |my )?(?:alarm|alert|timer|reminder))?(?: please)?$/.test(text)) {
    return { action: 'dismiss' };
  }
  if (/^(?:please )?snooze(?: (?:the |this |my )?(?:alarm|alert|timer|reminder))?(?: please)?$/.test(text)) {
    return { action: 'snooze', minutes: String(DEFAULT_SNOOZE_MINUTES) };
  }
  if (!/^(?:please )?snooze for(?: |$)/.test(text)) return null;
  const duration = text.match(/^(?:please )?snooze for (.+?) (?:minutes?|mins?)(?: please)?$/);
  return { action: 'snooze', minutes: duration?.[1] || '' };
}

function createAlerts({ onChange, snooze }) {
  const queue = [];
  let saving = false;
  const state = () => ({ alert: queue[0] || null, waiting: Math.max(0, queue.length - 1) });
  const publish = () => onChange(state());

  function advance() {
    queue.shift();
    publish();
  }

  return {
    state,
    add(alert) {
      if (!saving && queue[0]?.played) queue.shift();
      queue.push({ ...alert, played: false });
      publish();
    },
    finishChime(id) {
      const alert = queue[0];
      if (!alert || alert.id !== id || alert.loop || alert.played) return;
      alert.played = true;
      if (queue.length > 1 && !saving) advance();
      else publish();
    },
    dismissRinging() {
      if (saving) return Boolean(queue[0]);
      if (!queue[0] || queue[0].played) return false;
      advance();
      return true;
    },
    async act({ id, action, minutes } = {}) {
      const alert = queue[0];
      if (!alert || alert.id !== id) return { success: false, error: i18n().localize('That alert has already ended.') };
      if (saving) return { success: false, error: i18n().localize('Cortana is already saving a snooze.') };
      if (action === 'dismiss') {
        advance();
        return { success: true };
      }
      if (action !== 'snooze' || !Number.isSafeInteger(minutes) || minutes < 1 || minutes > MAX_SNOOZE_MINUTES) {
        return { success: false, error: i18n().localize('Enter a snooze duration from 1 minute to 30 days.') };
      }

      saving = true;
      try {
        const result = await snooze(alert, minutes);
        if (result.success) advance();
        return result;
      } catch (_) {
        return { success: false, error: i18n().localize('Cortana could not save the snooze. Try again.') };
      } finally {
        saving = false;
      }
    },
  };
}

const alerts = { DEFAULT_SNOOZE_MINUTES, MAX_SNOOZE_MINUTES, parseAlertCommand, createAlerts };
if (typeof module === 'object' && module.exports) module.exports = alerts;
else globalThis.CortanaAlerts = alerts;
})();
