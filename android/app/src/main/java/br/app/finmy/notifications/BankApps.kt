package br.app.finmy.notifications

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.edit

/** App de banco conhecido: pacote → nome e código COMPE (para achar o cartão/carteira do mesmo banco). */
data class BankApp(val packageName: String, val label: String, val bank: String?)

/** Apps de banco cujas notificações são lidas (010). Por padrão, os conhecidos; a pessoa liga/desliga no Perfil. */
object BankApps {
    val KNOWN = listOf(
        BankApp("br.com.intermedium", "Inter", "077"),
        BankApp("com.picpay", "PicPay", "380"),
        BankApp("br.com.sicredimobi.smart", "Sicredi", "748"),
        BankApp("com.nu.production", "Nubank", "260"),
        BankApp("com.itau", "Itaú", "341"),
        BankApp("com.bradesco", "Bradesco", "237"),
        BankApp("br.com.bb.android", "Banco do Brasil", "001"),
        BankApp("br.com.gabba.Caixa", "Caixa", "104"),
        BankApp("com.santander.app", "Santander", "033"),
        BankApp("com.c6bank.app", "C6 Bank", "336"),
        BankApp("com.mercadopago.wallet", "Mercado Pago", "323"),
        BankApp("br.com.uol.ps.myaccount", "PagBank", "290"),
        BankApp("br.com.sicoobnet", "Sicoob", "756"),
    )

    /** Apps de conversa e e-mail: citam "Pix de R$ 50" em mensagens, mas nunca são lidos nem sugeridos. */
    val NEVER_SUGGEST = setOf(
        "com.whatsapp",
        "com.whatsapp.w4b",
        "org.telegram.messenger",
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.google.android.gm",
        "com.microsoft.office.outlook",
        "com.instagram.android",
        "com.facebook.orca",
    )

    private const val PREFS = "finmy_bank_apps"
    private const val DISABLED = "disabled"
    private const val EXTRA = "extra"
    private const val BANK_PREFIX = "bank:"

    fun find(packageName: String): BankApp? = KNOWN.firstOrNull { it.packageName == packageName }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Lê este app? Conhecidos: sim, salvo se desligado. Outros: só se a pessoa ligou. */
    fun isEnabled(context: Context, packageName: String): Boolean {
        val p = prefs(context)
        return if (find(packageName) != null) packageName !in p.getStringSet(DISABLED, emptySet())!!
        else packageName in p.getStringSet(EXTRA, emptySet())!!
    }

    fun setEnabled(context: Context, packageName: String, enabled: Boolean) {
        val p = prefs(context)
        if (find(packageName) != null) {
            val set = p.getStringSet(DISABLED, emptySet())!!.toMutableSet().apply { if (enabled) remove(packageName) else add(packageName) }
            p.edit { putStringSet(DISABLED, set) }
        } else {
            val set = p.getStringSet(EXTRA, emptySet())!!.toMutableSet().apply { if (enabled) add(packageName) else remove(packageName) }
            p.edit {
                putStringSet(EXTRA, set)
                if (!enabled) remove(BANK_PREFIX + packageName)
            }
        }
    }

    /** Apps que a pessoa adicionou (fora da lista conhecida), como o "Sicredi X" ou outro app do mesmo banco. */
    fun extras(context: Context): Set<String> = prefs(context).getStringSet(EXTRA, emptySet())!!.toSet()

    /**
     * Banco (código COMPE) do app: o conhecido ou o que a pessoa escolheu ao adicionar o app; com ele o servidor acha o
     * cartão/carteira certos.
     */
    fun bankFor(context: Context, packageName: String): String? =
        find(packageName)?.bank ?: prefs(context).getString(BANK_PREFIX + packageName, null)

    fun setBank(context: Context, packageName: String, bank: String?) {
        if (find(packageName) != null) return
        prefs(context).edit { if (bank.isNullOrBlank()) remove(BANK_PREFIX + packageName) else putString(BANK_PREFIX + packageName, bank) }
    }

    /** Nome do app como aparece no aparelho (ou o pacote, se não der para ler). */
    fun label(context: Context, packageName: String): String = find(packageName)?.label ?: runCatching {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString()
    }.getOrDefault(packageName)

    /** Apps de banco conhecidos instalados no aparelho (visíveis pelo `<queries>` de apps com ícone na tela inicial). */
    fun installed(context: Context): List<BankApp> = KNOWN.filter { isInstalled(context.packageManager, it.packageName) }

    /** Apps com ícone na tela inicial (para a pessoa adicionar qualquer app de banco), em ordem alfabética. */
    fun launchable(context: Context): List<Pair<String, String>> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(intent, 0)
            .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
            .filter { (pkg, _) -> pkg != context.packageName }
            .distinctBy { it.first }
            .sortedBy { it.second.lowercase() }
    }

    private fun isInstalled(pm: PackageManager, pkg: String) = try {
        pm.getPackageInfo(pkg, 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }
}
