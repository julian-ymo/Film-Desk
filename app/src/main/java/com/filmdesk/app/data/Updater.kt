package com.filmdesk.app.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** A newer build found on GitHub. */
data class UpdateInfo(
    val build: Int,
    val version: String,
    val notes: List<String>,
    val apkUrl: String,
    val size: Long,
)

/**
 * Checks GitHub Releases for a newer Lumora Film build, downloads it and hands it to
 * Android's installer. Only for copies installed from the GitHub link: app stores update
 * apps themselves.
 */
object Updater {
    private const val LATEST = "https://api.github.com/repos/julian-ymo/Film-Desk/releases/latest"
    private const val APK_NAME = "LumoraFilm.apk"
    private const val DAY = 24L * 60 * 60 * 1000

    private fun prefs(context: Context) = context.getSharedPreferences("updates", Context.MODE_PRIVATE)

    /** This app's build number (the GitHub Actions run that made it). */
    fun installedBuild(context: Context): Int = try {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode.toInt()
        else @Suppress("DEPRECATION") info.versionCode
    } catch (e: Exception) {
        0
    }

    fun installedVersion(context: Context): String = try {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
    } catch (e: Exception) {
        ""
    }

    /** The newer build found by the last check, kept so the bar is still there after a restart. */
    fun lastFound(context: Context): UpdateInfo? = try {
        prefs(context).getString("found", null)?.let { JSONObject(it) }?.let { o ->
            val notes = o.optJSONArray("notes")
            UpdateInfo(
                build = o.getInt("build"), version = o.optString("version"),
                notes = List(notes?.length() ?: 0) { notes!!.optString(it) },
                apkUrl = o.getString("url"), size = o.optLong("size"),
            )
        }?.takeIf { it.build > installedBuild(context) }
    } catch (e: Exception) {
        null
    }

    private fun remember(context: Context, info: UpdateInfo?) {
        val e = prefs(context).edit()
        if (info == null) e.remove("found") else e.putString(
            "found",
            JSONObject().put("build", info.build).put("version", info.version).put("url", info.apkUrl)
                .put("size", info.size).put("notes", org.json.JSONArray(info.notes)).toString(),
        )
        e.apply()
    }

    /** Deletes a downloaded update once it is installed (or older than this app). */
    fun cleanDownloads(context: Context) {
        val have = installedBuild(context)
        File(context.cacheDir, "updates").listFiles()?.forEach { f ->
            val b = f.name.removePrefix("LumoraFilm-").substringBefore('.').toIntOrNull()
            if (b == null || b <= have) f.delete()
        }
    }

    /** True at most once a day, so the app doesn't ask GitHub every time it opens. */
    fun dueForCheck(context: Context): Boolean =
        System.currentTimeMillis() - prefs(context).getLong("lastCheck", 0L) > DAY

    /** The build the user closed the bar for (✕): not shown again until a newer one. */
    fun dismissedBuild(context: Context): Int = prefs(context).getInt("dismissed", 0)

    fun dismiss(context: Context, build: Int) {
        prefs(context).edit().putInt("dismissed", build).apply()
    }

    /** Newest release if it is newer than this app, else null. Throws on network errors. */
    fun check(context: Context): UpdateInfo? {
        val conn = (URL(LATEST).openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 10_000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "LumoraFilm")
        }
        val text = try {
            if (conn.responseCode != 200) return null
            conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
        prefs(context).edit().putLong("lastCheck", System.currentTimeMillis()).apply()
        val o = JSONObject(text)
        val build = o.optString("tag_name").removePrefix("build-").toIntOrNull() ?: return null
        if (build <= installedBuild(context)) { remember(context, null); return null }
        val assets = o.optJSONArray("assets") ?: return null
        var url: String? = null
        var size = 0L
        for (i in 0 until assets.length()) {
            val a = assets.optJSONObject(i) ?: continue
            if (a.optString("name") == APK_NAME) {
                url = a.optString("browser_download_url")
                size = a.optLong("size")
            }
        }
        if (url.isNullOrEmpty()) return null
        val body = o.optString("body")
        // Release notes: a "version: 1.3" line and "- " lines for What's new.
        val version = Regex("(?im)^version:\\s*([0-9][0-9.]*)").find(body)?.groupValues?.get(1) ?: ""
        val notes = body.lines().map { it.trim() }.filter { it.startsWith("- ") }.map { it.removePrefix("- ").trim() }
            .filter { it.isNotEmpty() }.take(8)
        return UpdateInfo(build, version, notes.ifEmpty { listOf("Improvements and bug fixes") }, url, size)
            .also { remember(context, it) }
    }

    private fun apkFile(context: Context, build: Int) =
        File(File(context.cacheDir, "updates").apply { mkdirs() }, "LumoraFilm-$build.apk")

    /** Downloads the new APK (reports 0..1 progress). Returns the file, or throws. */
    fun download(context: Context, info: UpdateInfo, onProgress: (Float) -> Unit): File {
        val out = apkFile(context, info.build)
        if (out.exists() && info.size > 0 && out.length() == info.size) return out
        // Old downloads are no longer needed.
        out.parentFile?.listFiles()?.forEach { if (it != out) it.delete() }
        val tmp = File(out.path + ".part")
        val conn = (URL(info.apkUrl).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "LumoraFilm")
        }
        try {
            if (conn.responseCode != 200) error("Download failed (${conn.responseCode})")
            val total = conn.contentLengthLong.takeIf { it > 0 } ?: info.size
            conn.inputStream.use { input ->
                tmp.outputStream().use { output ->
                    val buf = ByteArray(64 * 1024)
                    var done = 0L
                    var shown = -1f
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        output.write(buf, 0, n)
                        done += n
                        if (total > 0) {
                            val p = (done / total.toFloat()).coerceIn(0f, 1f)
                            if (p - shown >= 0.01f || p >= 1f) { shown = p; onProgress(p) }
                        }
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
        if (!tmp.renameTo(out)) { tmp.delete(); error("Couldn't save the update") }
        return out
    }

    /** False when Android needs the user to allow installs from Lumora Film first. */
    fun canInstall(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

    /** Opens the setting "Install unknown apps" for Lumora Film. */
    fun openInstallPermission(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        context.startActivity(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    /** Hands the downloaded APK to Android's installer ("Update this app?"). */
    fun install(context: Context, apk: File) {
        val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", apk)
        context.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }
}
