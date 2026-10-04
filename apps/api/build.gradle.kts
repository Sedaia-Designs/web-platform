plugins {
  alias(libs.plugins.kotlin.jvm)
  alias(ktorLibs.plugins.ktor)
  alias(libs.plugins.kotlin.serialization)
  id("com.google.cloud.tools.appengine") version "2.8.0"
}

group = "org.sedaiadesigns"
version = "1.0.0"

application {
  mainClass = "io.ktor.server.netty.EngineMain"
}

ktor {
  fatJar {
    archiveFileName.set("sedaia-api-all.jar")
  }
}

appengine {
  stage {
    setArtifact("build/libs/sedaia-api-all.jar")
  }
  deploy {
    projectId = "GCLOUD_CONFIG"
    version = "GCLOUD_CONFIG"
  }
}

kotlin {
  jvmToolchain(21)
}

dependencies {
  implementation(ktorLibs.serialization.kotlinx.json)
  implementation(ktorLibs.server.config.yaml)
  implementation(ktorLibs.server.callLogging)
  implementation(ktorLibs.server.contentNegotiation)
  implementation(ktorLibs.server.core)
  implementation(ktorLibs.server.netty)
  implementation(ktorLibs.server.statusPages)
  implementation(libs.logback.classic)

  testImplementation(kotlin("test-junit5"))
  testImplementation(ktorLibs.server.testHost)
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
  useJUnitPlatform()
}
