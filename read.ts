// Reading the machine the Pi runs on: Linux's /proc and /sys, and nvidia-smi where there is one. The sums are pure
// functions over the files' text, so a test can hand them any machine; `readHardware` is the one that touches the disk,
// and the server calls it once a second.

import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { cpus, loadavg } from "node:os";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { epochNow } from "@earendil-works/pi-roam/v1";
import type { Gpu, Sample } from "./contract.ts";

/** What the reader needs of a file system: a file's text (null when there is no such file) and a folder's names. */
export type Files = {
	readonly text: (path: string) => Promise<string | null>;
	readonly list: (dir: string) => Promise<readonly string[]>;
};

export const diskFiles: Files = {
	text: async (path) => {
		try {
			return await readFile(path, "utf8");
		} catch {
			return null;
		}
	},
	list: async (dir) => {
		try {
			return await readdir(dir);
		} catch {
			return [];
		}
	},
};

/** Runs `nvidia-smi` for its one GPU: name, load %, temperature °C, memory used and total MiB; null without it. */
export type Nvidia = () => Promise<string | null>;

export const runNvidia: Nvidia = async () => {
	try {
		const { stdout } = await promisify(execFile)(
			"nvidia-smi",
			["--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
			{ timeout: 2_000 },
		);
		return stdout.trim();
	} catch {
		return null;
	}
};

/** `/proc/stat`'s `cpu` line: the counts since boot, in jiffies: user nice system idle iowait irq softirq steal … */
export type Counts = readonly number[];

export function parseStat(text: string): Counts | null {
	const line = text.split("\n").find((each) => each.startsWith("cpu "));
	if (line === undefined) return null;
	const counts = line.slice(4).trim().split(/\s+/).map(Number);
	return counts.length >= 4 && counts.every(Number.isFinite) ? counts : null;
}

/** Percent busy between two readings of `/proc/stat`: the share of jiffies that weren't idle (idle and iowait). */
export function busy(before: Counts, after: Counts): number {
	const idle = (c: Counts) => (c[3] ?? 0) + (c[4] ?? 0);
	const total = (c: Counts) => c.reduce((sum, one) => sum + one, 0);
	const idleBy = idle(after) - idle(before);
	const totalBy = total(after) - total(before);
	if (totalBy <= 0) return 0;
	return Math.max(0, Math.min(100, (100 * (totalBy - idleBy)) / totalBy));
}

/** Without `/proc/stat` (a Mac): the one-minute load average over every core, as a percent. */
export function loadAverage(loads: readonly number[] = loadavg(), cores = cpus().length): number {
	const one = loads[0];
	if (one === undefined || cores <= 0) return 0;
	return Math.min(100, (100 * one) / cores);
}

/** One temperature sensor of a chip in /sys/class/hwmon: its label ("" when none) and degrees Celsius. */
export type Sensor = { readonly label: string; readonly temp: number };
/** A chip in /sys/class/hwmon: its name and its temperature sensors. */
export type Chip = { readonly name: string; readonly sensors: readonly Sensor[] };

/** A file's or a field's number; null for none, an empty one or another text (`Number("")` would be 0). */
function numberOf(text: string | null | undefined): number | null {
	const trimmed = text?.trim() ?? "";
	const value = Number(trimmed);
	return trimmed !== "" && Number.isFinite(value) ? value : null;
}

/** Sorts names by the number in them: temp2 before temp10. */
const byNumber = (a: string, b: string) => Number(/\d+/.exec(a)?.[0]) - Number(/\d+/.exec(b)?.[0]);

/** Millidegrees as hwmon writes them, to Celsius; null for what isn't a number. */
export function celsius(millidegrees: string): number | null {
	const value = numberOf(millidegrees);
	return value !== null && value > -100_000 ? Math.round(value / 100) / 10 : null;
}

/** The chips of a folder of hwmon chips, each with its name and temperature sensors. */
export async function chips(files: Files, root = "/sys/class/hwmon"): Promise<Chip[]> {
	const out: Chip[] = [];
	for (const dir of (await files.list(root)).filter((name) => /^hwmon\d+$/.test(name)).toSorted(byNumber)) {
		const at = `${root}/${dir}`;
		const name = (await files.text(`${at}/name`))?.trim() ?? "";
		const sensors: Sensor[] = [];
		for (const file of (await files.list(at)).filter((name) => /^temp\d+_input$/.test(name)).toSorted(byNumber)) {
			const temp = celsius((await files.text(`${at}/${file}`)) ?? "");
			if (temp === null) continue;
			const label = (await files.text(`${at}/${file.replace("_input", "_label")}`))?.trim() ?? "";
			sensors.push({ label, temp });
		}
		out.push({ name, sensors });
	}
	return out;
}

/** The CPU's chip: the one its kernel driver names (AMD's k10temp or zenpower, Intel's coretemp), else a chip with a
 * sensor named like a CPU's (Tctl, Package id, CPU), else none. */
export function cpuChip(chips: readonly Chip[]): Chip | undefined {
	const driver = chips.find(({ name }) => CPU_DRIVERS.has(name));
	if (driver !== undefined && driver.sensors.length > 0) return driver;
	const named = chips
		.flatMap((chip) => chip.sensors)
		.find(({ label }) => /^(\s*Tctl|Package id|CPU|Core 0)/i.test(label));
	return named === undefined ? undefined : { name: "", sensors: [named] };
}
const CPU_DRIVERS = new Set(["k10temp", "zenpower", "coretemp", "x86_pkg_temp", "cpu_thermal", "cpu_thermal_zone"]);

/** A GPU's temperature from its sensors: the edge (the card's own), else the junction, else the first. */
export function gpuTemp(sensors: readonly Sensor[]): number | null {
	const edge = sensors.find(({ label }) => label.toLowerCase() === "edge");
	const junction = sensors.find(({ label }) => label.toLowerCase() === "junction");
	return (edge ?? junction ?? sensors[0])?.temp ?? null;
}

/** nvidia-smi's line for its one GPU: `name, load %, temp °C, memory used MiB, memory total MiB`. */
export function parseNvidia(line: string): Gpu | null {
	const [name, load, temp, used, total] = line.split(",").map((each) => each.trim());
	if (name === undefined || name === "") return null;
	const loadPct = numberOf(load);
	if (loadPct === null) return null;
	const usedMiB = numberOf(used);
	const totalMiB = numberOf(total);
	return {
		name,
		load: Math.max(0, Math.min(100, loadPct)),
		temp: numberOf(temp),
		memory: usedMiB !== null && totalMiB !== null && totalMiB > 0 ? (100 * usedMiB) / totalMiB : null,
	};
}

/** `/proc/meminfo`: percent of memory in use, from what the kernel says is available; null without that line. */
export function memoryUsed(text: string): number | null {
	const kib = (prefix: string) => {
		const line = text.split("\n").find((each) => each.startsWith(prefix));
		return numberOf(line?.slice(prefix.length).replace(/ kB$/, ""));
	};
	const total = kib("MemTotal:");
	const available = kib("MemAvailable:");
	if (total === null || available === null || total <= 0) return null;
	return Math.max(0, Math.min(100, (100 * (total - available)) / total));
}

/** The GPU the kernel's DRM names: the first card with a `gpu_busy_percent` (AMD's amdgpu). */
async function sysfsGpu(files: Files): Promise<Gpu | null> {
	const cards = (await files.list("/sys/class/drm")).filter((name) => /^card\d+$/.test(name)).toSorted(byNumber);
	for (const card of cards) {
		const device = `/sys/class/drm/${card}/device`;
		const load = numberOf(await files.text(`${device}/gpu_busy_percent`));
		if (load === null) continue;
		const sensors = (await chips(files, `${device}/hwmon`)).flatMap((chip) => chip.sensors);
		// How full its memory is; `mem_busy_percent` is how busy the memory's controller is.
		const used = numberOf(await files.text(`${device}/mem_info_vram_used`));
		const total = numberOf(await files.text(`${device}/mem_info_vram_total`));
		return {
			name: "",
			load: Math.max(0, Math.min(100, load)),
			temp: gpuTemp(sensors),
			memory: used !== null && total !== null && total > 0 ? (100 * used) / total : null,
		};
	}
	return null;
}

/** The GPU: the kernel's, else nvidia-smi's, else none. */
export async function readGpu(files: Files, nvidia: Nvidia): Promise<Gpu | null> {
	const kernel = await sysfsGpu(files);
	if (kernel !== null) return kernel;
	const line = await nvidia();
	return line === null || line === "" ? null : parseNvidia(line.split("\n")[0] ?? "");
}

/** Reads the machine once. `before`: the last reading's `/proc/stat` counts, which load is measured from (null on the
 * first, when the load is the load average instead). Answers the sample and the counts to measure the next one from. */
export async function readHardware(
	files: Files,
	nvidia: Nvidia,
	before: Counts | null,
): Promise<{ readonly sample: Sample; readonly counts: Counts | null }> {
	const stat = parseStat((await files.text("/proc/stat")) ?? "");
	const cpuLoad = stat !== null && before !== null ? busy(before, stat) : loadAverage();
	const chip = cpuChip(await chips(files));
	const gpu = await readGpu(files, nvidia);
	const memory = memoryUsed((await files.text("/proc/meminfo")) ?? "");
	return {
		sample: {
			cpu: { load: cpuLoad, temp: chip?.sensors[0]?.temp ?? null },
			gpu,
			memory,
			readAt: epochNow(),
		},
		counts: stat,
	};
}

/** How long the first reading measures the load over. */
const FIRST_MS = 250;

/** The machine, read again and again: each reading's load is measured from the one before it. */
export class Machine {
	readonly #files: Files;
	readonly #nvidia: Nvidia;
	#before: Counts | null = null;

	constructor(files: Files = diskFiles, nvidia: Nvidia = runNvidia) {
		this.#files = files;
		this.#nvidia = nvidia;
	}

	async read(): Promise<Sample> {
		if (this.#before === null) {
			// The first reading has none before it to measure from: take one now and wait a moment.
			this.#before = parseStat((await this.#files.text("/proc/stat")) ?? "");
			if (this.#before !== null) await setTimeout(FIRST_MS);
		}
		const { sample, counts } = await readHardware(this.#files, this.#nvidia, this.#before);
		this.#before = counts;
		return sample;
	}
}
