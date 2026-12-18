package com.agustinbanchio.excalidraw.i18n

import java.util.Locale

enum class ExcalidrawLocale(
    val code: String,
    val displayName: String,
    val locale: Locale,
) {
    ENGLISH("en", "English", Locale.ENGLISH),
    SIMPLIFIED_CHINESE("zh-CN", "简体中文", Locale.SIMPLIFIED_CHINESE),
    ;

    override fun toString(): String = displayName

    companion object {
        fun fromCode(code: String?): ExcalidrawLocale =
            entries.firstOrNull { it.code == code } ?: ENGLISH
    }
}
