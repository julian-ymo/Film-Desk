package com.filmdesk.app.ui

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import androidx.compose.foundation.clickable
import androidx.compose.ui.geometry.Offset
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.Stable
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.geometry.Size
import androidx.compose.foundation.Canvas
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.coroutineScope
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenu
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.ContentPaste
import androidx.compose.material.icons.filled.ContentCopy
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.Crop
import androidx.compose.material.icons.filled.Flip
import androidx.compose.material.icons.filled.FilterVintage
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.RotateLeft
import androidx.compose.material.icons.filled.RotateRight
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.filmdesk.app.model.ASPECTS
import com.filmdesk.app.model.FILM_SIMS
import com.filmdesk.app.model.FilmSim
import com.filmdesk.app.ui.theme.FD
import kotlin.math.roundToInt

import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.HorizontalDivider
import com.filmdesk.app.model.simCode
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.Movie

@Composable
fun EditorScreen(vm: EditorViewModel) {
    if (vm.curveMode) {
        CurveScreen(vm)
        return
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
        // Wide = unfolded foldable, tablet, or phone in landscape.
        val wide = maxWidth >= 600.dp
        val panelWidth = if (maxWidth >= 840.dp) 380.dp else 330.dp
        if (wide) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    EditorTopBar(vm)
                    if (vm.tab == EditorTab.Crop) CropView(vm, Modifier.weight(1f).fillMaxWidth())
                    else PreviewArea(vm, Modifier.weight(1f).fillMaxWidth().padding(horizontal = 12.dp))
                    EditorTabs(vm)
                }
                Column(
                    Modifier
                        .width(panelWidth)
                        .fillMaxHeight()
                        .background(FD.Bg)
                ) {
                    Spacer(Modifier.height(48.dp))
                    BottomArea(vm, Modifier.fillMaxWidth().weight(1f, fill = false))
                }
            }
        } else {
            // One panel height for every tab, so the photo doesn't change size when switching
            // tabs (the Curve screen uses the same photo size).
            val panel = maxHeight * PANEL_FRACTION
            Column(Modifier.fillMaxSize()) {
                EditorTopBar(vm)
                if (vm.tab == EditorTab.Crop) CropView(vm, Modifier.weight(1f).fillMaxWidth())
                else PreviewArea(vm, Modifier.weight(1f).fillMaxWidth())
                // Crop's tools are short: give the rest of the space to the photo being cropped.
                BottomArea(
                    vm,
                    Modifier.fillMaxWidth().then(
                        if (vm.tab == EditorTab.Crop) Modifier.heightIn(max = panel) else Modifier.height(panel)
                    ),
                )
                EditorTabs(vm)
            }
        }
    }
}

/** Share of the phone screen height used by the tool panel under the photo. */
internal const val PANEL_FRACTION = 0.44f

/** Under the photo: the open option panel, or the current tab's tools. */
@Composable
private fun BottomArea(vm: EditorViewModel, modifier: Modifier) {
    Box(modifier, contentAlignment = Alignment.BottomCenter) {
        val sheet = vm.sheet
        when {
            // Q Menu boxes open inside the grid: same call site with or without a box,
            // so the grid keeps its scroll position.
            vm.tab == EditorTab.QMenu && (sheet == null || sheet.startsWith("q:")) -> QMenuPanel(vm)
            sheet == null -> when (vm.tab) {
                EditorTab.Film -> FilmTab(vm)
                EditorTab.QMenu -> QMenuPanel(vm)
                EditorTab.Pro -> ProPanel(vm)
                EditorTab.Crop -> Column {
                    Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) { CropTools(vm) }
                    HorizontalDivider(color = FD.Line, thickness = 0.5.dp)
                    CropConfirmBar(vm)
                }
            }
            sheet == "film" -> FilmStrengthSheet(vm)
            sheet.startsWith("pro:") -> ProSheet(vm, sheet.removePrefix("pro:"))
            else -> FilmTab(vm)
        }
    }
}

