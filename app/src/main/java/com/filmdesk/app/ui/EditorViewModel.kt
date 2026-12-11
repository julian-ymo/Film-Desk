package com.filmdesk.app.ui

import android.app.Application
import android.content.Intent
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.filmdesk.app.data.Recipe
import com.filmdesk.app.data.RecipeStore
import com.filmdesk.app.data.StudioItem
import com.filmdesk.app.data.StudioStore
import com.filmdesk.app.data.UpdateInfo
import com.filmdesk.app.data.Updater
import com.filmdesk.app.engine.BitmapIO
import com.filmdesk.app.engine.RawDecoder
import com.filmdesk.app.engine.ImageEngine
import com.filmdesk.app.engine.ImageStats
import com.filmdesk.app.model.EditParams
import com.filmdesk.app.model.ExportFormat
import com.filmdesk.app.model.ExportPreset
import com.filmdesk.app.model.ExportSettings
import com.filmdesk.app.model.SizeMode
import com.filmdesk.app.model.formatBytes
import com.filmdesk.app.model.targetSize
import com.filmdesk.app.engine.Exporter
import org.json.JSONArray
import org.json.JSONObject
import com.filmdesk.app.model.FILM_SIMS
import com.filmdesk.app.model.ASPECT_FREE
import com.filmdesk.app.model.ASPECT_ORIGINAL
import com.filmdesk.app.model.CropGuide
import com.filmdesk.app.model.CropHandle
import com.filmdesk.app.model.PastePart
import com.filmdesk.app.model.centeredRect
import com.filmdesk.app.model.cropBase
import com.filmdesk.app.model.cropRect
import com.filmdesk.app.model.lockRatio
import com.filmdesk.app.model.rotateRect
import com.filmdesk.app.model.withCropRect
import com.filmdesk.app.model.pasteFrom
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Library is the Studio (imported photos); Import is the gallery picker. */
enum class Screen { Library, Import, Editor, Recipes, Export }

enum class EditorTab(val label: String) { Film("Film"), QMenu("Q Menu"), Pro("Pro"), Crop("Crop") }

/** Edits on the clipboard, from the photo called [fromName]. */
data class CopiedEdits(val params: EditParams, val fromName: String, val fromId: Long?)

class EditorViewModel(app: Application) : AndroidViewModel(app) {

    private val store = RecipeStore(app)
    private val studioStore = StudioStore(app)

    // ---------------------------------------------------------------- studio

    /** Imported photos, newest first. Each keeps its own edits. */
    var studio by mutableStateOf<List<StudioItem>>(emptyList()); private set
    /** Edited thumbnails, by studio id. */
    val studioThumbs = mutableStateMapOf<Long, Bitmap>()
    /** Studio photos that are camera RAW files (shown with a RAW badge). */
    val studioRaw = mutableStateMapOf<Long, Boolean>()
    /** The photo open in the editor is a camera RAW file. */
    var currentIsRaw by mutableStateOf(false); private set
    /** Studio photos that can't be read any more (deleted from the phone or access lost). */
    val studioMissing = mutableStateMapOf<Long, Boolean>()
    /** The studio photo open in the editor. */
    var currentId by mutableStateOf<Long?>(null); private set
    var selection by mutableStateOf<Set<Long>>(emptySet()); private set
    /** "Select photos" from the menu: selection mode with nothing picked yet. */
    private var selectMode by mutableStateOf(false)
    val selecting: Boolean get() = selectMode || selection.isNotEmpty()
    var clipboard by mutableStateOf<CopiedEdits?>(null); private set
    /** Photos that just received pasted edits (outlined for a moment). */
    var justPasted by mutableStateOf<Set<Long>>(emptySet()); private set
    var batchProgress by mutableStateOf<String?>(null); private set
    /** A snackbar "Undo" offer: shown when [message] equals the first value. */
    var undoOffer by mutableStateOf<Pair<String, () -> Unit>?>(null)

    private var studioUndo: List<StudioItem>? = null
    private val thumbGate = Semaphore(2)
    private val studioThumbJobs = HashMap<Long, Job>()
    /** Thumbnail ids in the order they were loaded, to keep only the most recent in memory. */
    private val thumbOrder = LinkedHashSet<Long>()
    private var saveJob: Job? = null
    private var pastedJob: Job? = null

    var screen by mutableStateOf(Screen.Library); private set
    private val backStack = ArrayList<Screen>()
    private var tabState by mutableStateOf(EditorTab.Film)
    /** The Crop tab shows the whole upright photo with the frame on top, so it renders differently. */
    var tab: EditorTab
        get() = tabState
        set(v) {
            if (sheet != null) doneSheet()
            // Leaving Crop with a crop that wasn't applied: ask first (Apply / Discard).
            if (tabState == EditorTab.Crop && v != EditorTab.Crop && cropChanged) {
                cropAskTab = v
                return
            }
            switchTab(v)
        }

    private fun switchTab(v: EditorTab) {
        val was = tabState
        if (v == EditorTab.Crop && was != EditorTab.Crop) {
            cropBefore = params
            cropFrom = was
        }
        if (v != EditorTab.Crop) cropBefore = null
        tabState = v
        if ((was == EditorTab.Crop) != (v == EditorTab.Crop)) requestRender()
    }

    // ------------------------------------------------------------ crop confirm
    /** Settings when Crop was opened: ✕ / Discard go back to their crop. */
    private var cropBefore: EditParams? = null
    /** The tab Crop was opened from: Apply and ✕ go back there. */
    private var cropFrom = EditorTab.Film
    /** "Keep this crop?" is open: for leaving to this tab, or (with [cropAskBack]) for Back. */
    var cropAskTab by mutableStateOf<EditorTab?>(null); private set
    var cropAskBack by mutableStateOf(false); private set
    val cropAskOpen: Boolean get() = cropAskTab != null || cropAskBack

    /** True when the crop, turn, flip or straighten differ from when Crop was opened. */
    val cropChanged: Boolean
        get() = cropBefore?.let { params.withGeometryOf(it) != params } ?: false

    /** ✓ Apply (or Apply in the question): keep the crop and go back. */
    fun applyCrop() {
        val changed = cropChanged
        commit()
        leaveCrop()
        if (changed) message = "Crop applied"
    }

    /** ✕ (or Discard): put the crop back as it was when Crop was opened, and go back. */
    fun cancelCrop() {
        cropBefore?.let { b -> if (params.withGeometryOf(b) != params) change(params.withGeometryOf(b)) }
        leaveCrop()
    }

    /** Closes "Keep this crop?" and stays in Crop. */
    fun dismissCropAsk() {
        cropAskTab = null
        cropAskBack = false
    }

    private fun leaveCrop() {
        val toBack = cropAskBack
        val target = cropAskTab ?: cropFrom
        cropAskTab = null
        cropAskBack = false
        cropBefore = null
        switchTab(if (target == EditorTab.Crop) EditorTab.Film else target)
        if (toBack) back()
    }

