package lab.elcross.sodiumpet

import android.app.Application

class SodiumPetApp : Application() {
    override fun onCreate() {
        super.onCreate()
        NativeGame.init(this)
        PetMusic.init(this)
    }
}
