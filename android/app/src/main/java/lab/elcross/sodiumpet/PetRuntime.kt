package lab.elcross.sodiumpet

import android.app.Activity

object PetRuntime {
    var service: OverlayService? = null
    val running get() = service?.hasOverlay == true
    private val foregroundScreens = mutableSetOf<Activity>()

    @Suppress("DEPRECATION")
    fun hasScreenOn(displayId: Int) = foregroundScreens.any { it.windowManager.defaultDisplay.displayId == displayId }

    fun screenVisible(activity: Activity, visible: Boolean) {
        if (visible) foregroundScreens.add(activity) else foregroundScreens.remove(activity)
        service?.refreshVisibility()
    }

    fun configChanged() {
        service?.applyConfig()
    }

    fun lyricClosed() = foregroundScreens.filterIsInstance<UiActivity>().forEach { it.refreshLyricControl() }
}
