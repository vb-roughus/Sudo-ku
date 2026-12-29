plugins {
    id("com.android.application")
}

android {
    namespace = "io.github.vbroughus.sudoku"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.vbroughus.sudoku"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"
    }

    // Ein fester Schlüssel im Repo, damit jede gebaute APK (lokal oder aus der CI) die vorherige
    // ohne Deinstallieren ersetzen kann. Er ist öffentlich und nur für direkt installierte APKs
    // gedacht – für den Play Store braucht es einen eigenen, geheimen Schlüssel.
    signingConfigs {
        create("sideload") {
            storeFile = file("sideload.keystore")
            storePassword = "android"
            keyAlias = "sudoku"
            keyPassword = "android"
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("sideload")
        }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("sideload")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
