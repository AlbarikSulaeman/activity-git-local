const WIDGET_MARGIN = 24;
const MIN_OVERLAP_WIDTH = 80;
const MIN_OVERLAP_HEIGHT = 60;

function isValidRect(rect) {
  return Boolean(rect) &&
    typeof rect === 'object' &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0;
}

function isValidSize(size) {
  return Boolean(size) &&
    typeof size === 'object' &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0;
}

function clamp(value, min, max) {
  const upper = Math.max(min, max);
  return Math.min(Math.max(value, min), upper);
}

function defaultPosition(workArea, size, margin = WIDGET_MARGIN) {
  const gap = Number.isFinite(margin) ? margin : WIDGET_MARGIN;
  return {
    x: Math.round(workArea.x + workArea.width - size.width - gap),
    y: Math.round(workArea.y + workArea.height - size.height - gap),
  };
}

function overlapSize(position, size, area) {
  const width = Math.min(position.x + size.width, area.x + area.width) - Math.max(position.x, area.x);
  const height = Math.min(position.y + size.height, area.y + area.height) - Math.max(position.y, area.y);
  return { width: Math.max(0, width), height: Math.max(0, height) };
}

function ensureVisible(saved, size, workAreas, primaryWorkArea) {
  const areas = (Array.isArray(workAreas) ? workAreas : []).filter(isValidRect);
  const primary = isValidRect(primaryWorkArea) ? primaryWorkArea : areas[0];
  if (!primary || !isValidSize(size)) return { x: 0, y: 0 };

  const savedValid = Boolean(saved) &&
    typeof saved === 'object' &&
    Number.isFinite(saved.x) &&
    Number.isFinite(saved.y);

  if (savedValid) {
    const position = { x: saved.x, y: saved.y };
    let target = null;
    let bestOverlap = -1;

    for (const area of areas) {
      const overlap = overlapSize(position, size, area);
      if (overlap.width < MIN_OVERLAP_WIDTH || overlap.height < MIN_OVERLAP_HEIGHT) continue;
      const score = overlap.width * overlap.height;
      if (score > bestOverlap) {
        bestOverlap = score;
        target = area;
      }
    }

    if (target) {
      return {
        x: Math.round(clamp(position.x, target.x, target.x + target.width - size.width)),
        y: Math.round(clamp(position.y, target.y, target.y + target.height - size.height)),
      };
    }
  }

  return defaultPosition(primary, size);
}

function placeSettingsAbove(widgetBounds, settingsSize, workArea) {
  const desiredY = widgetBounds.y + widgetBounds.height - settingsSize.height;
  const position = ensureVisible(
    { x: widgetBounds.x, y: desiredY },
    settingsSize,
    [workArea],
    workArea
  );
  return {
    x: position.x,
    y: position.y,
    width: settingsSize.width,
    height: settingsSize.height,
  };
}

module.exports = {
  WIDGET_MARGIN,
  defaultPosition,
  ensureVisible,
  placeSettingsAbove,
};
