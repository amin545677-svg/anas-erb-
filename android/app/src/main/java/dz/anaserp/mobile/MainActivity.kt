package dz.anaserp.mobile

import android.annotation.SuppressLint
import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothSocket
import android.content.pm.PackageManager
import android.util.Base64
import androidx.core.app.ActivityCompat
import java.util.UUID
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.print.PrintManager
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

internal fun resolveApprovedPrinterAddress(savedMac: String?, bondedAddresses: Set<String>): String? {
    val mac = savedMac?.trim()?.uppercase()?.takeIf { it.matches(Regex("^[0-9A-F]{2}(:[0-9A-F]{2}){5}$")) } ?: return null
    return bondedAddresses.firstOrNull { it.equals(mac, ignoreCase = true) }
}

internal fun isTrustedAppOrigin(scheme: String?, host: String?, port: Int, expectedHost: String): Boolean {
    return scheme.equals("https", ignoreCase = true) &&
        host.equals(expectedHost, ignoreCase = true) &&
        (port == -1 || port == 443)
}

class MainActivity : FragmentActivity() {
    companion object {
        private const val APP_HOST = "anas-erp-staging-a25e1.web.app"
        private const val APP_URL = "https://anas-erp-staging-a25e1.web.app/"
        private const val ALLOWED_ORIGIN_RULE = "https://anas-erp-staging-a25e1.web.app"
        private const val AUTHENTICATORS = BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL
    }

    private lateinit var root: FrameLayout
    private lateinit var lockPanel: LinearLayout
    private lateinit var message: TextView
    private lateinit var primaryButton: Button
    private lateinit var secureStorage: EncryptedWebStorage
    private var webView: WebView? = null
    private val activePrintWebViews = mutableSetOf<WebView>()
    private var unlocked = false
    private var authenticationInProgress = false
    private var lastBackgroundAt = 0L
    private var storageInstallationFailed = false