    // ------------------------------------------------------------- option sheets
    /** The open option panel (e.g. "q:hl", "pro:Contrast", "film"), or null. */
    var sheet by mutableStateOf<String?>(null); private set
    /** Settings when the panel opened: ✕ goes back to these. */
    private var sheetBefore: EditParams? = null

    fun openSheet(id: String) {
        if (sheet == id) return
        if (sheet != null) commit()
        sheetBefore = params
        sheet = id
    }

    /** Top-bar back arrow: keep what's in an open panel and go back to the Studio. */
    fun leaveEditor() {
        if (sheet != null) doneSheet()
        back()
    }

    /** ✕: undo everything changed in the open panel. */
    fun cancelSheet() {
        sheetBefore?.let { updateParams(it) }
        sheetBefore = null
        sheet = null
    }

    /** ✓: keep the changes (one undo step). */
    fun doneSheet() {
        commit()
        sheetBefore = null
        sheet = null
    }

    // ------------------------------------------------------------------ crop
    var cropGuide by mutableStateOf(CropGuide.Thirds)
    /** Direction of the spiral / triangle guide (tap the chip again to turn it). */
    var guideTurn by mutableIntStateOf(0)
    /** The frame handle being dragged, or null. */
    var cropHandle by mutableStateOf<CropHandle?>(null)
    var straightening by mutableStateOf(false)
    /** Long edge of the full-size photo, for showing the crop size in pixels. */
    var fullLongEdge by mutableIntStateOf(0); private set
    /** The settings the current preview was drawn with (the crop view waits for an upright one). */
    var previewFor by mutableStateOf<EditParams?>(null); private set
    /** Bumped by Reset so the crop view also resets its zoom. */
    var cropResets by mutableIntStateOf(0); private set

    fun pickGuide(g: CropGuide) {
        if (g == cropGuide) guideTurn = (guideTurn + 1) % g.turns else { cropGuide = g; guideTurn = 0 }
    }

    /** Size of the photo the crop frame is drawn on (after 90° turns). */
    private fun cropBaseSize(): Pair<Int, Int>? {
        val src = source ?: return null
        return if (params.rotation % 180 == 0) src.width to src.height else src.height to src.width
    }

    fun setCropRatio(index: Int) {
        val (w, h) = cropBaseSize() ?: return
        val p = params
        // Tapping the ratio already in use keeps your frame as it is.
        if (index == p.aspect) return
        val cur = p.cropRect(w, h)
        var next = p.copy(aspect = index, aspectFlip = false)
        val ratio = next.lockRatio(w, h)
        if (ratio != null) {
            next = next.withCropRect(centeredRect(ratio * h / w, (cur[0] + cur[2]) / 2f, (cur[1] + cur[3]) / 2f))
        }
        change(next)
    }

    fun swapCropRatio() {
        val (w, h) = cropBaseSize() ?: return
        val p = params
        val cur = p.cropRect(w, h)
        val cx = (cur[0] + cur[2]) / 2f
        val cy = (cur[1] + cur[3]) / 2f
        if (p.aspect == ASPECT_FREE) {
            // Free: the frame's width and height (in pixels) swap.
            val pxW = (cur[2] - cur[0]) * w
            val pxH = (cur[3] - cur[1]) * h
            var fw = pxH / w
            var fh = pxW / h
            val k = minOf(1f, 1f / fw, 1f / fh)
            fw *= k; fh *= k
            val l = (cx - fw / 2f).coerceIn(0f, 1f - fw)
            val t = (cy - fh / 2f).coerceIn(0f, 1f - fh)
            change(p.withCropRect(floatArrayOf(l, t, l + fw, t + fh)))
            return
        }
        val next = p.copy(aspectFlip = !p.aspectFlip)
        val ratio = next.lockRatio(w, h) ?: return
        change(next.withCropRect(centeredRect(ratio * h / w, cx, cy)))
    }

    fun rotateCrop(cw: Boolean) {
        val (w, h) = cropBaseSize() ?: return
        val p = params
        val r = rotateRect(p.cropRect(w, h), cw)
        val turnsRatio = p.aspect != ASPECT_FREE && p.aspect != ASPECT_ORIGINAL && p.aspect != 1
        change(
            p.copy(
                rotation = (p.rotation + if (cw) 90 else 270) % 360,
                aspectFlip = if (turnsRatio) !p.aspectFlip else p.aspectFlip,
            ).withCropRect(r)
        )
    }

    fun flipCrop() {
        val (w, h) = cropBaseSize() ?: return
        val p = params
        val r = p.cropRect(w, h)
        // Always a left-right mirror as you see it. flipH is applied before the 90° turn, so on
        // a turned photo the turn also reverses (90° ↔ 270°); 0° and 180° stay as they are.
        val m = floatArrayOf(1f - r[2], r[1], 1f - r[0], r[3])
        change(
            p.copy(flipH = !p.flipH, rotation = (360 - p.rotation) % 360, straighten = -p.straighten).withCropRect(m)
        )
    }

    fun resetCrop() {
        cropResets++
        change(params.withGeometryOf(EditParams()))
    }

    var source by mutableStateOf<Bitmap?>(null); private set
    var preview by mutableStateOf<Bitmap?>(null); private set
    /** The unedited photo with the current crop/rotation, for hold-to-compare. */
    var original by mutableStateOf<Bitmap?>(null); private set
    /** Histogram of the current preview, shown behind the tone curve. */
    var histogram by mutableStateOf<ImageEngine.Histogram?>(null); private set
    /** Curve eyedropper: when on, tapping the preview samples a colour. */
    var curvePicker by mutableStateOf(false); private set
    /** Last sampled colour (r, g, b in 0..1), drawn as markers on the curves. */
    var curveSample by mutableStateOf<FloatArray?>(null); private set

    /** True while the full-screen Curve editor is open. */
    var curveMode by mutableStateOf(false); private set

    fun openCurve() {
        if (sheet != null) doneSheet()
        curveMode = true
    }

    fun closeCurve() {
        pickerOff()
        curveMode = false
    }

    /** Where the eyedropper was tapped, as fractions of the (cropped) image. */
    private var samplePos: Pair<Float, Float>? = null

    fun togglePicker() {
        curvePicker = !curvePicker
        if (!curvePicker) { curveSample = null; samplePos = null }
    }

    fun pickerOff() {
        if (curvePicker) togglePicker()
    }

    /** Eyedropper tap at a position given as fractions (0..1) of the image. */
    fun sampleAt(fx: Float, fy: Float) {
        samplePos = fx to fy
        resample()
    }

