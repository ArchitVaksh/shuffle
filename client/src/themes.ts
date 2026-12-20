export type TableThemeId = 'baize' | 'velvet' | 'burgundy' | 'espresso'

export interface TableTheme {
  id: TableThemeId
  name: string
  swatch: string
}

export const TABLE_THEMES: TableTheme[] = [
  { id: 'baize', name: 'Heritage Baize', swatch: '#153d2e' },
  { id: 'velvet', name: 'Midnight Velvet', swatch: '#162136' },
  { id: 'burgundy', name: 'Burgundy Parlor', swatch: '#421620' },
  { id: 'espresso', name: 'Espresso Club', swatch: '#2a1f19' },
]

const THEME_KEY = 'shuffle_table_theme'

export function loadSavedTheme(): TableThemeId {
  try {
    const val = localStorage.getItem(THEME_KEY) as TableThemeId | null
    if (val && TABLE_THEMES.some((t) => t.id === val)) {
      return val
    }
    return 'baize'
  } catch {
    return 'baize'
  }
}

export function saveTheme(theme: TableThemeId): void {
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // ignore
  }
}
