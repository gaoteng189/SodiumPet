import com.android.build.api.artifact.SingleArtifact
import java.util.zip.ZipFile

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Compile R1's Java bindings and Framework together for the ARMv7 backend.
val modernSdk = providers.gradleProperty("cubismSdk").orElse(providers.environmentVariable("CUBISM_JAVA_SDK"))
    .getOrElse("CubismSdkForJava")
val sdk = rootProject.file(providers.gradleProperty("legacyCubismSdk").orElse(providers.environmentVariable("CUBISM_LEGACY_SDK"))
    .getOrElse(rootProject.file(modernSdk).resolveSibling("CubismSdkForJava-5-r.1").path))
val core = sdk.resolve("Core/android/Live2DCubismCore.aar")
val shared = tasks.register<Sync>("collectRendererSources") {
    from(rootProject.file("app/src/main/java")) {
        include("**/NativeAvatarRenderer.kt", "**/AvatarFiles.kt", "**/PetAvatarRenderer.kt")
    }
    into(layout.buildDirectory.dir("generated/renderer"))
}
android {
    namespace = "lab.elcross.sodiumpet.legacy"
    compileSdk = 35
    defaultConfig { minSdk = 26 }
    sourceSets["main"].java.srcDir(shared.map { it.destinationDir })
    sourceSets["main"].java.srcDir(sdk.resolve("Framework/framework/src/main/java"))
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
tasks.named("preBuild") {
    dependsOn(shared)
    doFirst { check(core.isFile) { "Set CUBISM_LEGACY_SDK to the official Cubism SDK for Java 5 R1 directory" } }
}
dependencies { implementation(files(core)) }

val rendererDex = configurations.create("rendererDex") { isCanBeResolved = false }
androidComponents.onVariants(androidComponents.selector().withBuildType("release")) { variant ->
    val apk = variant.artifacts.get(SingleArtifact.APK)
    val extract = tasks.register("extractRendererDex") {
        inputs.dir(apk)
        val output = layout.buildDirectory.file("embedded/cubism-armv7.dex")
        outputs.file(output)
        doLast {
            val file = apk.get().asFile.listFiles { f -> f.extension == "apk" }!!.single()
            ZipFile(file).use { zip ->
                check(zip.getEntry("classes2.dex") == null) { "Expected a single renderer dex" }
                output.get().asFile.apply {
                    parentFile.mkdirs()
                    zip.getInputStream(zip.getEntry("classes.dex")).use { input -> outputStream().use(input::copyTo) }
                }
            }
        }
    }
    artifacts.add(rendererDex.name, layout.buildDirectory.file("embedded/cubism-armv7.dex")) { builtBy(extract) }
}
