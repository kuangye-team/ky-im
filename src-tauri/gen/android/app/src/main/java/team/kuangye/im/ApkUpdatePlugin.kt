package team.kuangye.im

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import androidx.core.content.pm.PackageInfoCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread

private const val STORAGE = Manifest.permission.WRITE_EXTERNAL_STORAGE
private const val APK_TYPE = "application/vnd.android.package-archive"

@InvokeArg
class ApkDownloadArgs {
    lateinit var version: String
    lateinit var url: String
    lateinit var progress: Channel
}

@TauriPlugin(permissions = [Permission(strings = [STORAGE], alias = "storage")])
class ApkUpdatePlugin(private val host: Activity) : Plugin(host) {
    @Suppress("DEPRECATION")
    private fun isUpdate(file: File, version: String): Boolean {
        val pm = host.packageManager
        // GET_SIGNATURES also works on API 24 and returns the original signer after key rotation.
        val candidate = pm.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNATURES) ?: return false
        val installed = pm.getPackageInfo(host.packageName, PackageManager.GET_SIGNATURES)
        val signers = installed.signatures?.toSet().orEmpty()
        return candidate.packageName == installed.packageName && candidate.versionName == version &&
            PackageInfoCompat.getLongVersionCode(candidate) > PackageInfoCompat.getLongVersionCode(installed) &&
            signers.isNotEmpty() && signers == candidate.signatures?.toSet()
    }

    private fun fetch(args: ApkDownloadArgs, file: File) {
        var url = URL(args.url)
        repeat(6) {
            require(url.protocol == "https" && url.userInfo == null)
            val connection = url.openConnection() as HttpsURLConnection
            try {
                connection.connectTimeout = 15_000
                connection.readTimeout = 30_000
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("Accept-Encoding", "identity")
                when (connection.responseCode) {
                    301, 302, 303, 307, 308 -> {
                        url = URL(url, requireNotNull(connection.getHeaderField("Location")))
                    }
                    200 -> {
                        val length = connection.contentLengthLong
                        var bytes = 0L
                        var lastPercent = -1
                        connection.inputStream.use { input ->
                            file.outputStream().use { output ->
                                val buffer = ByteArray(64 * 1024)
                                while (true) {
                                    val count = input.read(buffer)
                                    if (count < 0) break
                                    output.write(buffer, 0, count)
                                    bytes += count
                                    if (length > 0) {
                                        val percent = (bytes * 100 / length).toInt()
                                        if (percent > lastPercent && percent < 100) {
                                            args.progress.send(JSObject().put("percent", percent))
                                            lastPercent = percent
                                        }
                                    }
                                }
                            }
                        }
                        require(bytes > 0 && (length < 0 || bytes == length))
                        return
                    }
                    else -> error("APK download failed")
                }
            } finally {
                connection.disconnect()
            }
        }
        error("Too many redirects")
    }

    @RequiresApi(29)
    private fun saveToDownloads(file: File, name: String): String {
        val resolver = host.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, APK_TYPE)
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
        try {
            checkNotNull(resolver.openOutputStream(uri)).use { output ->
                file.inputStream().use { check(it.copyTo(output) == file.length()) }
            }
            values.clear()
            values.put(MediaStore.MediaColumns.IS_PENDING, 0)
            check(resolver.update(uri, values, null, null) == 1)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
        // MediaStore resolves name collisions when the pending file becomes visible.
        return resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: name
    }

    @Suppress("DEPRECATION")
    private fun saveLegacy(file: File, name: String): String {
        val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        downloads.mkdirs()
        val partial = File.createTempFile(".ky-im-", ".part", downloads)
        try {
            file.inputStream().use { input ->
                partial.outputStream().use { check(input.copyTo(it) == file.length()) }
            }
            var target = File(downloads, name)
            var suffix = 1
            while (!target.createNewFile()) {
                target = File(downloads, "${name.removeSuffix(".apk")} (${suffix++}).apk")
            }
            if (!partial.renameTo(target)) {
                target.delete()
                error("Could not save update")
            }
            host.getSystemService(DownloadManager::class.java).addCompletedDownload(
                target.name, target.name, false, APK_TYPE, target.path, target.length(), false
            )
            return target.name
        } finally {
            partial.delete()
        }
    }

    @Command
    fun download(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < 29 && host.checkSelfPermission(STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("storage", invoke, "storageResult")
            return
        }
        storageResult(invoke)
    }

    @PermissionCallback
    fun storageResult(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < 29 && host.checkSelfPermission(STORAGE) != PackageManager.PERMISSION_GRANTED) {
            invoke.reject("Storage permission denied", "STORAGE_DENIED")
            return
        }
        thread(name = "apk-download") {
            try {
                val args = invoke.parseArgs(ApkDownloadArgs::class.java)
                require(args.version.matches(Regex("""[0-9]{1,4}\.[0-9]{1,3}\.[0-9]{1,3}""")))
                val file = File.createTempFile("update-", ".apk", host.cacheDir)
                try {
                    fetch(args, file)
                    args.progress.send(JSObject().put("percent", 100))
                    if (!isUpdate(file, args.version)) {
                        invoke.reject("APK does not match the requested update", "INVALID_APK")
                        return@thread
                    }
                    val name = "ky-im-${args.version}-android-universal.apk"
                    val saved = if (Build.VERSION.SDK_INT >= 29) saveToDownloads(file, name) else saveLegacy(file, name)
                    invoke.resolve(JSObject().put("name", saved))
                } finally {
                    file.delete()
                }
            } catch (e: Exception) {
                invoke.reject("APK download failed", e)
            }
        }
    }

    @Command
    fun openDownloads(invoke: Invoke) {
        try {
            host.startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS))
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject("Could not open downloads", e)
        }
    }
}
