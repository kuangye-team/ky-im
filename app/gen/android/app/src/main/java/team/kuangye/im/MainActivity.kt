package team.kuangye.im

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class MainActivity : TauriActivity() {
  private var videoClient: FullscreenVideoClient? = null

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // Wry installs its chrome client after this hook, before the next UI message.
    webView.post {
      if (isDestroyed || !WebViewFeature.isFeatureSupported(WebViewFeature.GET_WEB_CHROME_CLIENT)) return@post
      val original = WebViewCompat.getWebChromeClient(webView) ?: return@post
      videoClient = FullscreenVideoClient(this, original).also { webView.webChromeClient = it }
    }
  }

  override fun onDestroy() {
    videoClient?.onHideCustomView()
    super.onDestroy()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val content = findViewById<android.view.View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val padding = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
        WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(padding.left, padding.top, padding.right, padding.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }
}
