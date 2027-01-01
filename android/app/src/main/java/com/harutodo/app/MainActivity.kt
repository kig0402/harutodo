package com.harutodo.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.speech.RecognizerIntent
import android.util.Base64
import android.webkit.MimeTypeMap
import java.io.RandomAccessFile
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var rootLayout: FrameLayout
    private var popupDialog: Dialog? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null
    private var pageReady: Boolean = false
    private var pendingQuickAdd: Boolean = false
    private var pendingQuickAddDate: String? = null
    @Volatile
    private var pendingShareJson: String? = null
    private val sharedIncomingFiles = ConcurrentHashMap<String, File>()
    private var pendingWeeklyBriefing: Boolean = false
    private val appUrl = "https://kig0402.github.io/harutodo/"

    companion object {
        const val EXTRA_QUICK_ADD = "haru_quick_add"
        const val EXTRA_QUICK_ADD_DATE = "haru_quick_add_date"
        const val EXTRA_WEEKLY_BRIEFING = "haru_weekly_briefing"

        @Volatile
        private var activeInstance: MainActivity? = null

        fun notifyWidgetTaskCompleted(taskId: String): Boolean {
            val act = activeInstance ?: return false
            if (act.isFinishing || act.isDestroyed || !act.pageReady) return false
            val escaped = org.json.JSONObject.quote(taskId)
            act.runOnUiThread {
                try {
                    act.webView.evaluateJavascript(
                        "window.__haruCompleteTaskFromWidget && window.__haruCompleteTaskFromWidget($escaped)",
                        null
                    )
                } catch (_: Exception) {
                }
            }
            return true
        }
    }

    private val requestNotifPerm = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    private val voiceLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val matches = result.data!!.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            val spoken = matches?.firstOrNull()?.trim().orEmpty()
            if (spoken.isNotEmpty()) {
                deliverVoiceResult(spoken, "")
                return@registerForActivityResult
            }
        }
        deliverVoiceResult("", "cancelled")
    }

    private val requestCameraPerm = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            launchCameraCapture()
        } else {
            Toast.makeText(this, "카메라 권한을 허용해 주세요.", Toast.LENGTH_SHORT).show()
            pendingCameraUri = null
            filePathCallback?.onReceiveValue(null)
            filePathCallback = null
        }
    }

    private fun launchCameraCapture() {
        try {
            val camDir = File(cacheDir, "camera")
            if (!camDir.exists()) camDir.mkdirs()
            val photoFile = File(camDir, "haru_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", photoFile)
            pendingCameraUri = uri
            val captureIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            fileChooserLauncher.launch(captureIntent)
        } catch (_: Exception) {
            pendingCameraUri = null
            Toast.makeText(this, "카메라를 실행하지 못했어요.", Toast.LENGTH_SHORT).show()
            filePathCallback?.onReceiveValue(null)
            filePathCallback = null
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        val camUri = pendingCameraUri
        filePathCallback = null
        pendingCameraUri = null
        if (callback == null) return@registerForActivityResult
        var results: Array<Uri>? = null
        if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            val clip = data?.clipData
            if (clip != null && clip.itemCount > 0) {
                results = Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
            } else if (data?.data != null) {
                results = arrayOf(data.data!!)
            } else if (camUri != null) {
                results = arrayOf(camUri)
            }
        }
        callback.onReceiveValue(results)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        applySystemBarsDark(isSystemDarkMode())

        createNotificationChannel()
        requestNotificationPermissionIfNeeded()
        HaruBackgroundSyncWorker.schedulePeriodic(applicationContext)

        val initialDark = isSystemDarkMode()
        val initialBg = if (initialDark) Color.parseColor("#0F141C") else Color.WHITE
        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(initialBg)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        val root = rootLayout

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(initialBg)
        }
        root.addView(webView)
        setContentView(root)
        applySystemBarsDark(isSystemDarkMode())

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()
            )
            v.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        configureWebSettings(webView.settings)
        webView.addJavascriptInterface(HaruNativeBridge(), "HaruNative")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageReady = true
                if (pendingQuickAdd || pendingQuickAddDate != null) {
                    val date = pendingQuickAddDate
                    pendingQuickAdd = false
                    pendingQuickAddDate = null
                    triggerQuickAddInWebView(date)
                }
                if (pendingShareJson != null) {
                    triggerNativeShareInWebView()
                }
                if (pendingWeeklyBriefing) {
                    pendingWeeklyBriefing = false
                    webView.evaluateJavascript("window.__haruOpenWeeklyBriefing && window.__haruOpenWeeklyBriefing()", null)
                }
            }
        }

        webView.setDownloadListener { url, _, _, _, _ ->
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            } catch (_: Exception) {}
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.pendingCameraUri = null
                this@MainActivity.filePathCallback = filePathCallback
                val acceptTypes = fileChooserParams?.acceptTypes ?: emptyArray()
                val wantsImage = acceptTypes.isEmpty() || acceptTypes.any { it.isBlank() || it.startsWith("image/") }
                if (fileChooserParams?.isCaptureEnabled == true && wantsImage) {
                    val hasCamPerm = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.CAMERA
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasCamPerm) {
                        launchCameraCapture()
                    } else {
                        requestCameraPerm.launch(Manifest.permission.CAMERA)
                    }
                    return true
                }
                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    filePathCallback?.onReceiveValue(null)
                    false
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val popupWebView = WebView(this@MainActivity)
                configureWebSettings(popupWebView.settings)
                CookieManager.getInstance().setAcceptThirdPartyCookies(popupWebView, true)

                val dialog = Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_Light_NoActionBar)
                dialog.setContentView(popupWebView)
                dialog.setOnDismissListener {
                    popupWebView.destroy()
                    if (popupDialog === dialog) popupDialog = null
                }

                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView?, req: WebResourceRequest?): Boolean {
                        return false
                    }
                }
                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView?) {
                        dialog.dismiss()
                    }
                }

                popupDialog = dialog
                dialog.show()
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val dlg = popupDialog
                if (dlg != null && dlg.isShowing) {
                    dlg.dismiss()
                    return
                }
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        activeInstance = this
        if (intent?.getBooleanExtra(EXTRA_QUICK_ADD, false) == true) {
            pendingQuickAdd = true
        }
        readQuickAddDate(intent)?.let { pendingQuickAddDate = it; pendingQuickAdd = true }
        handleIncomingShareIntent(intent)
        if (intent?.getBooleanExtra(EXTRA_WEEKLY_BRIEFING, false) == true) {
            pendingWeeklyBriefing = true
        }
        webView.loadUrl(appUrl)
    }

    private fun isSystemDarkMode(): Boolean {
        val mask = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return mask == Configuration.UI_MODE_NIGHT_YES
    }

    private fun applySystemBarsDark(dark: Boolean) {
        val barColor = if (dark) Color.parseColor("#0F141C") else Color.WHITE
        window.decorView.setBackgroundColor(barColor)
        @Suppress("DEPRECATION")
        window.statusBarColor = barColor
        @Suppress("DEPRECATION")
        window.navigationBarColor = barColor
        val insetsController = WindowInsetsControllerCompat(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = !dark
        insetsController.isAppearanceLightNavigationBars = !dark
        if (::rootLayout.isInitialized) {
            rootLayout.setBackgroundColor(barColor)
        }
        if (::webView.isInitialized) {
            webView.setBackgroundColor(barColor)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val dark = (newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        applySystemBarsDark(dark)
        if (::webView.isInitialized && pageReady) {
            webView.evaluateJavascript(
                "window.__haruOnSystemThemeChange && window.__haruOnSystemThemeChange()",
                null
            )
        }
        HaruAgendaWidgetProvider.refreshAll(applicationContext)
        HaruWeekWidgetProvider.refreshAll(applicationContext)
        HaruForecastWidgetProvider.refreshAll(applicationContext)
        HaruMonthWidgetProvider.refreshAll(applicationContext)
        HaruMonthTextWidgetProvider.refreshAll(applicationContext)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val quickAddDate = readQuickAddDate(intent)
        if (quickAddDate != null || intent.getBooleanExtra(EXTRA_QUICK_ADD, false)) {
            if (pageReady) {
                triggerQuickAddInWebView(quickAddDate)
            } else {
                pendingQuickAdd = true
                pendingQuickAddDate = quickAddDate
            }
        }
        handleIncomingShareIntent(intent)
        if (intent.getBooleanExtra(EXTRA_WEEKLY_BRIEFING, false)) {
            if (pageReady) webView.evaluateJavascript("window.__haruOpenWeeklyBriefing && window.__haruOpenWeeklyBriefing()", null)
            else pendingWeeklyBriefing = true
        }
    }

    override fun onDestroy() {
        if (activeInstance === this) activeInstance = null
        super.onDestroy()
    }

    private fun readQuickAddDate(intent: Intent?): String? {
        val raw = intent?.getStringExtra(EXTRA_QUICK_ADD_DATE)?.trim() ?: return null
        return if (HaruForecastWidgetLogic.isValidDateKey(raw)) raw else null
    }

    private fun triggerQuickAddInWebView(date: String? = null) {
        webView.postDelayed({
            try {
                val js = if (date != null) {
                    "window.__haruOpenQuickAddFromWidget && window.__haruOpenQuickAddFromWidget(${org.json.JSONObject.quote(date)})"
                } else {
                    "window.__haruOpenQuickAddFromWidget && window.__haruOpenQuickAddFromWidget()"
                }
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
            }
        }, 220L)
    }

    private fun triggerNativeShareInWebView() {
        webView.postDelayed({
            try {
                webView.evaluateJavascript(
                    "window.__haruOnNativeShare && window.__haruOnNativeShare()",
                    null
                )
            } catch (_: Exception) {
            }
        }, 260L)
    }

    private fun handleIncomingShareIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.action ?: return
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty()
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
        val uris = extractSharedUris(intent)
        if (subject.isEmpty() && text.isEmpty() && uris.isEmpty()) return

        val filesArr = org.json.JSONArray()
        val maxBytes = 15L * 1024L * 1024L
        var skippedLarge = 0

        for (uri in uris) {
            val meta = copySharedUriToCache(uri, maxBytes)
            if (meta != null) {
                filesArr.put(meta)
            } else {
                skippedLarge++
            }
        }

        if (skippedLarge > 0 && filesArr.length() == 0 && text.isEmpty() && subject.isEmpty()) {
            runOnUiThread {
                Toast.makeText(
                    applicationContext,
                    "15MB 이하 파일만 첨부할 수 있어요.",
                    Toast.LENGTH_SHORT
                ).show()
            }
            return
        }

        val payload = org.json.JSONObject().apply {
            put("subject", subject)
            put("text", text)
            put("files", filesArr)
            put("skippedLarge", skippedLarge)
        }
        pendingShareJson = payload.toString()
        if (pageReady) {
            triggerNativeShareInWebView()
        }
    }

    private fun extractSharedUris(intent: Intent): List<Uri> {
        val result = ArrayList<Uri>()
        if (intent.action == Intent.ACTION_SEND) {
            val single = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            }
            if (single != null) result.add(single)
        } else if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            }
            if (list != null) result.addAll(list)
        }
        if (result.isEmpty()) {
            val clip = intent.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) {
                    val u = clip.getItemAt(i)?.uri
                    if (u != null && !result.contains(u)) result.add(u)
                }
            }
        }
        return result
    }

    private fun copySharedUriToCache(uri: Uri, maxBytes: Long): org.json.JSONObject? {
        return try {
            val resolver = applicationContext.contentResolver
            val mimeType = resolver.getType(uri)?.trim().orEmpty().ifBlank { "application/octet-stream" }
            var displayName = ""
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0) displayName = c.getString(nameIdx)?.trim().orEmpty()
                }
            }
            if (displayName.isBlank()) {
                val seg = uri.lastPathSegment?.substringAfterLast('/')?.trim().orEmpty()
                val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)
                displayName = if (seg.isNotBlank()) seg else "공유파일"
                if (!displayName.contains('.') && !ext.isNullOrBlank()) {
                    displayName = "$displayName.$ext"
                }
            }
            displayName = displayName.replace(Regex("[\\\\/:*?\"<>|]"), "_")

            val fileId = "sh_" + UUID.randomUUID().toString().replace("-", "")
            val tempFile = File(applicationContext.cacheDir, "$fileId.bin")
            var total = 0L
            var exceeded = false
            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(tempFile).use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        total += n
                        if (total > maxBytes) {
                            exceeded = true
                            break
                        }
                        out.write(buf, 0, n)
                    }
                }
            } ?: return null

            if (exceeded || total <= 0L) {
                if (tempFile.exists()) tempFile.delete()
                return null
            }

            sharedIncomingFiles[fileId] = tempFile
            org.json.JSONObject().apply {
                put("id", fileId)
                put("name", displayName)
                put("type", mimeType)
                put("size", total)
            }
        } catch (_: Exception) {
            null
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebSettings(settings: WebSettings) {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.setSupportMultipleWindows(true)
        settings.allowFileAccess = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.textZoom = 100
        // Remove "; wv" marker so Google OAuth works cleanly inside the app
        settings.userAgentString = settings.userAgentString.replace("; wv", "")
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (mgr.getNotificationChannel(AlarmReceiver.CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    AlarmReceiver.CHANNEL_ID,
                    "할 일 시간 알림",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "지정한 할 일 시간에 푸시 알림을 보냅니다."
                    enableVibration(true)
                }
                mgr.createNotificationChannel(ch)
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                requestNotifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private data class PendingDownload(
        val tempFile: File,
        val fileName: String,
        val mimeType: String
    )

    private val pendingDownloads = ConcurrentHashMap<String, PendingDownload>()

    // 매월 1일 자동 백업: Download/Harutodo/harutodo-latest-backup.json 1벌 덮어쓰기
    private val backupSubDir = "Harutodo"

    private data class PendingBackup(
        val tempFile: File,
        val fileName: String,
        val mimeType: String
    )

    private val pendingBackups = ConcurrentHashMap<String, PendingBackup>()

    inner class HaruNativeBridge {
        @JavascriptInterface
        fun syncAlarms(tasksJson: String) {
            AlarmScheduler.syncAlarms(applicationContext, tasksJson)
        }

        @JavascriptInterface
        fun updateBadge(count: Int) {
            applicationContext.getSharedPreferences("haru_alarms_prefs", Context.MODE_PRIVATE)
                .edit()
                .putInt("today_badge_count", count)
                .apply()
        }

        @JavascriptInterface
        fun syncWidget(widgetJson: String) {
            applicationContext.getSharedPreferences(
                HaruAgendaWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            )
                .edit()
                .putString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, widgetJson)
                .apply()
            HaruAgendaWidgetProvider.refreshAll(applicationContext)
            HaruWeekWidgetProvider.refreshAll(applicationContext)
            HaruForecastWidgetProvider.refreshAll(applicationContext)
            HaruMonthWidgetProvider.refreshAll(applicationContext)
            HaruMonthTextWidgetProvider.refreshAll(applicationContext)
        }

        @JavascriptInterface
        fun isSystemDark(): Boolean = isSystemDarkMode()

        @JavascriptInterface
        fun setSystemBarsDark(dark: Boolean) {
            runOnUiThread {
                applySystemBarsDark(dark)
            }
        }

        @JavascriptInterface
        fun consumePendingWidgetCompletions(): String {
            val prefs = applicationContext.getSharedPreferences(
                HaruAgendaWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            val raw = prefs.getString(HaruAgendaWidgetProvider.KEY_PENDING_COMPLETIONS, "[]") ?: "[]"
            if (raw != "[]") {
                prefs.edit().remove(HaruAgendaWidgetProvider.KEY_PENDING_COMPLETIONS).apply()
            }
            return raw
        }

        @JavascriptInterface
        fun saveFirebaseSyncConfig(configJson: String) {
            try {
                val obj = org.json.JSONObject(configJson)
                applicationContext.getSharedPreferences(
                    HaruBackgroundSyncWorker.PREFS_SYNC,
                    Context.MODE_PRIVATE
                )
                    .edit()
                    .putString("uid", obj.optString("uid", ""))
                    .putString("refreshToken", obj.optString("refreshToken", ""))
                    .putString("apiKey", obj.optString("apiKey", ""))
                    .putString("projectId", obj.optString("projectId", ""))
                    .apply()
                HaruBackgroundSyncWorker.schedulePeriodic(applicationContext)
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun clearFirebaseSyncConfig() {
            applicationContext.getSharedPreferences(
                HaruBackgroundSyncWorker.PREFS_SYNC,
                Context.MODE_PRIVATE
            )
                .edit()
                .clear()
                .apply()
        }

        @JavascriptInterface
        fun openExternalUrl(url: String): Boolean {
            return try {
                runOnUiThread {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun openInBrowser(url: String): Boolean {
            return try {
                val uri = Uri.parse(url)
                val scheme = uri.scheme?.lowercase()
                if (scheme != "http" && scheme != "https") return false
                val pm = packageManager
                val browserPackages = listOf(
                    "com.android.chrome",
                    "com.sec.android.app.sbrowser",
                    "com.navercorp.puppy",
                    "org.mozilla.firefox",
                    "com.microsoft.emmx",
                    "com.opera.browser"
                )
                val target = browserPackages.firstOrNull { pkg ->
                    try {
                        Intent(Intent.ACTION_VIEW, uri).setPackage(pkg).resolveActivity(pm) != null
                    } catch (_: Exception) {
                        false
                    }
                } ?: return false
                runOnUiThread {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage(target))
                    } catch (_: Exception) {
                    }
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun saveBackupFile(fileName: String, content: String): Boolean {
            return try {
                val safeName = fileName.ifBlank { "haru-backup.json" }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val resolver = applicationContext.contentResolver
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                        put(MediaStore.Downloads.MIME_TYPE, "application/json")
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: return false
                    resolver.openOutputStream(uri)?.use {
                        it.write(content.toByteArray(Charsets.UTF_8))
                    } ?: return false
                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                    true
                } else {
                    @Suppress("DEPRECATION")
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    if (!dir.exists()) dir.mkdirs()
                    java.io.File(dir, safeName).writeText(content, Charsets.UTF_8)
                    true
                }
            } catch (_: Exception) {
                false
            }
        }

        /* ============================================================
           매월 1일 자동 백업: Download/Harutodo/ 1벌 덮어쓰기
           · startBackupOverwrite → appendBackupChunk* → finishBackupOverwrite
           · 완료 시 웹 콜백: window.__haruOnAutoBackupResult(ok, info)
           ============================================================ */
        @JavascriptInterface
        fun startBackupOverwrite(fileName: String, mimeType: String): String {
            return try {
                val safeName = sanitizeBackupFileName(fileName, "harutodo-latest-backup.json")
                val safeMime = mimeType.trim().ifBlank { "application/json" }
                val token = "bk_" + UUID.randomUUID().toString().replace("-", "")
                val tempFile = File(applicationContext.cacheDir, "$token.tmp")
                if (tempFile.exists()) tempFile.delete()
                tempFile.createNewFile()
                pendingBackups[token] = PendingBackup(tempFile, safeName, safeMime)
                token
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun appendBackupChunk(token: String, base64Chunk: String): Boolean {
            val item = pendingBackups[token] ?: return false
            return try {
                val bytes = Base64.decode(base64Chunk, Base64.DEFAULT)
                FileOutputStream(item.tempFile, true).use { it.write(bytes) }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun abortBackupOverwrite(token: String) {
            val item = pendingBackups.remove(token) ?: return
            try {
                if (item.tempFile.exists()) item.tempFile.delete()
            } catch (_: Exception) {
            }
        }

        /** 임시 파일을 Download/Harutodo/<fileName> 에 기존 사본을 지우고 새로 써서 항상 1벌만 남긴다 */
        @JavascriptInterface
        fun finishBackupOverwrite(token: String): Boolean {
            val item = pendingBackups.remove(token) ?: return false
            val ok = try {
                saveFileToHarutodoOverwrite(item.fileName, item.mimeType, item.tempFile)
            } catch (_: Exception) {
                false
            } finally {
                try {
                    if (item.tempFile.exists()) item.tempFile.delete()
                } catch (_: Exception) {
                }
            }
            sendAutoBackupResult(ok, if (ok) "Download/$backupSubDir/${item.fileName}" else "save-failed")
            return ok
        }

        @JavascriptInterface
        fun startDownloadFile(fileName: String, mimeType: String): String {
            return try {
                val safeName = fileName.trim().ifBlank { "haru-file" }
                    .replace(Regex("[\\\\/:*?\"<>|]"), "_")
                val safeMime = mimeType.trim().ifBlank { "application/octet-stream" }
                val token = "dl_" + UUID.randomUUID().toString().replace("-", "")
                val tempFile = File(applicationContext.cacheDir, "$token.tmp")
                if (tempFile.exists()) tempFile.delete()
                tempFile.createNewFile()
                pendingDownloads[token] = PendingDownload(tempFile, safeName, safeMime)
                token
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun appendDownloadChunk(token: String, base64Chunk: String): Boolean {
            val item = pendingDownloads[token] ?: return false
            return try {
                val bytes = Base64.decode(base64Chunk, Base64.DEFAULT)
                FileOutputStream(item.tempFile, true).use { it.write(bytes) }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun abortDownloadFile(token: String) {
            val item = pendingDownloads.remove(token) ?: return
            try {
                if (item.tempFile.exists()) item.tempFile.delete()
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun finishDownloadFile(token: String): Boolean {
            val item = pendingDownloads.remove(token) ?: return false
            return try {
                val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val resolver = applicationContext.contentResolver
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, item.fileName)
                        put(MediaStore.Downloads.MIME_TYPE, item.mimeType)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (uri == null) {
                        false
                    } else {
                        val copied = resolver.openOutputStream(uri)?.use { out ->
                            FileInputStream(item.tempFile).use { input ->
                                input.copyTo(out, 64 * 1024)
                            }
                            true
                        } ?: false
                        if (copied) {
                            values.clear()
                            values.put(MediaStore.Downloads.IS_PENDING, 0)
                            resolver.update(uri, values, null, null)
                        } else {
                            resolver.delete(uri, null, null)
                        }
                        copied
                    }
                } else {
                    @Suppress("DEPRECATION")
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    if (!dir.exists()) dir.mkdirs()
                    val dest = File(dir, item.fileName)
                    FileInputStream(item.tempFile).use { input ->
                        FileOutputStream(dest).use { out ->
                            input.copyTo(out, 64 * 1024)
                        }
                    }
                    true
                }
                if (ok) {
                    runOnUiThread {
                        Toast.makeText(
                            applicationContext,
                            "Download 폴더에 저장됨: ${item.fileName}",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
                ok
            } catch (_: Exception) {
                false
            } finally {
                try {
                    if (item.tempFile.exists()) item.tempFile.delete()
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun consumePendingShare(): String {
            val json = pendingShareJson
            pendingShareJson = null
            return json ?: ""
        }

        @JavascriptInterface
        fun readSharedFileChunk(fileId: String, offset: Int, length: Int): String {
            val file = sharedIncomingFiles[fileId] ?: return ""
            if (!file.exists() || offset < 0 || length <= 0) return ""
            return try {
                RandomAccessFile(file, "r").use { raf ->
                    val fileLen = raf.length()
                    if (offset.toLong() >= fileLen) return ""
                    val toRead = minOf(length.toLong(), fileLen - offset.toLong()).toInt()
                    val buf = ByteArray(toRead)
                    raf.seek(offset.toLong())
                    raf.readFully(buf)
                    Base64.encodeToString(buf, Base64.NO_WRAP)
                }
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun clearSharedFile(fileId: String) {
            val file = sharedIncomingFiles.remove(fileId) ?: return
            try {
                if (file.exists()) file.delete()
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun startVoiceInput(lang: String) {
            runOnUiThread {
                try {
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(
                            RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                        )
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang.ifBlank { "ko-KR" })
                        putExtra(RecognizerIntent.EXTRA_PROMPT, "할 일이나 일정을 말씀하세요")
                    }
                    voiceLauncher.launch(intent)
                } catch (_: Exception) {
                    deliverVoiceResult("", "unavailable")
                }
            }
        }
    }

    /* ---------- 매월 1일 자동 백업 도우미 ---------- */

    private fun sanitizeBackupFileName(fileName: String, fallback: String): String {
        val cleaned = fileName.trim().replace(Regex("[\\\\/:*?\"<>|]"), "_")
        return cleaned.ifBlank { fallback }
    }

    /**
     * Download/Harutodo/<fileName> 덮어쓰기 저장.
     * - Android 10+ (API 29+): MediaStore.Downloads 에서 같은 RELATIVE_PATH·DISPLAY_NAME 항목을 먼저 삭제한 뒤
     *   IS_PENDING 으로 새로 만들어 쓴다 → OS 가 "(1)" 사본을 만들지 않고 항상 최신 1벌만 남는다.
     * - Android 9 이하: 공용 Downloads/Harutodo 직접 덮어쓰기(권한 없으면 앱 전용 폴더로 폴백).
     */
    private fun saveFileToHarutodoOverwrite(fileName: String, mimeType: String, source: File): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val relPath = Environment.DIRECTORY_DOWNLOADS + "/" + backupSubDir + "/"
                try {
                    val sel = MediaStore.Downloads.RELATIVE_PATH + " = ? AND " + MediaStore.Downloads.DISPLAY_NAME + " = ?"
                    contentResolver.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, sel, arrayOf(relPath, fileName))
                } catch (_: Exception) {
                }
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(MediaStore.Downloads.RELATIVE_PATH, relPath)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return false
                val ok = try {
                    contentResolver.openOutputStream(uri)?.use { out ->
                        FileInputStream(source).use { input -> input.copyTo(out, 64 * 1024) }
                        true
                    } ?: false
                } catch (_: Exception) {
                    false
                }
                if (ok) {
                    val done = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
                    contentResolver.update(uri, done, null, null)
                } else {
                    try {
                        contentResolver.delete(uri, null, null)
                    } catch (_: Exception) {
                    }
                }
                ok
            } else {
                val granted = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                ) == PackageManager.PERMISSION_GRANTED
                @Suppress("DEPRECATION")
                val baseDir = if (granted) Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                else (getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: cacheDir)
                val dir = File(baseDir, backupSubDir)
                if (!dir.exists()) dir.mkdirs()
                val dest = File(dir, fileName)
                FileInputStream(source).use { input ->
                    FileOutputStream(dest).use { out -> input.copyTo(out, 64 * 1024) }
                }
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun sendAutoBackupResult(ok: Boolean, info: String) {
        try {
            if (!::webView.isInitialized) return
            val js = "window.__haruOnAutoBackupResult && window.__haruOnAutoBackupResult(" +
                (if (ok) "true" else "false") + "," + org.json.JSONObject.quote(info) + ")"
            webView.post {
                try {
                    webView.evaluateJavascript(js, null)
                } catch (_: Exception) {
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun deliverVoiceResult(text: String, error: String) {
        val qText = org.json.JSONObject.quote(text)
        val qErr = org.json.JSONObject.quote(error)
        runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "window.__haruOnVoiceResult && window.__haruOnVoiceResult($qText, $qErr)",
                    null
                )
            } catch (_: Exception) {
            }
        }
    }
}