@Composable
private fun EditorTopBar(vm: EditorViewModel) {
    var showSave by remember { mutableStateOf(false) }
    var showPaste by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    val btn = Modifier.size(40.dp)
    Row(
        Modifier.fillMaxWidth().height(48.dp).padding(horizontal = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = { vm.leaveEditor() }, modifier = Modifier.size(44.dp)) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = FD.Text)
        }
        Spacer(Modifier.weight(1f))
        IconButton(onClick = vm::undo, enabled = vm.canUndo, modifier = btn) {
            Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = "Undo", tint = if (vm.canUndo) FD.Text else FD.Line)
        }
        IconButton(onClick = vm::redo, enabled = vm.canRedo, modifier = btn) {
            Icon(Icons.AutoMirrored.Filled.Redo, contentDescription = "Redo", tint = if (vm.canRedo) FD.Text else FD.Line)
        }
        Box {
            IconButton(onClick = { menu = true }, modifier = btn) {
                Icon(Icons.Filled.MoreHoriz, contentDescription = "More", tint = FD.Text)
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = FD.Surface2) {
                DropdownMenuItem(
                    text = { Text("Copy edits", color = FD.Text) },
                    leadingIcon = { Icon(Icons.Filled.ContentCopy, contentDescription = null, tint = FD.Text) },
                    enabled = vm.hasImage,
                    onClick = { menu = false; vm.copyCurrent() },
                )
                val canPaste = vm.clipboard != null && vm.hasImage
                DropdownMenuItem(
                    text = { Text("Paste edits", color = if (canPaste) FD.Text else FD.Muted) },
                    leadingIcon = { Icon(Icons.Filled.ContentPaste, contentDescription = null, tint = if (canPaste) FD.Text else FD.Muted) },
                    enabled = canPaste,
                    onClick = { menu = false; showPaste = true },
                )
                HorizontalDivider(color = FD.Line)
                DropdownMenuItem(
                    text = { Text("Apply a recipe", color = FD.Text) },
                    leadingIcon = { Icon(Icons.Filled.FilterVintage, contentDescription = null, tint = FD.Text) },
                    onClick = { menu = false; vm.openRecipes() },
                )
                DropdownMenuItem(
                    text = { Text("Save as recipe", color = FD.Text) },
                    leadingIcon = { Icon(Icons.Filled.BookmarkAdd, contentDescription = null, tint = FD.Text) },
                    onClick = { menu = false; showSave = true },
                )
            }
        }
        TextButton(
            onClick = { vm.openExport() },
            enabled = vm.hasImage,
            contentPadding = PaddingValues(horizontal = 12.dp),
        ) {
            Text(
                "Export", fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1,
                color = if (vm.hasImage) FD.Amber else FD.Muted,
            )
        }
    }

    val clip = vm.clipboard
    if (showPaste && clip != null) {
        PasteSheet(
            title = "Paste edits to this photo",
            from = clip.fromName,
            confirm = "Paste",
            onDismiss = { showPaste = false },
            onPaste = { parts -> showPaste = false; vm.pasteCurrent(parts) },
        )
    }

    if (showSave) {
        var name by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showSave = false },
            title = { Text("Save as recipe") },
            text = {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(60) },
                    singleLine = true,
                    label = { Text("Recipe name") },
                    placeholder = { Text("e.g. Street Chrome") },
                )
            },
            confirmButton = {
                TextButton(onClick = { vm.saveRecipe(name); showSave = false }) { Text("Save", color = FD.Amber) }
            },
            dismissButton = {
                TextButton(onClick = { showSave = false }) { Text("Cancel", color = FD.Muted) }
            },
            containerColor = FD.Surface,
        )
    }
}

