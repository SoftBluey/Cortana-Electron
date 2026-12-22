// SearchUI 14393, in logical pixels. The original panel included the shell's
// input strip. Electron keeps the whole panel inside the usable desktop.
function classicDefaultSize({ bounds, workArea }) {
  return {
    width: Math.min(bounds.width >= 1280 ? 392 : 368, workArea.width),
    height: Math.min(workArea.height, bounds.height <= 600 ? 480 : Math.min(680, bounds.height - 100)),
  };
}

function classicMaxSize({ bounds, workArea }) {
  const min = classicDefaultSize({ bounds, workArea });
  // Match Windows 10's docked panel feel: scale dynamically with the display
  // while keeping desktop space visible beside and above the panel.
  const maxWidth = Math.min(workArea.width, Math.max(min.width, Math.round(workArea.width * 0.5)));
  const maxHeight = Math.min(workArea.height, Math.max(min.height, Math.min(workArea.height - 48, Math.round(workArea.height * 0.92))));
  return { width: maxWidth, height: maxHeight };
}

function clampClassicSize({ bounds, workArea, customSize }) {
  const min = classicDefaultSize({ bounds, workArea });
  const max = classicMaxSize({ bounds, workArea });
  const rawWidth = customSize && Number.isFinite(customSize.width) && customSize.width > 0 ? Math.round(customSize.width) : min.width;
  const rawHeight = customSize && Number.isFinite(customSize.height) && customSize.height > 0 ? Math.round(customSize.height) : min.height;
  return {
    width: Math.max(min.width, Math.min(rawWidth, max.width)),
    height: Math.max(min.height, Math.min(rawHeight, max.height)),
    minWidth: min.width,
    minHeight: min.height,
    maxWidth: max.width,
    maxHeight: max.height,
  };
}

function classicWindowBounds({ bounds, workArea, customSize }) {
  const { width, height } = clampClassicSize({ bounds, workArea, customSize });
  return { x: workArea.x, y: workArea.y + workArea.height - height, width, height };
}

module.exports = { classicDefaultSize, classicMaxSize, clampClassicSize, classicWindowBounds };
