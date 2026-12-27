package app.notely.securewindow

import android.view.WindowManager
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SecureWindowModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NotelySecureWindow")

    AsyncFunction("setSecure") { secure: Boolean ->
      val window = appContext.throwingActivity.window
      if (secure) {
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      } else {
        window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
      }
    }.runOnQueue(Queues.MAIN)
  }
}