@Composable
internal fun PreviewArea(vm: EditorViewModel, modifier: Modifier) {
    var showOriginal by remember { mutableStateOf(false) }
    val picking = vm.curvePicker
    val shown: Bitmap? = vm.preview ?: vm.source
    val imgW = shown?.width ?: 0
    val imgH = shown?.height ?: 0
    // Zoom: 1 = fitted. Reset for another photo or a new crop shape.
    val zoom = remember(vm.currentId, imgW, imgH) { PhotoZoom() }
    BoxWithConstraints(modifier.background(Color.Black).clipToBounds(), contentAlignment = Alignment.Center) {
        val boxW = constraints.maxWidth.toFloat()
        val boxH = constraints.maxHeight.toFloat()
        val fit = if (imgW > 0 && imgH > 0) min(boxW / imgW, boxH / imgH) else 1f
        zoom.layout(boxW, boxH, imgW * fit, imgH * fit)
        // Zoom at which one screen pixel shows one pixel of the original photo.
        val oneToOne = (vm.detailGain / fit).coerceAtLeast(1f)
        zoom.maxZoom = max(4f, oneToOne * 2f).coerceAtMost(16f)
        val zoomedIn = zoom.zoom > 1.01f
        // Sharp copy once the editing copy's pixels get enlarged.
        val wantDetail = zoom.zoom * fit > 1.15f
        LaunchedEffect(wantDetail, vm.params, vm.currentId) {
            if (wantDetail) vm.requestDetail()
        }
        // Zoomed back out: free the big copies so normal editing has the memory.
        LaunchedEffect(zoomedIn) { if (!zoomedIn) vm.dropDetail() }

        Box(
            Modifier
                .fillMaxSize()
                .pointerInput(picking, imgW, imgH) {
                    detectTapGestures(
                        onTap = { pos ->
                            if (picking && imgW > 0 && imgH > 0) {
                                // Curve eyedropper: map the tap through the zoom to the bitmap.
                                val (fx, fy) = zoom.toImage(pos)
                                if (fx in 0f..1f && fy in 0f..1f) vm.sampleAt(fx, fy)
                            }
                        },
                        onDoubleTap = { pos -> zoom.toggle(pos, if (oneToOne >= 1.5f) oneToOne else 2.5f) },
                        onPress = {
                            if (!picking) {
                                // Hold to compare: shown after a moment, so a pan or pinch doesn't flash it.
                                coroutineScope {
                                    val show = launch { delay(180); showOriginal = true }
                                    tryAwaitRelease()
                                    show.cancel()
                                    showOriginal = false
                                }
                            }
                        },
                    )
                }
                .pointerInput(zoom) {
                    // Two fingers: zoom around the fingers. One finger moves a zoomed photo.
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false)
                        var panning = false
                        var travel = 0f
                        do {
                            val e = awaitPointerEvent()
                            val pressed = e.changes.count { it.pressed }
                            if (pressed >= 2) {
                                zoom.zoomBy(e.calculateZoom(), e.calculateCentroid(useCurrent = true))
                                zoom.panBy(e.calculatePan())
                                e.changes.forEach { it.consume() }
                                panning = true
                            } else if (pressed == 1 && zoom.zoom > 1.01f) {
                                val pan = e.calculatePan()
                                if (!panning) {
                                    travel += pan.getDistance()
                                    if (travel > viewConfiguration.touchSlop) panning = true
                                }
                                if (panning) {
                                    zoom.panBy(pan)
                                    e.changes.forEach { it.consume() }
                                }
                            }
                        } while (e.changes.any { it.pressed })
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            val sharp = vm.detail.takeIf { zoomedIn && vm.detailFor == vm.params }
            val bmp: Bitmap? = if (showOriginal) (vm.original ?: vm.source) else (sharp ?: vm.preview ?: vm.source)
            if (vm.loading || bmp == null) {
                CircularProgressIndicator(color = FD.Amber)
            } else {
                val img = remember(bmp) { bmp.asImageBitmap() }
                val density = LocalDensity.current
                Image(
                    img, contentDescription = "Photo preview",
                    modifier = Modifier
                        .size(with(density) { (imgW * fit).toDp() }, with(density) { (imgH * fit).toDp() })
                        .graphicsLayer {
                            scaleX = zoom.zoom; scaleY = zoom.zoom
                            translationX = zoom.pan.x; translationY = zoom.pan.y
                        },
                    contentScale = ContentScale.FillBounds,
                    filterQuality = FilterQuality.High,
                )
            }
        }

        val sim = FILM_SIMS[vm.params.sim]
        Text(
            (if (vm.currentIsRaw) "RAW · " else "") +
                if (showOriginal) "ORIGINAL" else sim.short.uppercase() + if (vm.params.simStrength < 1f) " · ${(vm.params.simStrength * 100).roundToInt()}%" else "",
            modifier = Modifier.align(Alignment.TopStart).padding(horizontal = 12.dp, vertical = 8.dp),
            color = FD.Text.copy(alpha = 0.85f), fontSize = 10.sp, fontFamily = FD.Mono, letterSpacing = 1.sp,
        )
        if (vm.rendering && !vm.loading) {
            CircularProgressIndicator(
                color = FD.Amber, strokeWidth = 2.dp,
                modifier = Modifier.align(Alignment.TopEnd).padding(12.dp).size(14.dp),
            )
        }
        if (zoomedIn && !vm.loading) {
            // Zoom level (1:1 = one pixel of the original per screen pixel), map and Fit.
            val pct = zoom.zoom / oneToOne
            Text(
                if (abs(pct - 1f) < 0.04f) "1:1" else "${(pct * 100).roundToInt()}%",
                color = FD.Amber, fontSize = 12.sp, fontFamily = FD.Mono,
                modifier = Modifier.align(Alignment.TopEnd).padding(top = 8.dp, end = if (vm.rendering) 34.dp else 10.dp)
                    .clip(RoundedCornerShape(14.dp)).background(Color(0xBF0A0A0A))
                    .border(1.dp, Color(0xFF444444), RoundedCornerShape(14.dp))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            )
            shown?.let { ZoomMap(it, zoom, Modifier.align(Alignment.BottomStart).padding(10.dp)) }
            Text(
                "Fit", color = FD.Text, fontSize = 13.sp,
                modifier = Modifier.align(Alignment.BottomEnd).padding(10.dp)
                    .clip(RoundedCornerShape(16.dp)).background(Color(0xCC0A0A0A))
                    .border(1.dp, Color(0xFF555555), RoundedCornerShape(16.dp))
                    .clickable(onClickLabel = "Fit the photo") { zoom.reset() }
                    .padding(horizontal = 12.dp, vertical = 5.dp),
            )
        }
        if (picking && !vm.loading && shown != null) {
            Badge("TAP TO SAMPLE A COLOUR", Modifier.align(Alignment.BottomCenter).padding(10.dp))
        }
    }
}

