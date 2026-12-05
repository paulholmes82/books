package xyz.paulholmes.readscolors

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Android 12+ makes tonal palettes from the wallpaper (Material You). This hands
// them to JavaScript as "accent1_600" → "#RRGGBB"; the app builds its theme from them.
class ReadsColorsModule : Module() {
  private val groups = listOf("accent1", "accent2", "accent3", "neutral1", "neutral2")
  private val shades = listOf(0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000)

  override fun definition() = ModuleDefinition {
    Name("ReadsColors")

    Function("getPalette") {
      palette()
    }
  }

  private fun palette(): Map<String, String>? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
    val context = appContext.reactContext ?: return null
    val out = mutableMapOf<String, String>()
    for (group in groups) {
      for (shade in shades) {
        val id = context.resources.getIdentifier("system_${group}_$shade", "color", "android")
        if (id != 0) out["${group}_$shade"] = String.format("#%06X", 0xFFFFFF and context.getColor(id))
      }
    }
    return if (out.isEmpty()) null else out
  }
}
