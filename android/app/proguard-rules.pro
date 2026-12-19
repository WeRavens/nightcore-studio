# Project-specific ProGuard / R8 rules for NIGHTCORE STUDIO (Capacitor 9)

# Preserve annotations, generics, and JS bridge metadata
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,JavascriptInterface
-keepattributes SourceFile,LineNumberTable

# Preserve Capacitor core bridge, plugin annotations, and plugin methods
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public *;
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve Capacitor official plugins used by the app
-keep class com.capacitorjs.plugins.** { *; }

# Preserve application entry point
-keep class com.weravens.nightcorestudio.** { *; }

# Silence harmless optional reference warnings from Capacitor internals
-dontwarn com.getcapacitor.**
-dontwarn org.apache.cordova.**