/** Small map in the corner while zoomed in: the whole photo and the part on screen. */
@Composable
private fun ZoomMap(bmp: Bitmap, zoom: PhotoZoom, modifier: Modifier) {
    val img = remember(bmp) { bmp.asImageBitmap() }
    val ratio = bmp.width / bmp.height.toFloat()
    val w = if (ratio >= 1f) 96.dp else 96.dp * ratio
    val h = if (ratio >= 1f) 96.dp / ratio else 96.dp
    Box(modifier.size(w, h).clip(RoundedCornerShape(4.dp)).border(1.dp, Color(0xFF666666), RoundedCornerShape(4.dp))) {
        Image(img, contentDescription = null, modifier = Modifier.fillMaxSize().graphicsLayer { alpha = 0.55f }, contentScale = ContentScale.FillBounds)
        Canvas(Modifier.fillMaxSize()) {
            val r = zoom.visibleRect()
            drawRect(
                FD.Amber, topLeft = Offset(r[0] * size.width, r[1] * size.height),
                size = Size((r[2] - r[0]) * size.width, (r[3] - r[1]) * size.height),
                style = Stroke(2.dp.toPx()),
            )
        }
    }
}

/** Pinch-zoom state of the photo preview. Pan is the photo centre's offset from the view centre (px). */
@Stable
internal class PhotoZoom {
    var zoom by mutableFloatStateOf(1f); private set
    var pan by mutableStateOf(Offset.Zero); private set
    var maxZoom = 8f
    private var boxW = 1f
    private var boxH = 1f
    private var dw = 1f
    private var dh = 1f