    /** Reads the colour at the eyedropper position as it enters the curves (like Resolve). */
    private fun resample() {
        val pos = samplePos ?: return
        val geo = original ?: return
        val p = params
        val st = stats
        viewModelScope.launch {
            val v = withContext(Dispatchers.Default) {
                try { ImageEngine.samplePreCurve(geo, p, st, pos.first, pos.second) } catch (e: CancellationException) { throw e } catch (e: Throwable) { null }
            }
            if (samplePos == pos && v != null) curveSample = v
        }
    }
    var loading by mutableStateOf(false); private set
    var rendering by mutableStateOf(false); private set
    var params by mutableStateOf(EditParams()); private set
    val simThumbs = mutableStateListOf<Bitmap?>()
    /** Small preview of each recipe's own look on the current photo, by recipe id. */
    val recipeThumbs = mutableStateMapOf<Long, Bitmap>()

    var recipes by mutableStateOf<List<Recipe>>(emptyList()); private set
    var message by mutableStateOf<String?>(null)
    private val exportPrefs = app.getSharedPreferences("export", android.content.Context.MODE_PRIVATE)
    private var exportState by mutableStateOf(loadExportSettings())
    /** Remembered between app starts. */
    var exportSettings: ExportSettings
        get() = exportState
        set(v) {
            exportState = v
            exportPrefs.edit().putString("settings", v.toJson().toString()).apply()
            scheduleEstimate()
        }

    private fun loadExportSettings(): ExportSettings {
        exportPrefs.getString("settings", null)?.let { raw ->
            try { return ExportSettings.fromJson(JSONObject(raw)) } catch (e: Exception) { }
        }
        // Settings saved by the previous version.
        val d = ExportSettings()
        return try {
            val size = exportPrefs.getInt("size", 0)
            d.copy(
                format = ExportFormat.entries.firstOrNull { it.name == exportPrefs.getString("format", null) } ?: d.format,
                quality = exportPrefs.getInt("quality", d.quality).coerceIn(10, 100),
                sizeMode = if (size == 0) SizeMode.Full else SizeMode.LongEdge,
                longEdge = when (size) { 1 -> 4096; 3 -> 1080; else -> 2048 },
                embedRecipe = exportPrefs.getBoolean("embedRecipe", d.embedRecipe),
                keepLocation = exportPrefs.getBoolean("keepLocation", d.keepLocation),
            )
        } catch (e: Exception) {
            d
        }
    }

    /** The user's own export presets (the built-in ones are in BUILT_IN_PRESETS). */
    var exportPresets by mutableStateOf(loadPresets()); private set

    private fun loadPresets(): List<ExportPreset> = try {
        val arr = JSONArray(exportPrefs.getString("presets", "[]"))
        (0 until arr.length()).mapNotNull { ExportPreset.fromJson(arr.optJSONObject(it)) }
    } catch (e: Exception) {
        emptyList()
    }

    private fun savePresets(list: List<ExportPreset>) {
        exportPresets = list
        exportPrefs.edit().putString("presets", ExportPreset.listToJson(list).toString()).apply()
    }

    fun saveExportPreset(name: String) {
        val n = name.trim().ifEmpty { "My preset" }.take(40)
        savePresets(exportPresets.filterNot { it.name == n } + ExportPreset(n, exportSettings))
        message = "Saved preset “$n”"
    }

    fun deleteExportPreset(p: ExportPreset) {
        savePresets(exportPresets.filterNot { it.name == p.name })
    }

    fun applyExportPreset(p: ExportPreset) {
        exportSettings = p.applyTo(exportSettings)
    }

    /** Studio photos being exported together (empty = the photo open in the editor). */
    var exportTargets by mutableStateOf<List<Long>>(emptyList()); private set

    /** Export for the photo in the editor. */
    fun openExport() {
        if (sheet != null) doneSheet()
        exportTargets = emptyList()
        navigate(Screen.Export)
    }

    /** Export for the photos selected in the Studio. */
    fun openBatchExport() {
        exportTargets = studio.filter { it.id in selection }.map { it.id }
        if (exportTargets.isEmpty()) return
        navigate(Screen.Export)
    }

    /** Size of the open photo's crop at full resolution, and of the whole photo. */
    fun fullSizes(): Pair<Pair<Int, Int>, Pair<Int, Int>>? {
        val src = source ?: return null
        val (bw, bh) = if (params.rotation % 180 == 0) src.width to src.height else src.height to src.width
        val k = if (fullLongEdge > 0) fullLongEdge / max(src.width, src.height).toFloat() else 1f
        val r = params.cropRect(bw, bh)
        val crop = ((r[2] - r[0]) * bw * k).roundToInt() to ((r[3] - r[1]) * bh * k).roundToInt()
        return crop to ((bw * k).roundToInt() to (bh * k).roundToInt())
    }

    /** Output size of the open photo with [s]. */
    fun exportSize(s: ExportSettings = exportSettings): Pair<Int, Int>? {
        val (crop, whole) = fullSizes() ?: return null
        return targetSize(crop.first, crop.second, s, cropLimit(crop.first, crop.second, whole.first, whole.second))
    }

    /** Rough file size of the export (from encoding the preview), or null while unknown. */
    var exportEstimate by mutableStateOf<Long?>(null); private set
    private var estimateJob: Job? = null

    fun scheduleEstimate() {
        estimateJob?.cancel()
        exportEstimate = null
        if (screen != Screen.Export || exportTargets.isNotEmpty()) return
        val s = exportSettings
        val (tw, th) = exportSize(s) ?: return
        val src = (if (tabState == EditorTab.Crop) currentId?.let { studioThumbs[it] } else preview) ?: return
        estimateJob = viewModelScope.launch {
            delay(250)
            val est = withContext(Dispatchers.Default) {
                try {
                    val k = min(1f, max(tw, th) / max(src.width, src.height).toFloat())
                    val b = if (k < 1f) Bitmap.createScaledBitmap(src, (src.width * k).roundToInt().coerceAtLeast(2), (src.height * k).roundToInt().coerceAtLeast(2), true) else src
                    val enc = Exporter.encodeFitting(getApplication(), b, s.copy(limitSize = false))
                    // A big photo compresses a bit better per pixel than the small preview.
                    val scale = tw.toFloat() * th / (b.width.toFloat() * b.height)
                    var bytes = (enc.bytes.size * scale * (if (scale > 1.5f) 0.85f else 1f)).toLong()
                    if (s.limitSize && s.canLimitSize) bytes = min(bytes, (s.limitMb * 1_000_000).toLong())
                    bytes
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    null
                }
            }
            exportEstimate = est
        }
    }

    /** Recipes opened from the Studio apply to these selected photos. */
    var recipeTargets by mutableStateOf<Set<Long>>(emptySet()); private set
    var recipesFromStudio by mutableStateOf(false); private set

    fun openRecipes() {
        if (sheet != null) doneSheet()
        recipesFromStudio = screen != Screen.Editor
        recipeTargets = if (recipesFromStudio) selection else emptySet()
        // Previews show the recipes on the photo they will change.
        recipeThumbUri = studio.firstOrNull { it.id in recipeTargets }?.uri
        if (recipeThumbUri != null || !recipesFromStudio) renderRecipeThumbs()
        else { recipeThumbJob?.cancel(); recipeThumbs.clear() }
        navigate(Screen.Recipes)
    }
    var exporting by mutableStateOf(false); private set
    var canUndo by mutableStateOf(false); private set
    var canRedo by mutableStateOf(false); private set

