plugins {
  alias(libs.plugins.kotlin.jvm)
  alias(ktorLibs.plugins.ktor)
  alias(libs.plugins.kotlin.serialization)
  id("com.google.cloud.tools.appengine") version "2.8.7"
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
  // Compiler plugin: records routes, parameters, typed bodies and KDoc annotations
  // so the OpenAPI document can be assembled from the routing tree at runtime.
  openApi {
    enabled = true
    codeInferenceEnabled = true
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
  implementation("io.ktor:ktor-client-apache:3.6.0")
  implementation("io.ktor:ktor-client-core:3.6.0")
  implementation("io.ktor:ktor-server-auth:3.6.0")
  implementation(ktorLibs.serialization.kotlinx.json)
  implementation(ktorLibs.server.config.yaml)
  implementation(ktorLibs.server.callLogging)
  implementation(ktorLibs.server.contentNegotiation)
  implementation(ktorLibs.server.cors)
  implementation(ktorLibs.server.core)
  implementation(ktorLibs.server.netty)
  implementation(ktorLibs.server.routingOpenapi)
  implementation(ktorLibs.server.statusPages)
  implementation(libs.logback.classic)
  implementation("org.postgresql:postgresql:42.7.14")
  implementation("com.zaxxer:HikariCP:7.1.0")
  implementation(platform("com.google.cloud:libraries-bom:26.90.0"))
  implementation("com.google.cloud:google-cloud-secretmanager")

  testImplementation(kotlin("test-junit5"))
  testImplementation(ktorLibs.server.testHost)
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
  useJUnitPlatform()
  // OpenApiTest compares the generated document with this snapshot, or rewrites it when
  // UPDATE_OPENAPI=1, so both must invalidate the task's up-to-date check.
  inputs.files("openapi.json")
  inputs.property("updateOpenapi", providers.environmentVariable("UPDATE_OPENAPI").orElse(""))
}
