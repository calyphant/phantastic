// src/lib/utils/clipboard.ts
/**
 * Clipboard utilities
 *
 * Wraps the async Clipboard API with an execCommand fallback for older contexts.
 * Returns a boolean indicating success so callers can show feedback.
 */

/**
 * Copy text to clipboard.
 * Returns true on success, false on failure.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
	// Modern API
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to execCommand
		}
	}

	// Fallback: create a temporary textarea
	try {
		const textarea = document.createElement('textarea');
		textarea.value = text;
		textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
		document.body.appendChild(textarea);
		textarea.focus();
		textarea.select();
		const success = document.execCommand('copy');
		document.body.removeChild(textarea);
		return success;
	} catch {
		return false;
	}
}

/**
 * Read text from clipboard (requires permissions).
 * Returns null if unavailable or denied.
 */
export async function readFromClipboard(): Promise<string | null> {
	try {
		if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
			return await navigator.clipboard.readText();
		}
	} catch {
		// Permission denied or not available
	}
	return null;
}

/**
 * Copy JSON to clipboard, pretty-printed.
 */
export async function copyJson(value: unknown): Promise<boolean> {
	try {
		return await copyToClipboard(JSON.stringify(value, null, 2));
	} catch {
		return false;
	}
}
