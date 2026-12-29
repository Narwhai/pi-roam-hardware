// The plugin's texts people read: its figures, its panel and the words it says when the machine doesn't tell.

import { hardwarePlugin } from "./plugin.ts";

export const messages = hardwarePlugin.messages({
	en: {
		title: "Hardware",
		cpu: "CPU",
		gpu: "GPU",
		load: "Load",
		temperature: "Temperature",
		inUse: "In use",
		memory: "Memory",
		gpuMemory: "Memory in use",
		/** What the control says of itself: every figure. */
		summary: (figures: string) => `Hardware: ${figures}`,
		said: (name: string, load: string, temp: string | null) =>
			temp === null ? `${name} ${load}` : `${name} ${load} at ${temp}`,
		/** A figure: its load and its temperature, `45% · 52°`. */
		figure: (load: string, temp: string | null) => (temp === null ? load : `${load} · ${temp}`),
		degrees: (celsius: string) => `${celsius}°`,
		percent: (value: string) => `${value}%`,
		noGpu: "No GPU found on this machine.",
	},
});
