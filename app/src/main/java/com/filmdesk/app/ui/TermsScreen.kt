package com.filmdesk.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Canvas
import com.filmdesk.app.ui.theme.FD
import java.text.DateFormat
import java.util.Date

/** Terms of use (EULA) acceptance, stored per terms version. */
object Legal {
    /** Raise this when the EULA text changes in a way people must agree to again. */
    const val TERMS_VERSION = 1
    private const val PREFS = "legal"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun accepted(ctx: Context): Boolean = prefs(ctx).getInt("termsVersion", 0) >= TERMS_VERSION

    fun accept(ctx: Context) {
        prefs(ctx).edit().putInt("termsVersion", TERMS_VERSION).putLong("acceptedAt", System.currentTimeMillis()).apply()
    }

    fun acceptedAt(ctx: Context): Long = prefs(ctx).getLong("acceptedAt", 0L)

    fun read(ctx: Context, name: String): String =
        runCatching { ctx.assets.open("legal/$name").bufferedReader(Charsets.UTF_8).use { it.readText() } }
            .getOrDefault("")
}

/** The Viewfinder mark: frame corners with a sun in the middle. */
@Composable
private fun ViewfinderMark(size: Int) {
    Canvas(Modifier.size(size.dp)) {
        val s = this.size.width
        val w = s * 0.0625f
        val k = s * 0.225f
        val a = s * 0.075f
        val b = s - a
        fun l(x1: Float, y1: Float, x2: Float, y2: Float) = drawLine(FD.Amber, Offset(x1, y1), Offset(x2, y2), w, StrokeCap.Round)
        l(a, a, a + k, a); l(a, a, a, a + k)
        l(b, a, b - k, a); l(b, a, b, a + k)
        l(a, b, a + k, b); l(a, b, a, b - k)
        l(b, b, b - k, b); l(b, b, b, b - k)
        drawCircle(FD.Amber, radius = s * 0.175f)
    }
}

@Composable
private fun Point(icon: ImageVector, title: String, body: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(
            Modifier.size(32.dp).clip(RoundedCornerShape(9.dp)).background(FD.AmberDim),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, contentDescription = null, tint = FD.Amber, modifier = Modifier.size(18.dp)) }
        Column {
            Text(title, color = FD.Text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text(body, color = FD.Muted, fontSize = 13.sp, lineHeight = 18.sp)
        }
    }
}

/** First launch: short summary, the terms, Agree & continue / Decline. */
@Composable
fun TermsGate(onAgree: () -> Unit, onDecline: () -> Unit) {
    val ctx = LocalContext.current
    val eula = remember { Legal.read(ctx, "EULA.txt") }
    Column(
        Modifier.fillMaxSize().background(FD.Bg).padding(start = 22.dp, end = 22.dp, top = 28.dp, bottom = 16.dp)
    ) {
        ViewfinderMark(44)
        Text(
            "Welcome to Lumora Film", color = FD.Text, fontSize = 26.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(top = 18.dp),
        )
        Text(
            "Before you start, please read and agree to the terms of use.",
            color = FD.Muted, fontSize = 15.sp, lineHeight = 21.sp, modifier = Modifier.padding(top = 8.dp),
        )
        Column(Modifier.padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Point(Icons.Filled.Check, "Free to use", "Edit, sell and share your photos. They're yours.")
            Point(Icons.Filled.Lock, "Your photos stay on your phone", "Nothing is uploaded. Lumora only goes online to check for updates.")
            Point(Icons.Filled.Block, "Please don't copy or resell", "Share the official link instead of the app file. No re-uploads, no copies.")
        }
        Column(
            Modifier
                .padding(top = 20.dp)
                .weight(1f)
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(FD.Surface)
                .border(1.dp, FD.Line, RoundedCornerShape(14.dp))
                .verticalScroll(rememberScrollState())
                .padding(14.dp)
        ) {
            Text(eula, color = Color0, fontSize = 12.5.sp, lineHeight = 18.sp)
        }
        Button(
            onClick = onAgree,
            colors = ButtonDefaults.buttonColors(containerColor = FD.Amber, contentColor = FD.OnAmber),
            modifier = Modifier.fillMaxWidth().padding(top = 16.dp).height(50.dp),
        ) { Text("Agree & continue", fontWeight = FontWeight.SemiBold, fontSize = 16.sp) }
        TextButton(onClick = onDecline, modifier = Modifier.fillMaxWidth().height(44.dp)) {
            Text("Decline and close app", color = FD.Muted, fontSize = 14.sp)
        }
    }
}

private val Color0 = androidx.compose.ui.graphics.Color(0xFFCFCDC7)

/** Studio menu › Terms & licences: the terms and the open-source notices. */
@Composable
fun TermsPage(onBack: () -> Unit) {
    val ctx = LocalContext.current
    var tab by remember { mutableIntStateOf(0) }
    val eula = remember { Legal.read(ctx, "EULA.txt") }
    val notices = remember { Legal.read(ctx, "NOTICES.txt") }
    val at = remember { Legal.acceptedAt(ctx) }
    Column(Modifier.fillMaxSize().background(FD.Bg)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = FD.Text)
            }
            Text("Terms & licences", color = FD.Text, fontSize = 19.sp, fontWeight = FontWeight.Bold)
        }
        HorizontalDivider(color = FD.Line)
        Row(Modifier.padding(start = 16.dp, top = 14.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("Terms of use", "Open-source licences").forEachIndexed { i, label ->
                val on = tab == i
                Box(
                    Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(if (on) FD.Amber else FD.Surface2)
                        .clickable(onClickLabel = label) { tab = i }
                        .padding(horizontal = 14.dp, vertical = 9.dp)
                ) {
                    Text(label, color = if (on) FD.OnAmber else FD.Text, fontSize = 13.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium)
                }
            }
        }
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 10.dp)
        ) {
            Text(if (tab == 0) eula else notices, color = Color0, fontSize = 13.5.sp, lineHeight = 21.sp)
            Spacer(Modifier.height(16.dp))
        }
        if (at > 0) {
            HorizontalDivider(color = FD.Line)
            Row(
                Modifier.fillMaxWidth().background(FD.Surface).padding(horizontal = 20.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.Check, contentDescription = null, tint = androidx.compose.ui.graphics.Color(0xFF7FC4A0), modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(10.dp))
                Text(
                    "You agreed on " + DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(at)),
                    color = FD.Muted, fontSize = 13.sp,
                )
            }
        }
    }
}
