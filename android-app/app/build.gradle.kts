plugins {
    id("com.android.application")
}

System.getenv("STOCK_SCOUT_ANDROID_BUILD_DIR")
    ?.takeIf { it.isNotBlank() }
    ?.let { layout.buildDirectory.set(file(it).resolve("app")) }

android {
    namespace = "com.foujdars.stockscout"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.foujdars.stockscout"
        minSdk = 29
        targetSdk = 36
        versionCode = 2
        versionName = "1.0.1"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