    val hasImage: Boolean get() = source != null

    private var sourceUri: Uri? = null
    private var stats = ImageStats.NEUTRAL
    private var thumbSource: Bitmap? = null
    private var committed = EditParams()
    private val undoStack = ArrayDeque<EditParams>()
    private val redoStack = ArrayDeque<EditParams>()
    private var renderJob: Job? = null
    private var thumbJob: Job? = null
    private var recipeThumbJob: Job? = null

    init {
        recipes = store.load()
        repeat(FILM_SIMS.size) { simThumbs.add(null) }
        studio = studioStore.load()
        val loaded = studio
        val startedAt = System.currentTimeMillis() - 5_000
        viewModelScope.launch(Dispatchers.IO) { studioStore.cleanCopies(loaded, startedAt) }
        // Thumbnails load lazily as grid cells appear (see ensureThumb).
    }

    // ------------------------------------------------------------ app updates
    /** A newer build on GitHub (the Studio shows a bar), or null. */
    var update by mutableStateOf<UpdateInfo?>(null); private set
    /** The What's new sheet is open. */
    /** Studio menu › Terms & licences. */
    var termsOpen by mutableStateOf(false)

    var updateSheet by mutableStateOf(false); private set
    /** Download progress 0..1 while downloading, else null. */
    var updateProgress by mutableStateOf<Float?>(null); private set
    private var updateApk: java.io.File? = null

    val installedVersion: String get() = Updater.installedVersion(getApplication())
    val installedBuild: Int get() = Updater.installedBuild(getApplication())

    /** Quietly asks GitHub for a newer build, at most once a day (or now, when [force]). */
    fun checkForUpdate(force: Boolean = false) {
        val ctx = getApplication<Application>()
        if (!force && !Updater.dueForCheck(ctx)) {
            // Checked today already: still offer a build found earlier that wasn't dismissed.
            viewModelScope.launch {
                val kept = withContext(Dispatchers.IO) { Updater.lastFound(ctx) }
                if (kept != null && kept.build > Updater.dismissedBuild(ctx)) update = kept
            }
            return
        }
        viewModelScope.launch {
            withContext(Dispatchers.IO) { Updater.cleanDownloads(ctx) }
            val result = try { Result.success(withContext(Dispatchers.IO) { Updater.check(ctx) }) } catch (e: Exception) { Result.failure(e) }
            val found = result.getOrNull()
            when {
                found != null && (force || found.build > Updater.dismissedBuild(ctx)) -> update = found
                !force -> {}
                result.isFailure -> message = "Couldn't check for updates. Check your connection."
                found == null -> message = "You have the newest version"
            }
            if (force && found != null) updateSheet = true
        }
    }

    // After the update fields above exist (init blocks run in order).
    init { checkForUpdate() }

    fun openUpdate() { if (update != null) updateSheet = true }
    fun closeUpdate() { updateSheet = false }

    /** ✕ on the bar: hide it until a newer build comes out. */
    fun dismissUpdate() {
        update?.let { Updater.dismiss(getApplication(), it.build) }
        update = null
        updateSheet = false
    }

    /** Update now: download (with progress), then Android's "Update this app?" screen. */
    fun startUpdate() {
        val info = update ?: return
        if (updateProgress != null) return
        val ctx = getApplication<Application>()
        viewModelScope.launch {
            try {
                val apk = updateApk?.takeIf { it.exists() } ?: run {
                    updateProgress = 0f
                    withContext(Dispatchers.IO) {
                        Updater.download(ctx, info) { p -> viewModelScope.launch(Dispatchers.Main) { updateProgress = p } }
                    }
                }
                updateApk = apk
                updateProgress = null
                if (!Updater.canInstall(ctx)) {
                    message = "Allow Lumora Film to install updates, then tap Update now again"
                    Updater.openInstallPermission(ctx)
                    return@launch
                }
                updateSheet = false
                Updater.install(ctx, apk)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                updateProgress = null
                message = "Couldn't download the update. Check your connection and try again."
            }
        }
    }

    // ------------------------------------------------------------ navigation

    fun navigate(to: Screen) {
        if (to == screen) return
        if (screen == Screen.Editor) { flushSave(); dropDetail() }
        backStack.add(screen)
        screen = to
    }

    /** Returns false when there is nothing to go back to (the system closes the app). */
    fun back(): Boolean {
        if (screen == Screen.Editor && cropAskOpen) {
            dismissCropAsk()
            return true
        }
        if (screen == Screen.Editor && tabState == EditorTab.Crop && cropChanged) {
            cropAskBack = true
            return true
        }
        if (screen == Screen.Editor && sheet != null) {
            // Back closes the open panel and keeps its changes everywhere (✕ cancels).
            doneSheet()
            return true
        }
        if (screen == Screen.Editor) { flushSave(); dropDetail() }
        if (backStack.isEmpty()) {
            if (screen == Screen.Library) return false
            screen = Screen.Library
            return true
        }
        screen = backStack.removeAt(backStack.lastIndex)
        return true
    }

    // ---------------------------------------------------------------- images

    /**
     * Opens a photo shared to the app ("Share" / "Edit with"). Those links stop working when
     * the app closes, so a private copy is added to the Studio (once per photo).
     */
    fun openImage(uri: Uri) {
        studio.firstOrNull { it.source == uri.toString() || it.uri == uri }?.let { openItem(it); return }
        viewModelScope.launch {
            val ctx = getApplication<Application>()
            val copy = withContext(Dispatchers.IO) { studioStore.copyIn(ctx, uri) }
            if (copy == null) {
                message = "Couldn't open this photo"
                return@launch
            }
            val item = importPhotos(listOf(copy), quiet = true, source = uri.toString()).firstOrNull() ?: return@launch
            openItem(item)
        }
    }

    /** Opens a Studio photo with its own saved edits (a new photo starts with none). */
    fun openItem(item: StudioItem) {
        if (sheet != null) doneSheet()
        flushSave()
        clearSelection()
        val start = studio.firstOrNull { it.id == item.id }?.params ?: EditParams()
        loadImage(item.uri, item.id, start)
    }

    private var loadJob: Job? = null

