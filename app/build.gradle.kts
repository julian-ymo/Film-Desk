plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.filmdesk.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.filmdesk.app"
        // Android 7.0+ — covers about 97% of active Android phones and tablets.
        minSdk = 24
        targetSdk = 35
        // Build number = the GitHub Actions run (build-67 → 67), so every new build is newer
        // and the in-app update check can compare. Local builds are 1.
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        // The V-number: change it for a bigger release.
        versionName = "1.3.1"
        vectorDrawables { useSupportLibrary = true }
        // RAW support (LibRaw) is native code: built for phones (arm64, armv7) and x86_64 emulators.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        externalNativeBuild { cmake { arguments += listOf("-DANDROID_STL=c++_shared") } }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    // One fixed key (kept in the repo) so every new build installs over the old app and keeps
    // your Studio, recipes and presets. Anyone with the repo can sign with it too.
    signingConfigs {
        create("filmdesk") {
            storeFile = file("filmdesk-release.jks")
            storePassword = "filmdesk"
            keyAlias = "filmdesk"
            keyPassword = "filmdesk"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("filmdesk")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    buildFeatures { compose = true }

    packaging {
        resources { excludes += "/META-INF/{AL2.0,LGPL2.1}" }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.exifinterface:exifinterface:1.3.7")
    implementation("androidx.heifwriter:heifwriter:1.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
