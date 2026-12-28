plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.harutodo.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.harutodo.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 24
        versionName = "1.0.23"
    }

    signingConfigs {
        getByName("debug") {
            storeFile = file("harutodo-debug.p12")
            storeType = "PKCS12"
            storePassword = "harutodo123"
            keyAlias = "harutododebug"
            keyPassword = "harutodo123"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    testImplementation("junit:junit:4.13.2")
}
