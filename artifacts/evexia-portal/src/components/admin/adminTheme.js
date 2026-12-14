export const ADMIN_THEME_KEY = 'evexia.admin.theme';
export const ADMIN_THEMES = {
  classic: 'EVEXIA Classic',
  modern: 'EVEXIA Modern',
};
export const EXPORT_HEADER_COLORS = {
  classic: 'C94A36',
  modern: '187368',
};
export const ADMIN_APPEARANCE_KEY = 'evexia.admin.appearance';
export const ADMIN_APPEARANCES = { light: 'Light', dark: 'Dark' };

export function readAdminTheme() {
  try {
    const saved = window.localStorage.getItem(ADMIN_THEME_KEY);
    return Object.hasOwn(ADMIN_THEMES, saved) ? saved : 'classic';
  } catch {
    return 'classic';
  }
}

export function readExportHeaderColor(theme = readAdminTheme()) {
  return Object.hasOwn(EXPORT_HEADER_COLORS, theme) ? EXPORT_HEADER_COLORS[theme] : EXPORT_HEADER_COLORS.classic;
}

export function exportHeaderStylesXml(theme = readAdminTheme()) {
  const color = readExportHeaderColor(theme);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

export function saveAdminTheme(theme) {
  if (!Object.hasOwn(ADMIN_THEMES, theme)) return;
  try {
    window.localStorage.setItem(ADMIN_THEME_KEY, theme);
  } catch {
    // The active choice still works for this visit when storage is unavailable.
  }
}

export function readAdminAppearance() {
  try {
    const saved = window.localStorage.getItem(ADMIN_APPEARANCE_KEY);
    return Object.hasOwn(ADMIN_APPEARANCES, saved) ? saved : 'light';
  } catch {
    return 'light';
  }
}

export function saveAdminAppearance(appearance) {
  if (!Object.hasOwn(ADMIN_APPEARANCES, appearance)) return;
  try {
    window.localStorage.setItem(ADMIN_APPEARANCE_KEY, appearance);
  } catch {
    // The active choice still works for this visit when storage is unavailable.
  }
}