plugins { id("com.android.application") }

// A chave fica fora do git. Sem ela, um APK novo não atualiza o que já está instalado.
val signing = rootProject.file(".signing/moneta-widget.p12")

android {
  namespace = "com.moneta.widget"
  compileSdk = 37
  buildToolsVersion = "37.0.0"
  defaultConfig {
    applicationId = "com.moneta.widget"
    minSdk = 31
    targetSdk = 37
    versionCode = 1
    versionName = "1.0.0"
  }
  if (signing.exists()) {
    val secret = rootProject.file(".signing/password").readText().trim()
    signingConfigs.create("local") {
      storeFile = signing
      storePassword = secret
      keyAlias = "moneta-widget"
      keyPassword = secret
    }
    buildTypes.getByName("release").signingConfig = signingConfigs.getByName("local")
  }
  testOptions.unitTests.isIncludeAndroidResources = true
}

dependencies {
  testImplementation("junit:junit:4.13.2")
  testImplementation("org.robolectric:robolectric:4.18.1")
  testImplementation("androidx.test:core:1.7.0")
}
