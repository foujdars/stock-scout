plugins {
    id("com.android.application") version "9.3.0" apply false
}

System.getenv("STOCK_SCOUT_ANDROID_BUILD_DIR")
    ?.takeIf { it.isNotBlank() }
    ?.let { layout.buildDirectory.set(file(it).resolve("root")) }