    // Android 10 (API 29) rejects BIOMETRIC_STRONG | DEVICE_CREDENTIAL as a combined authenticator.
    // Keep API 29 supported with strong biometrics; enable the system credential fallback on API 30+.
    private fun allowedAuthenticators(): Int = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        AUTHENTICATORS
    } else {
        BiometricManager.Authenticators.BIOMETRIC_STRONG
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        window.statusBarColor = Color.rgb(16, 38, 77)
        window.navigationBarColor = Color.rgb(16, 38, 77)
        secureStorage = EncryptedWebStorage(applicationContext)
        buildLockScreen()
    }

    override fun onStart() {
        super.onStart()
        if (webView == null) {
            showLock("يجب التحقق من هويتك قبل فتح بيانات ANAS ERP.")
            authenticate()
        } else if (!unlocked && !authenticationInProgress) {
            showLock("التطبيق مقفل لحماية بياناتك.")
            authenticate()
        } else if (unlocked && lastBackgroundAt > 0L &&
            BiometricSessionPolicy.shouldRelock(lastBackgroundAt, SystemClock.elapsedRealtime())) {
            lockAndAuthenticate()
        }
    }

    override fun onStop() {
        if (unlocked && webView != null) {
            lastBackgroundAt = SystemClock.elapsedRealtime()
            unlocked = false
            webView?.visibility = View.GONE
            showLock("تم قفل التطبيق عند مغادرته. تحقق بالبصمة للمتابعة.")
        }
        super.onStop()
    }

    override fun onPause() {
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        super.onPause()
    }

    private fun buildLockScreen() {
        root = FrameLayout(this).apply { setBackgroundColor(Color.rgb(243, 246, 251)) }
        lockPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(28), dp(28), dp(28))
        }
        val title = TextView(this).apply {
            text = "ANAS ERP"
            textSize = 28f
            setTextColor(Color.rgb(16, 38, 77))
            gravity = Gravity.CENTER
            typeface = android.graphics.Typeface.DEFAULT_BOLD
        }
        val subtitle = TextView(this).apply {
            text = "🔐 حماية بصمة الإصبع"
            textSize = 18f
            setTextColor(Color.rgb(15, 118, 110))
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, dp(12))
        }
        message = TextView(this).apply {
            textSize = 15f
            setTextColor(Color.rgb(51, 65, 85))
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, dp(16))
        }
        val progress = ProgressBar(this)
        primaryButton = Button(this).apply {
            text = "إعادة التحقق بالبصمة"
            setOnClickListener { authenticate() }
        }
        val settingsButton = Button(this).apply {
            text = "إعدادات أمان الهاتف"
            setOnClickListener { startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS)) }
        }
        lockPanel.addView(title, matchWrap())
        lockPanel.addView(subtitle, matchWrap())
        lockPanel.addView(message, matchWrap())
        lockPanel.addView(progress, LinearLayout.LayoutParams(dp(42), dp(42)).apply {
            gravity = Gravity.CENTER
            bottomMargin = dp(12)
        })
        lockPanel.addView(primaryButton, matchWrap())
        lockPanel.addView(settingsButton, matchWrap())
        root.addView(lockPanel, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))
        setContentView(root)
        primaryButton.visibility = View.GONE
    }

    private fun showLock(text: String, allowRetry: Boolean = true) {
        message.text = text
        primaryButton.visibility = if (allowRetry) View.VISIBLE else View.GONE
        lockPanel.visibility = View.VISIBLE
    }

    private fun lockAndAuthenticate() {
        unlocked = false
        webView?.visibility = View.GONE
        showLock("التطبيق مقفل لحماية بياناتك. استخدم البصمة للمتابعة.")
        authenticate()
    }

    private fun authenticate() {
        if (authenticationInProgress) return
        val manager = BiometricManager.from(this)
        val capability = manager.canAuthenticate(allowedAuthenticators())
        if (capability != BiometricManager.BIOMETRIC_SUCCESS) {
            val reason = when (capability) {
                BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "هذا الجهاز لا يحتوي على مستشعر بصمة/قياسات حيوية قوية مدعومة."
                BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "مستشعر البصمة غير متاح الآن. أعد المحاولة لاحقًا."
                BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "فعّل بصمة الإصبع أو قفل الشاشة من إعدادات الهاتف أولًا."
                BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED -> "يلزم تحديث أمان الهاتف قبل استخدام التحقق الحيوي."
                else -> "تعذر التحقق الحيوي. افحص إعدادات أمان الهاتف."
            }
            showLock(reason)
            return
        }

        authenticationInProgress = true
        primaryButton.visibility = View.GONE
        showLock("ضع إصبعك على المستشعر أو استخدم وسيلة قفل الجهاز.", false)
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this),
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    authenticationInProgress = false
                    try {
                        secureStorage.validateExistingData()
                        unlockAndShowApp()
                    } catch (e: Exception) {
                        storageInstallationFailed = true
                        unlocked = false
                        showLock("توقفت الحماية: تعذر فك تشفير بيانات محفوظة. لم تُمسح البيانات. لا تحذف بيانات التطبيق؛ تواصل مع الدعم لاستعادتها.", true)
                    }
                }

                override fun onAuthenticationFailed() {
                    showLock("لم يتم التعرف على البصمة. حاول مرة أخرى.")
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    authenticationInProgress = false
                    if (!unlocked) showLock("لم يُفتح التطبيق: $errString", true)
                }
            })
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(getString(R.string.biometric_title))
            .setSubtitle(getString(R.string.biometric_subtitle))
            .setAllowedAuthenticators(allowedAuthenticators())
            .build()
        prompt.authenticate(info)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun unlockAndShowApp() {
        if (storageInstallationFailed) return
        if (webView == null) {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                showLock("إصدار Android System WebView قديم ولا يدعم تركيب التخزين المشفر بأمان. حدّث Android System WebView وChrome ثم أعد المحاولة.")
                return
            }
            val view = WebView(this)
            view.setBackgroundColor(Color.WHITE)
            view.settings.javaScriptEnabled = true
            view.settings.domStorageEnabled = true
            view.settings.allowFileAccess = false
            view.settings.allowContentAccess = false
            view.settings.javaScriptCanOpenWindowsAutomatically = false
            view.settings.setSupportMultipleWindows(false)
            view.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            view.settings.safeBrowsingEnabled = true
            view.isSaveEnabled = false
            view.addJavascriptInterface(secureStorage, "AnasSecureStorage")
            view.addJavascriptInterface(AnasPrintBridge(), "AnasPrintBridge")

            val storageShim = """
                (() => {
                  // Alias the registered Android interface to the name used by the ESC/POS engine.
                  window.__ANAS_ANDROID_NATIVE__ = true;
                  if (window.AnasPrintBridge) window.AnasPrinterBridge = window.AnasPrintBridge;
                  const bridge = window.AnasSecureStorage;
                  if (!bridge) { window.__anasSecureStorageReady = false; return; }
                  const assertHealthy = () => {
                    if (!bridge.isHealthy()) throw new Error('توقف التخزين المشفر لحماية البيانات؛ لا يمكن متابعة القراءة أو الكتابة.');
                  };
                  const storage = {
                    getItem: key => {
                      const value = bridge.getItem(String(key));
                      assertHealthy();
                      return value;
                    },
                    setItem: (key, value) => {
                      if (!bridge.setItem(String(key), String(value))) {
                        throw new DOMException('تعذر حفظ البيانات المشفرة', 'QuotaExceededError');
                      }
                      assertHealthy();
                    },
                    removeItem: key => {
                      if (!bridge.removeItem(String(key))) throw new Error('تعذر حذف القيمة المشفرة');
                      assertHealthy();
                    },
                    clear: () => {
                      if (!bridge.clear()) throw new Error('تعذر مسح التخزين المشفر');
                      assertHealthy();
                    },
                    key: index => {
                      const value = bridge.key(Number(index));
                      assertHealthy();
                      return value;
                    },
                    get length() {
                      const value = bridge.length();
                      assertHealthy();
                      return value;
                    }
                  };
                  try {
                    Object.defineProperty(window, 'localStorage', {
                      configurable: true, enumerable: true, get: () => storage
                    });
                    window.__anasSecureStorageReady = window.localStorage === storage && bridge.isHealthy();
                  } catch (_) { window.__anasSecureStorageReady = false; }
                })();
            """.trimIndent()
            WebViewCompat.addDocumentStartJavaScript(view, storageShim, setOf(ALLOWED_ORIGIN_RULE))
            view.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (isTrustedAppOrigin(uri.scheme, uri.host, uri.port, APP_HOST)) return false
                    if (request.isForMainFrame && (uri.scheme == "https" || uri.scheme == "http")) {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    val finishedUri = Uri.parse(url)
                    if (!isTrustedAppOrigin(finishedUri.scheme, finishedUri.host, finishedUri.port, APP_HOST)) {
                        showLock("تم إيقاف صفحة خارج النطاق الموثوق.")
                        return
                    }
                    view.evaluateJavascript("Boolean(window.__anasSecureStorageReady === true && window.AnasSecureStorage && window.AnasSecureStorage.isHealthy())") { result ->
                        if (result == "true") {
                            unlocked = true
                            lastBackgroundAt = 0L
                            lockPanel.visibility = View.GONE
                            view.visibility = View.VISIBLE
                            if (view.parent == null) root.addView(view, FrameLayout.LayoutParams(
                                FrameLayout.LayoutParams.MATCH_PARENT,
                                FrameLayout.LayoutParams.MATCH_PARENT
                            ))
                        } else {
                            unlocked = false
                            view.visibility = View.GONE
                            showLock("لم يتم تفعيل التخزين المشفر؛ أُوقف فتح النظام لحماية البيانات. حدّث Android System WebView ثم أعد المحاولة.")
                        }
                    }
                }
            }
            webView = view
            root.addView(view, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
            view.visibility = View.GONE
            view.loadUrl(APP_URL)
        } else {
            unlocked = true
            lastBackgroundAt = 0L
            lockPanel.visibility = View.GONE
            webView?.visibility = View.VISIBLE
        }
    }

    /**
     * Exposes the Android system print dialog to the trusted ERP WebView.
     * The page is rendered by WebView's print adapter, so existing @media print
     * styles are applied and installed Android print services remain selectable.
     */
    private inner class AnasPrintBridge {
        private val sppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
        private val printerPrefs by lazy { getSharedPreferences("anas_printer", MODE_PRIVATE) }
        @Volatile private var lastPrintError: String = "لم يتم اعتماد طابعة Bluetooth."
        @Volatile private var lastPrintErrorCode: String = "PRINTER_NOT_APPROVED"
        @JavascriptInterface fun getLastPrintError(): String = lastPrintError
        @JavascriptInterface fun getLastPrintErrorCode(): String = lastPrintErrorCode
        private fun hasBluetoothConnectPermission(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
        @JavascriptInterface fun getPairedPrinters(): String {
            if (!hasBluetoothConnectPermission()) { lastPrintErrorCode = "BLUETOOTH_PERMISSION_REQUIRED"; lastPrintError = "يلزم منح إذن الأجهزة القريبة (BLUETOOTH_CONNECT) لعرض الطابعات المقترنة."; runOnUiThread { requestBluetoothPermissions() }; return "[]" }
            return try { val adapter = BluetoothAdapter.getDefaultAdapter() ?: return "[]"; org.json.JSONArray().apply { adapter.bondedDevices.orEmpty().forEach { device -> put(org.json.JSONObject().put("name", device.name ?: "Bluetooth printer").put("address", device.address)) } }.toString() } catch (error: SecurityException) { lastPrintErrorCode = "SecurityException"; lastPrintError = "Bluetooth permission denied: " + (error.message ?: "SecurityException"); android.util.Log.e("ANAS-PRINT", "Bluetooth list denied", error); "[]" }
        }
        @JavascriptInterface fun setDefaultPrinter(address: String): Boolean {
            if (!hasBluetoothConnectPermission()) { lastPrintErrorCode = "BLUETOOTH_PERMISSION_REQUIRED"; lastPrintError = "يلزم منح إذن الأجهزة القريبة (BLUETOOTH_CONNECT) لاعتماد الطابعة."; runOnUiThread { requestBluetoothPermissions() }; return false }
            return try {
                val device = BluetoothAdapter.getDefaultAdapter()?.bondedDevices?.firstOrNull { it.address.equals(address.trim(), true) }
                    ?: run { lastPrintError = "الطابعة المحددة غير موجودة ضمن الأجهزة المقترنة. أعد الاقتران ثم اخترها مجدداً."; return false }
                if (!printerPrefs.edit().putString("printer_mac", device.address.uppercase()).putString("printer_name", device.name ?: "Bluetooth printer").commit()) { lastPrintError = "تعذر حفظ الطابعة المعتمدة في Android."; return false }
                lastPrintError = "تم اعتماد الطابعة (" + device.address + ")."; true
            } catch (error: SecurityException) { lastPrintError = "رفض Android الوصول إلى قائمة Bluetooth. تحقق من الأذونات."; false }
        }
        @JavascriptInterface fun printEscPosBase64(payload: String): Boolean {
            if (payload.isBlank() || payload.length > 2000000) { lastPrintErrorCode = "INVALID_ESC_POS_PAYLOAD"; lastPrintError = "بيانات ESC/POS فارغة أو تتجاوز الحجم المسموح."; return false }
            if (!hasBluetoothConnectPermission()) { lastPrintErrorCode = "BLUETOOTH_PERMISSION_REQUIRED"; lastPrintError = "يلزم منح إذن الأجهزة القريبة (BLUETOOTH_CONNECT) للاتصال بالطابعة."; runOnUiThread { requestBluetoothPermissions() }; return false }
            val bytes = try { Base64.decode(payload, Base64.DEFAULT) } catch (error: IllegalArgumentException) { lastPrintError = "بيانات الطباعة غير صالحة."; return false }
            if (bytes.isEmpty() || bytes.size > 1500000) { lastPrintErrorCode = "INVALID_ESC_POS_SIZE"; lastPrintError = "حجم بيانات الطباعة غير صالح."; return false }
            val device = try {
                val adapter = BluetoothAdapter.getDefaultAdapter() ?: run { lastPrintError = "Bluetooth غير مدعوم في هذا الهاتف."; return false }
                if (!adapter.isEnabled) { lastPrintErrorCode = "BLUETOOTH_DISABLED"; lastPrintError = "Bluetooth متوقف. فعّله ثم أعد الطباعة."; return false }
                val bonded = adapter.bondedDevices.orEmpty()
                val saved = printerPrefs.getString("printer_mac", null)
                val approved = resolveApprovedPrinterAddress(saved, bonded.map { it.address }.toSet())
                    ?: run { lastPrintErrorCode = "DEVICE_NOT_CONNECTED"; lastPrintError = "DEVICE_NOT_CONNECTED: لم تعتمد طابعة مقترنة بعنوان MAC محفوظ."; return false }
                bonded.firstOrNull { it.address.equals(approved, true) }
                    ?: run { lastPrintError = "الطابعة المعتمدة (" + approved + ") غير متاحة ضمن الأجهزة المقترنة."; return false }
            } catch (error: SecurityException) { lastPrintErrorCode = "SecurityException"; lastPrintError = "SecurityException: " + (error.message ?: "رفض Android الوصول إلى Bluetooth."); return false }
            // @JavascriptInterface methods already run off the UI thread. Stop discovery
            // before RFCOMM connect; active discovery commonly causes SPP connection failures.
            // Try secure SPP first, then insecure SPP for paired ESC/POS printers that expose
            // the standard serial service without authenticated RFCOMM. Retry connection only:
            // never resend after a successful connect, because a partial write could duplicate a receipt.
            var socket: BluetoothSocket? = null
            return try {
                var lastConnectionError: Exception? = null
                for (secure in listOf(true, false)) {
                    var candidate: BluetoothSocket? = null
                    try {
                        val adapter = BluetoothAdapter.getDefaultAdapter()
                        // Android 12+ gates cancelDiscovery() behind BLUETOOTH_SCAN.
                        // Paired-device SPP only needs BLUETOOTH_CONNECT, so skip the
                        // optional discovery cancellation when scan permission is absent.
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
                            ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED) {
                            adapter?.cancelDiscovery()
                        }
                        candidate = if (secure) {
                            device.createRfcommSocketToServiceRecord(sppUuid)
                        } else {
                            device.createInsecureRfcommSocketToServiceRecord(sppUuid)
                        }
                        candidate.connect()
                        socket = candidate
                        android.util.Log.i("ANAS-PRINT", "Bluetooth SPP connected using " + (if (secure) "secure" else "insecure") + " RFCOMM (" + device.address + ")")
                        break
                    } catch (error: Exception) {
                        lastConnectionError = error
                        android.util.Log.w("ANAS-PRINT", "Bluetooth SPP " + (if (secure) "secure" else "insecure") + " connect failed for " + device.address, error)
                        try { candidate?.close() } catch (_: Exception) { }
                    }
                }
                val connectedSocket = socket ?: throw (lastConnectionError ?: IllegalStateException("تعذر إنشاء اتصال Bluetooth SPP."))
                connectedSocket.outputStream.use { output -> output.write(bytes); output.flush() }
                android.util.Log.i("ANAS-PRINT", "ESC/POS payload delivered to approved Bluetooth socket (" + device.address + ", " + bytes.size + " bytes)")
                lastPrintErrorCode = "SPP_BYTES_FLUSHED"; lastPrintError = "تم تمرير " + bytes.size + " بايت عبر RFCOMM SPP إلى " + device.address + " (flush مكتمل؛ تحقق من خروج الورقة)."
                true
            } catch (error: Exception) {
                android.util.Log.e("ANAS-PRINT", "Bluetooth SPP print failed for " + device.address, error)
                lastPrintErrorCode = when (error) {
                    is SecurityException -> "SecurityException"
                    is java.io.IOException -> if ((error.message ?: "").contains("read failed", true)) "IOException: read failed" else "IOException: " + (error.message ?: "I/O failure")
                    else -> error.javaClass.simpleName.ifBlank { "SPP_CONNECTION_FAILED" }
                }
                lastPrintError = lastPrintErrorCode + " — " + (error.localizedMessage ?: "فشل RFCOMM SPP مع " + device.address)
                false
            } finally {
                try { socket?.close() } catch (_: Exception) { }
            }
        }
        private fun requestBluetoothPermissions() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val permission = Manifest.permission.BLUETOOTH_CONNECT
                val missing: Array<String> = if (ContextCompat.checkSelfPermission(this@MainActivity, permission) == PackageManager.PERMISSION_GRANTED) {
                    emptyArray()
                } else {
                    arrayOf(permission)
                }
                if (missing.isNotEmpty()) ActivityCompat.requestPermissions(this@MainActivity, missing, 4102)
            }
        }
        @JavascriptInterface
        fun printCurrentPage() {
            runOnUiThread {
                val view = webView ?: return@runOnUiThread
                view.evaluateJavascript("(function(){return document.documentElement.outerHTML;})()") { encoded ->
                    val html = try {
                        org.json.JSONTokener(encoded).nextValue() as? String
                    } catch (error: Exception) {
                        android.util.Log.e("ANAS-PRINT", "Unable to snapshot the current ERP document", error)
                        null
                    }
                    if (html.isNullOrBlank()) {
                        android.util.Log.e("ANAS-PRINT", "Current ERP document snapshot is empty")
                    } else {
                        printHtmlDocument(html)
                    }
                }
            }
        }

        @JavascriptInterface
        fun printHtmlDocument(html: String): Boolean {
            if (html.isBlank() || html.length > 8_000_000) {
                android.util.Log.w("ANAS-PRINT", "Rejected empty or oversized print document")
                return false
            }
            runOnUiThread {
                val printView = WebView(this@MainActivity)
                printView.settings.javaScriptEnabled = false
                printView.settings.domStorageEnabled = false
                printView.settings.allowFileAccess = false
                printView.settings.allowContentAccess = false
                printView.settings.safeBrowsingEnabled = true
                printView.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String) {
                        if (!activePrintWebViews.contains(view)) return
                        try {
                            val printManager = getSystemService(PRINT_SERVICE) as? PrintManager
                                ?: throw IllegalStateException("Android PrintManager is unavailable")
                            printManager.print(
                                "ANAS ERP",
                                view.createPrintDocumentAdapter("ANAS ERP"),
                                null
                            )
                        } catch (error: Exception) {
                            android.util.Log.e("ANAS-PRINT", "Unable to create Android print job", error)
                        } finally {
                            activePrintWebViews.remove(view)
                        }
                    }
                }
                activePrintWebViews.add(printView)
                try {
                    printView.loadDataWithBaseURL(APP_URL, html, "text/html", "UTF-8", null)
                } catch (error: Exception) {
                    activePrintWebViews.remove(printView)
                    android.util.Log.e("ANAS-PRINT", "Unable to load the print document", error)
                }
            }
            return true
        }
    }

    @Deprecated("Deprecated in Android API; retained for compatibility with the runtime permission callback")
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != 4102) return

        val connectGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
        val script = if (connectGranted) {
            """
                (function () {
                  var screen = document.getElementById('view-printer-settings');
                  if (screen && screen.classList.contains('active') &&
                      typeof window.anasDiscoverPrinterFromSettings === 'function') {
                    window.anasDiscoverPrinterFromSettings();
                  }
                })();
            """.trimIndent()
        } else {
            """
                if (typeof window.anasPrinterToast === 'function') {
                  window.anasPrinterToast('تم رفض إذن الأجهزة القريبة. اسمح بإذن BLUETOOTH_CONNECT من إعدادات التطبيق ثم أعد البحث.', true);
                }
            """.trimIndent()
        }
        webView?.post { webView?.evaluateJavascript(script, null) }
    }

    override fun onBackPressed() {
        val view = webView
        if (unlocked && view != null && view.canGoBack()) {
            view.goBack()
        } else {
            super.onBackPressed()
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
    private fun matchWrap() = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
    )
}