    fun layout(bw: Float, bh: Float, w: Float, h: Float) {
        boxW = bw; boxH = bh; dw = max(w, 1f); dh = max(h, 1f)
    }

    fun reset() { zoom = 1f; pan = Offset.Zero }

    /** Zooms by [factor] keeping the point under [centroid] (view px) still. */
    fun zoomBy(factor: Float, centroid: Offset) {
        if (factor == 1f || factor.isNaN()) return
        val z0 = zoom
        val z1 = (z0 * factor).coerceIn(1f, maxZoom)
        val c = centroid - Offset(boxW / 2f, boxH / 2f)
        pan = c - (c - pan) * (z1 / z0)
        zoom = z1
        clamp()
    }

    fun panBy(d: Offset) {
        if (zoom <= 1.001f) return
        pan += d
        clamp()
    }

    /** Double-tap: zoom to [target] around the tap, or back to fit. */
    fun toggle(at: Offset, target: Float) {
        if (zoom > 1.01f) reset() else zoomBy(target.coerceAtMost(maxZoom) / zoom, at)
    }

    /** View position → fraction of the photo (0..1 inside it). */
    fun toImage(pos: Offset): Pair<Float, Float> {
        val p = (pos - Offset(boxW / 2f, boxH / 2f) - pan) / zoom
        return (p.x / dw + 0.5f) to (p.y / dh + 0.5f)
    }

    /** Part of the photo on screen, as fractions [l, t, r, b]. */
    fun visibleRect(): FloatArray {
        val (l, t) = toImage(Offset.Zero)
        val (r, b) = toImage(Offset(boxW, boxH))
        return floatArrayOf(l.coerceIn(0f, 1f), t.coerceIn(0f, 1f), r.coerceIn(0f, 1f), b.coerceIn(0f, 1f))
    }

    private fun clamp() {
        if (zoom <= 1.001f) { zoom = 1f; pan = Offset.Zero; return }
        val mx = max(0f, (dw * zoom - boxW) / 2f)
        val my = max(0f, (dh * zoom - boxH) / 2f)
        pan = Offset(pan.x.coerceIn(-mx, mx), pan.y.coerceIn(-my, my))
    }
}

@Composable
internal fun Badge(text: String, modifier: Modifier) {
    Text(
        text,
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(Color(0xCC0B0B0C))
            .padding(horizontal = 8.dp, vertical = 4.dp),
        color = FD.Text, fontSize = 11.sp, fontFamily = FD.Mono,
    )
}

@Composable
private fun EditorTabs(vm: EditorViewModel) {
    Row(
        Modifier.fillMaxWidth().height(54.dp).background(Color.Black),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        EditorTab.entries.forEach { t ->
            val selected = vm.tab == t
            val icon: ImageVector = when (t) {
                EditorTab.Film -> Icons.Filled.Movie
                EditorTab.QMenu -> Icons.Filled.GridView
                EditorTab.Pro -> Icons.Filled.Tune
                EditorTab.Crop -> Icons.Filled.Crop
            }
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .selectable(selected = selected, role = Role.Tab, onClick = {
                        vm.tab = t
                        if (vm.curvePicker) vm.togglePicker()
                    }),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Icon(icon, contentDescription = null, tint = if (selected) FD.Text else FD.Muted.copy(alpha = 0.6f), modifier = Modifier.size(20.dp))
                Spacer(Modifier.height(2.dp))
                Text(
                    t.label, fontSize = 10.sp,
                    color = if (selected) FD.Text else FD.Muted.copy(alpha = 0.6f),
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                )
            }
        }
    }
}

