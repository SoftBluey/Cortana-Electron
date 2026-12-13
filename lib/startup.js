const { localize } = require('./i18n');

// Read Windows' current choice without undoing it when Cortana launches.
function createStartup(app, { platform = process.platform, executable = process.execPath,
  name = 'com.blueysoft.cortana-electron', store = process.windowsStore, diagnostic = false } = {}) {
  const options = { path: executable, args: ['--hidden'] };
  const supported = ['win32', 'linux'].includes(platform) && app.isPackaged && !store && !diagnostic;
  const linux = platform === 'linux';
  let queue = Promise.resolve();
  function status() {
    if (!supported) return { supported: false, state: 'unsupported', enabled: false,
      message: store ? localize('Start with Windows is available in the .exe installation.')
        : linux ? localize('Start at sign-in is available in the installed app.') : localize('Start with Windows is available in the installed app.') };
    try {
      // Electron parses this lookup as a command line. Unquoted paths containing
      // spaces find no launchItems, even when registration succeeds.
      const state = app.getLoginItemSettings(platform === 'win32' ? { ...options, path: `"${executable}"` } : options);
      const item = state.launchItems.find(item => item.name === name && item.scope === 'user');
      return { supported: true, state: item ? (item.enabled ? 'enabled' : 'disabled') : 'unregistered',
        registered: !!item, enabled: item?.enabled === true, ...(item?.targetChanged && { targetChanged: true }) };
    } catch (_) { return { supported: true, state: 'error', enabled: null,
      error: linux ? localize("Could not read Linux startup settings. Try again or check your desktop's autostart settings.")
        : localize('Could not read Windows startup settings. Try again or check Startup apps in Windows Settings.') }; }
  }
  function set(enabled, openAtLogin = enabled) {
    if (!supported) return status();
    try {
      app.setLoginItemSettings({ ...options, name, openAtLogin, enabled });
      const result = status();
      if (!result.error && (result.enabled !== enabled || result.targetChanged)) result.error = linux
        ? localize("Linux did not change Cortana's startup setting. Try again or check your desktop's autostart settings.")
        : localize("Windows did not change Cortana's startup setting. Try again or check Startup apps in Windows Settings.");
      return result;
    } catch (_) { return { ...status(), error: linux
      ? localize("Could not change Linux startup settings. Try again or check your desktop's autostart settings.")
      : localize('Could not change Windows startup settings. Try again or check Startup apps in Windows Settings.') }; }
  }
  function reconcile(preference) {
    const current = status();
    if (!supported || current.error) return current;
    // Retarget stale Linux entries while respecting a desktop-disabled entry.
    // An unknown (null) preference keeps the registration as it is, apart from retargeting.
    if (preference == null) return current.targetChanged ? set(current.enabled, true) : current;
    if (preference && !current.registered) return set(true);
    if (!preference && current.registered) return set(false);
    if (preference && current.targetChanged) return set(current.enabled, true);
    return current;
  }
  // Keep the Windows entry and saved preference together. On disk failure,
  // restore even an externally disabled registration, rather than losing it.
  function change(enabled, save) {
    const operation = async () => {
      const before = status();
      if (!before.supported || before.error) return before;
      const result = set(enabled);
      if (result.error) return result;
      const saved = await save({ openAtLogin: enabled });
      if (saved.success) return result;
      try {
        app.setLoginItemSettings({ ...options, name, openAtLogin: before.registered, enabled: before.enabled });
      } catch (_) { /* Report the actual resulting state below. */ }
      const restored = status();
      const rolledBack = !restored.error && restored.registered === before.registered && restored.enabled === before.enabled;
      return { ...restored, error: rolledBack
        ? localize('Could not save the startup preference. Your previous Windows setting has been kept. Check the data folder and try again.')
        : localize('Windows startup changed, but the preference could not be saved or restored. Check Startup apps in Windows Settings before restarting Cortana.') };
    };
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }
  return { status, set, reconcile, change };
}
module.exports = { createStartup };
