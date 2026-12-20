export type TableThemeId = 'baize' | 'velvet' | 'burgundy' | 'espresso'

export interface TableTheme {
  id: TableThemeId
  name: string
  swatch: string
}

export const TABLE_THEMES: TableTheme[] = [
  { id: 'baize', name: 'Casino Emerald', swatch: '#174A35' },
  { id: 'velvet', name: 'Midnight Salon', swatch: '#162338' },
  { id: 'burgundy', name: 'Monte Carlo Red', swatch: '#471822' },
  { id: 'espresso', name: 'Walnut Club', swatch: '#35251C' },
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