// ------------------------------------------------------------------ Film tab

@Composable
private fun FilmTab(vm: EditorViewModel) {
    val p = vm.params
    val sim = FILM_SIMS[p.sim]
    Column(Modifier.padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(Modifier.padding(horizontal = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("FILM SIMULATION", color = FD.Muted, fontSize = 10.sp, fontFamily = FD.Mono, letterSpacing = 1.5.sp)
                Spacer(Modifier.width(10.dp))
                Text(
                    sim.name, color = FD.Text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
                Text("${p.sim + 1}/${FILM_SIMS.size}", color = FD.Muted, fontSize = 10.sp, fontFamily = FD.Mono)
            }
            Text(
                "${sim.description} · strength ${(p.simStrength * 100).roundToInt()}%",
                color = FD.Muted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        SimStrip(vm, onPick = { i ->
            if (i == vm.params.sim) vm.openSheet("film") else vm.change(vm.params.copy(sim = i))
        })
        Text(
            "Tap the selected film again for strength",
            color = FD.Muted.copy(alpha = 0.7f), fontSize = 10.sp,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
}

/** Row of film simulation thumbnails with their codes and a family colour bar. */
@Composable
internal fun SimStrip(vm: EditorViewModel, onPick: (Int) -> Unit) {
    val p = vm.params
    val listState = rememberLazyListState()
    LaunchedEffect(Unit) { listState.scrollToItem((p.sim - 1).coerceAtLeast(0)) }
    LazyRow(
        state = listState,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        contentPadding = PaddingValues(horizontal = 12.dp),
    ) {
        itemsIndexed(FILM_SIMS) { i, s ->
            SimTile(i, s, vm.simThumbs.getOrNull(i), selected = i == p.sim) { onPick(i) }
        }
    }
}

@Composable
private fun SimTile(index: Int, sim: FilmSim, thumb: Bitmap?, selected: Boolean, onClick: () -> Unit) {
    Column(
        Modifier
            .width(62.dp)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .size(62.dp)
                .background(Color(sim.swatch))
                .border(if (selected) 2.dp else 0.dp, if (selected) Color.White else Color.Transparent)
        ) {
            if (thumb != null) {
                val img = remember(thumb) { thumb.asImageBitmap() }
                Image(img, contentDescription = sim.name, modifier = Modifier.fillMaxSize().padding(if (selected) 2.dp else 0.dp), contentScale = ContentScale.Crop)
            }
        }
        Box(Modifier.fillMaxWidth().height(3.dp).background(Color(sim.swatch)))
        Spacer(Modifier.height(4.dp))
        Text(
            simCode(index), fontSize = 10.sp, maxLines = 1, fontFamily = FD.Mono, textAlign = TextAlign.Center,
            color = if (selected) Color.White else FD.Muted,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
        )
    }
}

@Composable
private fun FilmStrengthSheet(vm: EditorViewModel) {
    val p = vm.params
    val pct = (p.simStrength * 100).roundToInt()
    OptionPanel(
        onCancel = vm::cancelSheet,
        onReset = { vm.updateParams(vm.params.copy(simStrength = 1f)) },
        onDone = vm::doneSheet,
        hint = "Hold photo to compare",
    ) {
        BigValue("${FILM_SIMS[p.sim].name} · strength", "$pct%", pct != 100, onNudge = { k ->
            val n = ((vm.params.simStrength * 100).roundToInt() + k).coerceIn(0, 100)
            vm.updateParams(vm.params.copy(simStrength = n / 100f))
        })
        TickSlider(
            pct.toFloat(), 0f, 100f, 1f,
            onChange = { vm.updateParams(vm.params.copy(simStrength = it / 100f)) },
            origin = 100f, minLabel = "0%", midLabel = null, maxLabel = "100%",
            description = "Film strength", valueText = "$pct%",
        )
    }
}
