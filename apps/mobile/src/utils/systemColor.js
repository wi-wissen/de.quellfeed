import { Capacitor, registerPlugin } from '@capacitor/core'

const SystemColor = registerPlugin('SystemColor')

/**
 * The colour Android derives from the wallpaper ("Material You", Android 12 and newer), as
 * { light, dark }. null wherever there is none, which hides the setting.
 */
export async function getSystemAccent() {
  if (Capacitor.getPlatform() !== 'android') return null
  try {
    const { light, dark } = await SystemColor.getAccent()
    return light && dark ? { light, dark } : null
  } catch {
    return null
  }
}
