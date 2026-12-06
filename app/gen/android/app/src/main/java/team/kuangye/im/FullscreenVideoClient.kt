package team.kuangye.im

import android.app.Activity
import android.app.Dialog
import android.net.Uri
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

internal class FullscreenVideoClient(private val host: Activity, private val original: WebChromeClient) : WebChromeClient() {
  private var fullscreen: Dialog? = null

  override fun onShowCustomView(view: View, callback: CustomViewCallback) {
    if (fullscreen != null || host.isFinishing || host.isDestroyed) {
      callback.onCustomViewHidden()
      return
    }
    val dialog = Dialog(host, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    fullscreen = dialog
    dialog.setContentView(view)
    // Android Back dismisses this window before the chat receives a navigation event.
    dialog.setOnCancelListener {
      fullscreen = null
      callback.onCustomViewHidden()
    }
    dialog.show()
    val window = requireNotNull(dialog.window)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      hide(WindowInsetsCompat.Type.systemBars())
    }
  }

  override fun onHideCustomView() {
    fullscreen?.dismiss()
    fullscreen = null
  }

  // Wry owns permission decisions, file selection, JavaScript dialogs and logging.
  override fun onPermissionRequest(request: PermissionRequest) = original.onPermissionRequest(request)
  override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) =
    original.onGeolocationPermissionsShowPrompt(origin, callback)
  override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) =
    original.onShowFileChooser(view, callback, params)
  override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult) =
    original.onJsAlert(view, url, message, result)
  override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult) =
    original.onJsConfirm(view, url, message, result)
  override fun onJsPrompt(view: WebView, url: String, message: String, defaultValue: String?, result: JsPromptResult) =
    original.onJsPrompt(view, url, message, defaultValue, result)
  override fun getDefaultVideoPoster() = original.defaultVideoPoster
  override fun onConsoleMessage(message: ConsoleMessage) = original.onConsoleMessage(message)
  override fun onReceivedTitle(view: WebView, title: String?) = original.onReceivedTitle(view, title)
}
