import type { FontKind } from './index'

/** Package paths of the bundled substitute fonts (OFL-1.1), shared by the browser loader and tests. */
export const FONT_FILES: Record<FontKind, string> = {
  sans: '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf',
  'sans-bold': '@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf',
  serif: '@expo-google-fonts/noto-serif/400Regular/NotoSerif_400Regular.ttf',
  'serif-bold': '@expo-google-fonts/noto-serif/700Bold/NotoSerif_700Bold.ttf',
  arimo: '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf',
  'arimo-bold': '@expo-google-fonts/arimo/700Bold/Arimo_700Bold.ttf',
  tinos: '@expo-google-fonts/tinos/400Regular/Tinos_400Regular.ttf',
  'tinos-bold': '@expo-google-fonts/tinos/700Bold/Tinos_700Bold.ttf',
  carlito: '@expo-google-fonts/carlito/400Regular/Carlito_400Regular.ttf',
  'carlito-bold': '@expo-google-fonts/carlito/700Bold/Carlito_700Bold.ttf',
}
