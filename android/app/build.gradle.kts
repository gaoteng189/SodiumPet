import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 签名信息放在 android/keystore.properties（已在 .gitignore 中排除），缺失时打未签名包
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) }
}

// The official distribution includes both the Java Framework sources and native Core AAR.
val cubismSdk = rootProject.file(
    providers.gradleProperty("cubismSdk").orElse(providers.environmentVariable("CUBISM_JAVA_SDK"))
        .getOrElse("CubismSdkForJava")
)
val cubismCore = cubismSdk.resolve("Core/android/Live2DCubismCore.aar")
val cubismSources = cubismSdk.resolve("Framework/framework/src/main")
val legacySdk = rootProject.file(providers.gradleProperty("legacyCubismSdk").orElse(providers.environmentVariable("CUBISM_LEGACY_SDK"))
    .getOrElse(cubismSdk.resolveSibling("CubismSdkForJava-5-r.1").path))
val legacyCore = legacySdk.resolve("Core/android/Live2DCubismCore.aar")
// R1 只用于 ARMv7 渲染器：装了 R1 才把 legacy dex 打进 assets，
// 没装时 assembleDebug 仍可跑，含 ARMv7 的 release 会在 preBuild 里明确报错。
val legacyAvailable = legacyCore.isFile
val legacyRenderer = configurations.create("legacyRenderer") { isCanBeConsumed = false }
val armv7Libs = tasks.register<Sync>("prepareArmv7Libraries") {
    onlyIf { legacyAvailable }
    from(zipTree(legacyCore)) { include("jni/armeabi-v7a/*.so") }
    into(layout.buildDirectory.dir("generated/legacyCore"))
}

// 更新服务器地址与用印：密码不进仓库，靠 local.properties / -PupdateToken / UPDATE_TOKEN 注入
val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val updateServer = providers.gradleProperty("updateServer").orElse(providers.environmentVariable("UPDATE_SERVER"))
    .getOrElse("http://154.40.44.223:38733")
val updateToken = providers.gradleProperty("updateToken").orElse(providers.environmentVariable("UPDATE_TOKEN"))
    .getOrElse(localProps.getProperty("updateToken", ""))
val buildingRelease = gradle.startParameter.taskNames.any { it.contains("Release", ignoreCase = true) }
// ARMv8 包不含 R1 渲染器，只构建它时不必要求 R1 就位。
val assembling = gradle.startParameter.taskNames.filter { it.contains("ssemble", ignoreCase = true) }
val releaseNeedsLegacy = buildingRelease &&
    (assembling.isEmpty() || assembling.any { !it.contains("armv8", ignoreCase = true) })
if (buildingRelease && updateToken.isBlank()) {
    logger.warn("警告：没有配置 UPDATE_TOKEN / local.properties 的 updateToken，打出来的包无法通过更新服务器鉴权")
}

val petAssets = tasks.register<Sync>("preparePetAssets") {
    from(rootProject.file("../assets")) { include("skins/**", "stickers/**") }
    from(cubismSources.resolve("assets"))
    into(layout.buildDirectory.dir("generated/petAssets"))
}

// R1 的 dex 只有含 ARMv7 的包才用得到，单独生成一份资源目录，只挂到 armv7 / universal。
val legacyAssets = tasks.register<Sync>("prepareLegacyRenderer") {
    from(legacyRenderer)
    into(layout.buildDirectory.dir("generated/legacyRenderer"))
}

android {
    namespace = "lab.elcross.sodiumpet"
    sourceSets["main"].java.srcDir(cubismSources.resolve("java"))
    sourceSets["main"].jniLibs.srcDir(armv7Libs.map { it.destinationDir.resolve("jni") })
    sourceSets["main"].assets.setSrcDirs(listOf(petAssets.map { it.destinationDir }))
    compileSdk = 35

    // ABI 分包改用品味实现：splits 产出的多个 APK 共用同一份 assets，
    // 无法让 ARMv8 包丢掉只有 ARMv7 才会加载的 cubism-armv7.dex。
    flavorDimensions += "abi"
    productFlavors {
        create("armv7") {
            dimension = "abi"
            ndk { abiFilters += "armeabi-v7a" }
        }
        create("armv8") {
            dimension = "abi"
            ndk { abiFilters += "arm64-v8a" }
        }
        create("universal") {
            dimension = "abi"
        }
    }
    sourceSets.getByName("armv7").assets.srcDir(legacyAssets.map { it.destinationDir })
    sourceSets.getByName("universal").assets.srcDir(legacyAssets.map { it.destinationDir })

    defaultConfig {
        applicationId = "lab.elcross.sodiumpet"
        minSdk = 26
        targetSdk = 35
        versionCode = 10
        versionName = "0.5.0"
        buildConfigField("String", "UPDATE_SERVER", "\"$updateServer\"")
        buildConfigField("String", "UPDATE_TOKEN", "\"$updateToken\"")
    }

    signingConfigs {
        if (keystoreProps.isNotEmpty()) {
            create("release") {
                storeFile = file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystoreProps.isNotEmpty()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        // The ARMv7 renderer's class loader loads its JNI library from nativeLibraryDir.
        jniLibs.useLegacyPackaging = true
        resources.excludes += setOf("META-INF/AL2.0", "META-INF/LGPL2.1")
    }
}

tasks.named("preBuild") {
    dependsOn(petAssets, armv7Libs, legacyAssets)
    doFirst {
        check(cubismCore.isFile && cubismSources.resolve("java").isDirectory) {
            "Set CUBISM_JAVA_SDK or -PcubismSdk to the extracted Cubism 5 SDK for Java R5 folder: https://www.live2d.com/en/sdk/download/java/"
        }
        if (releaseNeedsLegacy) {
            check(legacyAvailable) {
                "Set CUBISM_LEGACY_SDK or -PlegacyCubismSdk to the extracted Cubism 5 SDK for Java R1 folder（ARMv7 包需要它）: https://www.live2d.com/en/sdk/download/java/"
            }
        }
    }
}

dependencies {
    if (legacyAvailable) {
        add(legacyRenderer.name, project(mapOf("path" to ":legacy-cubism", "configuration" to "rendererDex")))
    }
    implementation(files(cubismCore))
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.10.0")
    implementation("org.iq80.leveldb:leveldb:0.12")
    implementation("com.google.guava:listenablefuture:9999.0-empty-to-avoid-conflict-with-guava")
    implementation("org.iq80.snappy:snappy:0.4")
}
