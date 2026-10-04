import org.gradle.api.initialization.resolve.RepositoriesMode

pluginManagement {
  repositories {
    mavenCentral()
    gradlePluginPortal()
  }
  resolutionStrategy {
    eachPlugin {
      if (requested.id.id.startsWith("com.google.cloud.tools.appengine")) {
        useModule("com.google.cloud.tools:appengine-gradle-plugin:${requested.version}")
      }
    }
  }
}

plugins {
  id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

dependencyResolutionManagement {
  @Suppress("UnstableApiUsage")
  repositoriesMode.set(RepositoriesMode.PREFER_SETTINGS)

  @Suppress("UnstableApiUsage")
  repositories {
    mavenCentral()
  }
  versionCatalogs {
    create("ktorLibs").from("io.ktor:ktor-version-catalog:3.5.2")
  }
}

rootProject.name = "sedaia-api"
