package lab.elcross.sodiumpet

import android.content.Context
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.widget.FrameLayout

class PetOverlayView(context: Context, private val service: OverlayService) : FrameLayout(context) {
    val avatar = NativeAvatarView(context)
    private var startX = 0
    private var startY = 0
    private var moved = false
    private var pinched = false
    private val pinch = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
            pinched = true
            return true
        }
        override fun onScale(detector: ScaleGestureDetector): Boolean {
            service.previewScale(service.currentScale() * detector.scaleFactor)
            return true
        }
        override fun onScaleEnd(detector: ScaleGestureDetector) = service.commitScale()
    })
    private val drag = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent) = true
        override fun onLongPress(e: MotionEvent) { if (!pinched) service.showMenu() }
        override fun onSingleTapUp(e: MotionEvent): Boolean {
            if (!pinched) {
                performClick()
                service.petTapped()
            }
            return true
        }
        override fun onScroll(first: MotionEvent?, e: MotionEvent, dx: Float, dy: Float): Boolean {
            if (first == null || pinched) return false
            moved = true
            service.movePet(startX + (e.rawX - first.rawX).toInt(), startY + (e.rawY - first.rawY).toInt(), false)
            return true
        }
    })

    init {
        contentDescription = context.getString(R.string.pet_content_desc)
        addView(avatar, LayoutParams(-1, -1))
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }

    override fun onInterceptTouchEvent(ev: MotionEvent) = true
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            startX = service.petX
            startY = service.petY
            moved = false
            pinched = false
        }
        if (NativeGame.config.optBoolean("eyeFollow"))
            avatar.lookAt(event.x, event.y)
        pinch.onTouchEvent(event)
        drag.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
            if (moved) service.movePet(service.petX, service.petY, true)
        }
        return true
    }
}