    private fun loadImage(uri: Uri, id: Long, start: EditParams) {
        // Opening another photo cancels a load still running, so the last one opened wins.
        loadJob?.cancel()
        loading = true
        preview = null
        previewFor = null
        original = null
        navigate(Screen.Editor)
        loadJob = viewModelScope.launch {
            val ctx = getApplication<Application>()
            val bmp = withContext(Dispatchers.IO) {
                try { BitmapIO.decode(ctx, uri, PREVIEW_EDGE) } catch (e: Exception) { null } catch (e: OutOfMemoryError) { null }
            }
            // Full size first, so the crop size shows real pixels from the start.
            if (bmp != null) fullLongEdge = withContext(Dispatchers.IO) { BitmapIO.longEdge(ctx, uri) }
            if (bmp == null) {
                loading = false
                message = "Couldn't open this photo"
                studioMissing[id] = true
                back()
                return@launch
            }
            sourceUri = uri
            source = bmp
            currentIsRaw = withContext(Dispatchers.IO) { RawDecoder.isRaw(ctx, uri) }
            thumbSource = withContext(Dispatchers.Default) {
                val s = THUMB_EDGE / max(bmp.width, bmp.height).toFloat()
                Bitmap.createScaledBitmap(
                    bmp, (bmp.width * s).roundToInt().coerceAtLeast(1), (bmp.height * s).roundToInt().coerceAtLeast(1), true
                )
            }
            stats = withContext(Dispatchers.Default) { ImageEngine.computeStats(bmp) }
            currentId = id
            dropDetail(); detailFailed = false
            params = start
            committed = params
            // A photo opened while Crop is showing: ✕ goes back to this photo's own crop.
            if (tabState == EditorTab.Crop) cropBefore = start
            cropAskTab = null; cropAskBack = false
            undoStack.clear(); redoStack.clear(); updateUndo()
            loading = false
            requestRender()
            renderThumbs()
            recipeThumbUri = null
            renderRecipeThumbs()
        }
    }

    // ------------------------------------------------------------ zoom detail
    /**
     * While zoomed in, the photo is drawn again from a much larger copy of the original
     * (up to full size, within memory limits), so grain, sharpening and noise show as exported.
     */
    var detail by mutableStateOf<Bitmap?>(null); private set
    var detailFor by mutableStateOf<EditParams?>(null); private set
    private var detailSrc: Bitmap? = null
    private var detailSrcUri: Uri? = null
    private var detailJob: Job? = null
    private var detailFailed = false

    /** Long edge of the original divided by the editing copy's: how much sharper detail can get. */
    val detailGain: Float
        get() {
            val s = source ?: return 1f
            return if (fullLongEdge > 0) fullLongEdge / max(s.width, s.height).toFloat() else 1f
        }

