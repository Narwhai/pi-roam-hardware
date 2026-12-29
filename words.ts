// Figures in words: levels, and numbers rounded for a title bar.
import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import type { messages } from "./messages.ts";

export type T = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

export type Level = "neutral" | "warning" | "negative";

/** Where a temperature starts to matter: a CPU at 80 °C is working hard and at 90 °C throttling; a GPU's edge is hot
 * at 85 °C and at 95 °C. */
export function levelOf(temp: number | null, kind: "cpu" | "gpu"): Level {
	if (temp === null) return "neutral";
	const hot = kind === "cpu" ? 80 : 85;
	const critical = kind === "cpu" ? 90 : 95;
	return temp >= critical ? "negative" : temp >= hot ? "warning" : "neutral";
}

/** A figure's number with no decimals: 45.6 °C reads 46°, 12.4 % reads 12%. */
export function round(value: number, locale: string | undefined): string {
	return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}