    /** Asks for a sharp version of the current edit (after a short pause, so dragging stays smooth). */
    fun requestDetail() {
        val uri = sourceUri ?: return
        val p = params
        if (detailFailed || (detail != null && detailFor == p)) return
        if (tabState == EditorTab.Crop) return
        detailJob?.cancel()
        detailJob = viewModelScope.launch {
            delay(350)
            val ctx = getApplication<Application>()
            val src0 = source ?: return@launch
            // Leave room for the normal preview and the render's own working memory.
            val edge = minOf(fullLongEdge, (BitmapIO.maxExportLongEdge() * 0.75f).toInt(), DETAIL_MAX_EDGE)
            // Not worth it when the original is barely larger than the editing copy.
            if (edge < max(src0.width, src0.height) * 1.25f) return@launch
            try {
                val src = detailSrc.takeIf { detailSrcUri == uri } ?: withContext(Dispatchers.IO) {
                    BitmapIO.decode(ctx, uri, edge)
                }?.also { detailSrc = it; detailSrcUri = uri } ?: return@launch
                val st = stats
                val out = withContext(Dispatchers.Default) { ImageEngine.render(src, p, st) }
                if (params == p && sourceUri == uri) {
                    detail = out
                    detailFor = p
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: OutOfMemoryError) {
                // Not enough memory on this phone: keep showing the normal preview.
                dropDetail(); detailFailed = true
            } catch (e: Exception) {
                // Optional extra: the normal preview stays.
            }
        }
    }

    /** Frees the sharp copy (zoomed back out, other photo, left the editor). */
    fun dropDetail(keepSource: Boolean = false) {
        detailJob?.cancel()
        detail = null
        detailFor = null
        if (!keepSource) { detailSrc = null; detailSrcUri = null }
    }

    private fun requestRender() {
        val src = source ?: return
        val p = if (tabState == EditorTab.Crop) params.cropBase() else params
        val st = stats
        renderJob?.cancel()
        renderJob = viewModelScope.launch {
            rendering = true
            try {
                delay(12) // coalesce rapid slider moves
                val geo = withContext(Dispatchers.Default) { ImageEngine.applyGeometry(src, p) }
                val out = withContext(Dispatchers.Default) { ImageEngine.render(src, p, st) }
                original = geo
                preview = out
                previewFor = p
                histogram = withContext(Dispatchers.Default) { ImageEngine.histogram(out) }
                resample()
            } catch (e: CancellationException) {
                throw e
            } catch (e: OutOfMemoryError) {
                message = "Not enough memory to update the preview"
            } catch (e: Exception) {
                message = "Preview failed: ${e.message ?: "unknown error"}"
            } finally {
                if (coroutineContext[Job] == renderJob) rendering = false
            }
        }
    }

    private fun renderThumbs() {
        val src = thumbSource ?: return
        val base = params.withoutGeometry().copy(simStrength = 1f)
        val st = stats
        thumbJob?.cancel()
        thumbJob = viewModelScope.launch {
            delay(150)
            try {
                for (i in FILM_SIMS.indices) {
                    val bmp = withContext(Dispatchers.Default) { ImageEngine.render(src, base.copy(sim = i), st, detail = false) }
                    simThumbs[i] = bmp
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // Thumbnails are optional; keep the swatch colours if they can't be made.
            }
        }
    }

    /** Renders every recipe's own look on the current photo, or on [from] (not the current settings). */
    /** Photo the recipe previews are drawn on when Recipes was opened from the Studio. */
    private var recipeThumbUri: Uri? = null

    private fun renderRecipeThumbs(from: Uri? = recipeThumbUri) {
        val current = thumbSource
        if (from == null && current == null) return
        val list = recipes
        recipeThumbJob?.cancel()
        recipeThumbs.clear()
        recipeThumbJob = viewModelScope.launch {
            delay(150)
            val ctx = getApplication<Application>()
            val src = if (from == null) current!! else withContext(Dispatchers.IO) {
                try { BitmapIO.decode(ctx, from, THUMB_EDGE) } catch (e: Throwable) { null }
            } ?: return@launch
            val st = if (from == null) stats else withContext(Dispatchers.Default) { ImageEngine.computeStats(src) }
            try {
                for (r in list) {
                    val bmp = withContext(Dispatchers.Default) {
                        ImageEngine.render(src, r.params.withoutGeometry(), st, detail = false)
                    }
                    recipeThumbs[r.id] = bmp
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // Optional: cards fall back to a colour swatch.
            }
        }
    }

    // ---------------------------------------------------------------- params

    /** Live change (e.g. while dragging a slider). Call [commit] when the gesture ends. */
    fun updateParams(p: EditParams) {
        if (p == params) return
        val sameImage = tabState == EditorTab.Crop && p.cropBase() == params.cropBase()
        params = p
        if (sameImage) return // the crop view draws the frame and straighten itself
        requestRender()
    }

    fun commit() {
        if (params == committed) return
        undoStack.addLast(committed)
        if (undoStack.size > 100) undoStack.removeFirst()
        redoStack.clear()
        committed = params
        updateUndo()
        renderThumbs()
        scheduleSave()
    }

    /** Discrete change: apply and record in history. */
    fun change(p: EditParams) {
        updateParams(p)
        commit()
    }

    fun undo() {
        if (sheet != null) { sheet = null; sheetBefore = null }
        commit()
        if (undoStack.isEmpty()) return
        redoStack.addLast(params)
        params = undoStack.removeLast()
        committed = params
        updateUndo(); requestRender(); renderThumbs(); scheduleSave()
    }

    fun redo() {
        if (sheet != null) { sheet = null; sheetBefore = null }
        if (redoStack.isEmpty()) return
        undoStack.addLast(params)
        params = redoStack.removeLast()
        committed = params
        updateUndo(); requestRender(); renderThumbs(); scheduleSave()
    }

    private fun updateUndo() {
        canUndo = undoStack.isNotEmpty()
        canRedo = redoStack.isNotEmpty()
    }

    // --------------------------------------------------------------- recipes

    fun saveRecipe(name: String) {
        if (sheet != null) doneSheet()
        val r = Recipe(System.currentTimeMillis(), name.trim().ifEmpty { "My recipe" }.take(60), params.withoutGeometry())
        recipes = listOf(r) + recipes
        store.save(recipes)
        renderRecipeThumbs()
        message = "Saved recipe “${r.name}”"
    }

    fun applyRecipe(r: Recipe) {
        if (!recipesFromStudio) {
            change(r.params.withGeometryOf(params))
            back()
            return
        }
        val targets = recipeTargets.filter { id -> studio.any { it.id == id } }.toSet()
        if (targets.isEmpty()) {
            message = "Select photos in the Studio first (long-press a photo), then tap Recipe"
            return
        }
        val before = studio
        val updated = studio.map { item ->
            if (item.id !in targets) item else {
                val p = r.params.withGeometryOf(item.params ?: EditParams())
                item.copy(params = p.takeIf { it != EditParams() })
            }
        }
        updateStudio(updated)
        updated.filter { it.id in targets }.forEach { refreshThumb(it) }
        clearSelection()
        recipeTargets = emptySet()
        syncCurrent()
        back()
        offerUndo(
            if (targets.size == 1) "Applied “${r.name}” to 1 photo" else "Applied “${r.name}” to ${targets.size} photos",
            before,
        )
    }

    fun deleteRecipe(r: Recipe) {
        recipes = recipes.filterNot { it.id == r.id }
        store.save(recipes)
        recipeThumbs.remove(r.id)
    }

    fun importRecipe(text: String?) {
        val r = text?.let { RecipeStore.fromShareText(it) }
        if (r == null) {
            message = "No recipe found on the clipboard"
            return
        }
        recipes = listOf(r) + recipes
        store.save(recipes)
        renderRecipeThumbs()
        message = "Imported “${r.name}”"
    }

    // ---------------------------------------------------------------- export

    /** Renders one photo with its edits at the export size, then saves or shares it. */
    private suspend fun exportOne(
        uri: Uri, p: EditParams, knownStats: ImageStats?, s: ExportSettings, share: Boolean, name: String,
    ): ExportResult {
        val ctx = getApplication<Application>()
        val limit = BitmapIO.maxExportLongEdge()
        val (w0, h0) = withContext(Dispatchers.IO) { Exporter.orientedSize(ctx, uri) }
            ?: error("Couldn't read the original photo")
        val (w, h) = if (p.rotation % 180 == 0) w0 to h0 else h0 to w0
        val r = p.cropRect(w, h)
        val cw = ((r[2] - r[0]) * w).roundToInt().coerceAtLeast(1)
        val ch = ((r[3] - r[1]) * h).roundToInt().coerceAtLeast(1)
        val (tw, th) = targetSize(cw, ch, s, cropLimit(cw, ch, w, h))
        // Decode just big enough for the crop to reach the export size (within memory limits).
        val need = (max(w, h) * max(tw / cw.toFloat(), th / ch.toFloat())).roundToInt() + 2
        val edge = need.coerceIn(64, min(max(w, h), limit))
        val full = withContext(Dispatchers.IO) { BitmapIO.decode(ctx, uri, edge) }
            ?: error("Couldn't read the original photo")
        val st = knownStats ?: withContext(Dispatchers.Default) { ImageEngine.computeStats(full) }
        val rendered = withContext(Dispatchers.Default) { ImageEngine.render(full, p, st) }
        val out = withContext(Dispatchers.Default) { Exporter.finish(rendered, tw, th, s) }
        val enc = withContext(Dispatchers.Default) { Exporter.encodeFitting(ctx, out, s) }
        withContext(Dispatchers.IO) {
            val tags = Exporter.metadata(ctx, uri, s, p)
            if (share) Exporter.share(ctx, enc.bytes, s, tags, out.width, out.height, name)
            else Exporter.saveToGallery(ctx, enc.bytes, s, tags, out.width, out.height, name)
        }
        return ExportResult(out.width, out.height, enc.bytes.size.toLong(), enc.fits)
    }

    /**
     * Largest long edge the crop can reach: the whole photo is decoded at most at the memory
     * limit, so a crop gets the same share of it.
     */
    private fun cropLimit(cw: Int, ch: Int, w: Int, h: Int): Int {
        val limit = BitmapIO.maxExportLongEdge()
        val whole = max(w, h)
        return if (whole <= limit) whole else (limit.toFloat() * max(cw, ch) / whole).roundToInt().coerceAtLeast(1)
    }

    class ExportResult(val w: Int, val h: Int, val bytes: Long, val fits: Boolean)

    fun export(share: Boolean) {
        if (exportTargets.isNotEmpty()) { if (!share) exportBatch(); return }
        val uri = sourceUri ?: return
        if (exporting) return
        flushSave()
        val s = exportSettings
        val p = params
        val st = stats
        exporting = true
        viewModelScope.launch {
            try {
                val res = exportOne(uri, p, st, s, share, "LumoraFilm_${System.currentTimeMillis()}")
                if (!share) {
                    message = "Saved to Pictures/${s.folderPath} (${res.w} × ${res.h} · ${formatBytes(res.bytes)})"
                }
                if (!res.fits) message = "Over ${s.limitMb.clean()} MB even at the lowest quality — choose a smaller size"
            } catch (e: CancellationException) {
                throw e
            } catch (e: OutOfMemoryError) {
                message = "Not enough memory for this size — choose a smaller export size"
            } catch (e: Exception) {
                message = e.message ?: "Export failed"
            } finally {
                exporting = false
            }
        }
    }

    private fun Float.clean() = if (this == roundToInt().toFloat()) roundToInt().toString() else toString()

    /** Saves every target photo with its own edits, using the current export settings. */
    private fun exportBatch() {
        if (exporting) return
        flushSave()
        val items = studio.filter { it.id in exportTargets }
        if (items.isEmpty()) return
        val s = exportSettings
        exporting = true
        viewModelScope.launch {
            var ok = 0
            var total = 0L
            var lastError: String? = null
            val stamp = System.currentTimeMillis()
            try {
                for ((i, item) in items.withIndex()) {
                    batchProgress = "Exporting ${i + 1} of ${items.size}…"
                    try {
                        val res = exportOne(item.uri, item.params ?: EditParams(), null, s, false, "LumoraFilm_${stamp}_${i + 1}")
                        ok++
                        total += res.bytes
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: OutOfMemoryError) {
                        lastError = "not enough memory"
                    } catch (e: Throwable) {
                        lastError = e.message
                    }
                }
            } finally {
                batchProgress = null
                exporting = false
            }
            clearSelection()
            exportTargets = emptyList()
            if (screen == Screen.Export) back()
            message = if (ok == items.size) "Saved $ok to Pictures/${s.folderPath} (${formatBytes(total)})"
            else "Saved $ok of ${items.size}" + (lastError?.let { " — $it" } ?: "")
        }
    }

    // ----------------------------------------------------------- studio ops

    private fun updateStudio(list: List<StudioItem>) {
        studio = list
        val snapshot = list
        viewModelScope.launch(Dispatchers.IO) { synchronized(studioStore) { studioStore.save(snapshot) } }
    }

    /** Adds photos to the Studio (skipping ones already there). Returns the items for [uris]. */
    fun importPhotos(uris: List<Uri>, quiet: Boolean = false, source: String? = null): List<StudioItem> {
        if (uris.isEmpty()) return emptyList()
        val cr = getApplication<Application>().contentResolver
        // The same phone photo can arrive as a gallery link or a photo-picker link: match both.
        val byUri = studio.associateBy { mediaKey(it.source?.let(Uri::parse) ?: it.uri) }
        var nextId = max(System.currentTimeMillis(), (studio.maxOfOrNull { it.id } ?: 0L) + 1)
        val fresh = ArrayList<StudioItem>()
        val result = uris.distinctBy { mediaKey(it) }.map { uri ->
            byUri[mediaKey(source?.let(Uri::parse) ?: uri)] ?: run {
                // Keeps access after a restart for photos picked with the system picker.
                try { cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (e: Exception) { }
                StudioItem(id = nextId++, uri = uri, source = source).also { fresh += it }
            }
        }
        if (fresh.isNotEmpty()) {
            updateStudio(fresh + studio)
            fresh.forEach { refreshThumb(it) }
        }
        if (!quiet) message = when (fresh.size) {
            0 -> "Already in your Studio"
            1 -> "Imported 1 photo"
            else -> "Imported ${fresh.size} photos"
        }
        return result
    }

    /**
     * Picked from another app (system photo picker, Google Photos, Files…): keep the link when
     * Android lets us, otherwise keep a private copy so the photo isn't lost after a restart.
     */
    fun importPicked(uris: List<Uri>) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            val ctx = getApplication<Application>()
            val cr = ctx.contentResolver
            val known = studio.map { mediaKey(it.source?.let(Uri::parse) ?: it.uri) }.toHashSet()
            val direct = ArrayList<Uri>()
            var added = 0
            var failed = 0
            var notPhotos = 0
            for (uri in uris.distinctBy { mediaKey(it) }) {
                if (mediaKey(uri) in known) continue
                // The Files picker also offers documents, videos and so on: keep photos and RAW only.
                val isPhoto = withContext(Dispatchers.IO) {
                    val mime = try { cr.getType(uri) } catch (e: Exception) { null }
                    mime?.startsWith("image/") == true || RawDecoder.isRaw(ctx, uri)
                }
                if (!isPhoto) { notPhotos++; continue }
                val kept = try {
                    cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); true
                } catch (e: Exception) {
                    false
                }
                if (kept || uri.authority == MediaStore.AUTHORITY) { direct += uri; continue }
                val copy = withContext(Dispatchers.IO) { studioStore.copyIn(ctx, uri) }
                if (copy == null) { failed++; continue }
                importPhotos(listOf(copy), quiet = true, source = uri.toString())
                added++
            }
            if (direct.isNotEmpty()) added += direct.size.also { importPhotos(direct, quiet = true) }
            val main = when {
                added == 0 && failed == 0 && notPhotos == 0 -> "Already in your Studio"
                added == 0 && failed == 0 -> null
                failed > 0 -> "Imported $added, couldn't read $failed"
                added == 1 -> "Imported 1 photo"
                else -> "Imported $added photos"
            }
            val skipped = when (notPhotos) {
                0 -> null
                1 -> "skipped 1 file that isn't a photo"
                else -> "skipped $notPhotos files that aren't photos"
            }
            message = listOfNotNull(main, skipped).joinToString(", ").replaceFirstChar { it.uppercase() }
        }
    }

    /** Same key for a gallery link and a photo-picker link to the same phone photo. */
    fun mediaKey(uri: Uri): String {
        val id = uri.lastPathSegment
        return if (uri.authority == MediaStore.AUTHORITY && id != null && id.all { it.isDigit() }) "media:$id" else uri.toString()
    }

    /** Draws a Studio thumbnail with that photo's own edits, and caches it on disk. */
    private fun refreshThumb(item: StudioItem, useCache: Boolean = false) {
        studioThumbJobs[item.id]?.cancel()
        studioThumbJobs[item.id] = viewModelScope.launch {
            thumbGate.withPermit {
                val ctx = getApplication<Application>()
                if (withContext(Dispatchers.IO) { RawDecoder.isRaw(ctx, item.uri) }) studioRaw[item.id] = true
                if (useCache) {
                    val cached = withContext(Dispatchers.IO) { studioStore.readThumb(item.id) }
                    if (cached != null) {
                        // Still on the phone? (It may have been deleted from the Gallery.)
                        val exists = withContext(Dispatchers.IO) {
                            try { ctx.contentResolver.openFileDescriptor(item.uri, "r")?.use { true } ?: false } catch (e: Exception) { false }
                        }
                        if (exists) studioMissing.remove(item.id) else studioMissing[item.id] = true
                        putThumb(item.id, cached)
                        return@launch
                    }
                }
                val src = withContext(Dispatchers.IO) {
                    try { BitmapIO.decode(ctx, item.uri, STUDIO_THUMB_EDGE) } catch (e: Throwable) { null }
                }
                if (src == null) { studioMissing[item.id] = true; return@launch }
                studioMissing.remove(item.id)
                val p = item.params
                val out = if (p == null) src else withContext(Dispatchers.Default) {
                    try {
                        ImageEngine.render(src, p, ImageEngine.computeStats(src), detail = false)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        src
                    }
                }
                putThumb(item.id, out)
                withContext(Dispatchers.IO) { studioStore.writeThumb(item.id, out) }
            }
        }
    }

    private fun putThumb(id: Long, bmp: Bitmap) {
        studioThumbs[id] = bmp
        thumbOrder.remove(id)
        thumbOrder.add(id)
        while (thumbOrder.size > MAX_THUMBS_IN_MEMORY) {
            val oldest = thumbOrder.first()
            thumbOrder.remove(oldest)
            studioThumbs.remove(oldest)
        }
    }

    /** Called by a grid cell that needs its thumbnail. */
    fun ensureThumb(id: Long) {
        if (studioThumbs.containsKey(id) || studioThumbJobs[id]?.isActive == true) return
        studio.firstOrNull { it.id == id }?.let { refreshThumb(it, useCache = true) }
    }

    private fun scheduleSave() {
        val id = currentId ?: return
        saveJob?.cancel()
        saveJob = viewModelScope.launch {
            delay(500)
            saveCurrent(id)
        }
    }

    /** Writes pending editor changes to the open Studio photo right away. */
    fun flushSave() {
        saveJob?.cancel()
        currentId?.let { saveCurrent(it) }
    }

    private fun saveCurrent(id: Long) {
        if (id != currentId || source == null) return
        val stored = params.takeIf { it != EditParams() }
        val item = studio.firstOrNull { it.id == id } ?: return
        if (item.params == stored) return
        val updated = item.copy(params = stored)
        updateStudio(studio.map { if (it.id == id) updated else it })
        refreshThumb(updated)
    }

    private fun displayName(uri: Uri): String {
        if (uri.scheme == "file") {
            // Private copy: "<time>_<original name>".
            return uri.lastPathSegment?.substringAfter('_')?.substringBeforeLast('.')?.takeIf { it.isNotBlank() } ?: "this photo"
        }
        val name = try {
            getApplication<Application>().contentResolver
                .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        } catch (e: Exception) {
            null
        }
        return name?.substringBeforeLast('.')?.takeIf { it.isNotBlank() } ?: "this photo"
    }

    fun toggleSelect(id: Long) {
        selection = if (id in selection) selection - id else selection + id
    }

    fun selectAll(ids: Collection<Long>) { selection = ids.toSet() }

    fun clearSelection() { selection = emptySet(); selectMode = false }

    fun startSelecting() { selectMode = true }

    fun copyEdits(id: Long) {
        val item = studio.firstOrNull { it.id == id } ?: return
        clipboard = CopiedEdits(item.params ?: EditParams(), displayName(item.uri), id)
        message = "Edits copied — select photos and tap Paste"
    }

    /** Copy in the editor: the open photo's current edits. */
    fun copyCurrent() {
        if (sheet != null) doneSheet()
        val item = studio.firstOrNull { it.id == currentId }
        clipboard = CopiedEdits(params, item?.let { displayName(it.uri) } ?: "this photo", currentId)
        message = "Edits copied"
    }

    fun clearClipboard() { clipboard = null }

    /** Paste in the editor: applies the chosen parts to the open photo (undo works as usual). */
    fun pasteCurrent(parts: Set<PastePart>) {
        if (sheet != null) doneSheet()
        val c = clipboard ?: return
        change(params.pasteFrom(c.params, parts))
        message = "Edits pasted"
    }

    private fun offerUndo(text: String, before: List<StudioItem>) {
        studioUndo = before
        undoOffer = text to { undoStudio() }
        message = text
    }

    fun undoStudio() {
        val before = studioUndo ?: return
        studioUndo = null
        val now = studio.associateBy { it.id }
        updateStudio(before)
        before.filter { now[it.id] != it }.forEach { refreshThumb(it) }
        syncCurrent()
    }

    /**
     * If a Studio action changed the photo that is loaded in the editor, load its new edits
     * so a later change (e.g. applying a recipe) doesn't bring back the old ones.
     */
    private fun syncCurrent() {
        val id = currentId ?: return
        if (source == null) return
        val item = studio.firstOrNull { it.id == id } ?: return
        val p = item.params ?: EditParams()
        if (p == params) return
        saveJob?.cancel()
        params = p
        committed = p
        undoStack.clear(); redoStack.clear(); updateUndo()
        requestRender(); renderThumbs()
    }

    /** The photos Paste will change: the selection, without the photo the edits came from. */
    val pasteTargets: Set<Long>
        get() {
            val from = clipboard?.fromId
            val t = if (from == null) selection else selection - from
            return t.ifEmpty { selection }
        }

    fun pasteToSelection(parts: Set<PastePart>) {
        val c = clipboard ?: return
        val targets = pasteTargets
        if (targets.isEmpty() || parts.isEmpty()) return
        val before = studio
        val updated = studio.map { item ->
            if (item.id !in targets) item else {
                val p = (item.params ?: EditParams()).pasteFrom(c.params, parts)
                item.copy(params = p.takeIf { it != EditParams() })
            }
        }
        updateStudio(updated)
        updated.filter { it.id in targets }.forEach { refreshThumb(it) }
        clearSelection()
        syncCurrent()
        justPasted = targets
        pastedJob?.cancel()
        pastedJob = viewModelScope.launch { delay(4000); justPasted = emptySet() }
        offerUndo(if (targets.size == 1) "Pasted to 1 photo" else "Pasted to ${targets.size} photos", before)
    }

    fun resetSelection() {
        val targets = selection
        if (targets.isEmpty()) return
        val before = studio
        val updated = studio.map { if (it.id in targets) it.copy(params = null) else it }
        updateStudio(updated)
        updated.filter { it.id in targets }.forEach { refreshThumb(it) }
        clearSelection()
        syncCurrent()
        offerUndo("Reset ${targets.size} photo" + if (targets.size == 1) "" else "s", before)
    }

    fun removeSelection() {
        val targets = selection
        if (targets.isEmpty()) return
        val before = studio
        updateStudio(studio.filterNot { it.id in targets })
        targets.forEach { id ->
            studioThumbJobs.remove(id)?.cancel()
            studioThumbs.remove(id)
            thumbOrder.remove(id)
            studioMissing.remove(id)
            viewModelScope.launch(Dispatchers.IO) { studioStore.deleteThumb(id) }
        }
        if (currentId in targets) { flushSave(); currentId = null }
        clearSelection()
        offerUndo("Removed ${targets.size} from Studio (originals are kept)", before)
    }

    companion object {
        const val STUDIO_THUMB_EDGE = 360
        /** ~0.4 MB each: about 60 MB at most, whatever the size of the Studio. */
        const val MAX_THUMBS_IN_MEMORY = 150
        /** Preview long edge: sharp on phones and foldables, fast enough on low-end chips. */
        const val PREVIEW_EDGE = 1440
        /** Largest sharp copy drawn while zoomed in (about 16 MP). */
        const val DETAIL_MAX_EDGE = 4900
        const val THUMB_EDGE = 200
    }
}
