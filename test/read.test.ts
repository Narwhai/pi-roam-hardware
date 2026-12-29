// The sums over a machine's files: any machine, handed to the reader as text.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	busy,
	celsius,
	chips,
	cpuChip,
	type Files,
	gpuTemp,
	loadAverage,
	memoryUsed,
	parseNvidia,
	parseStat,
	readHardware,
} from "../read.ts";

/** A machine as a folder of files: `null` for a file it doesn't have. */
function machine(files: Record<string, string>): Files {
	return {
		text: async (path) => files[path] ?? null,
		list: async (dir) => {
			const prefix = `${dir}/`;
			return [
				...new Set(
					Object.keys(files)
						.filter((path) => path.startsWith(prefix))
						.map((path) => path.slice(prefix.length).split("/")[0]),
				),
			];
		},
	};
}

const STAT = (
	user: number,
	nice: number,
	system: number,
	idle: number,
	iowait: number,
	irq: number,
	softirq: number,
	steal: number,
) => `cpu  ${user} ${nice} ${system} ${idle} ${iowait} ${irq} ${softirq} ${steal} 0 0\ncpu0 1 0 1 10 0 0 0 0 0 0\n`;

it("reads /proc/stat's counts and the load between two readings", () => {
	const before = parseStat(STAT(100, 0, 100, 800, 0, 0, 0, 0));
	const after = parseStat(STAT(150, 0, 150, 900, 0, 0, 0, 0));
	assert.deepEqual(before, [100, 0, 100, 800, 0, 0, 0, 0, 0, 0]);
	// 200 busy of 1000 before, 300 of 1200 after: 100 more busy of 200 more in all.
	assert.equal(busy(before ?? [], after ?? []), 50);
	assert.equal(busy(after ?? [], after ?? []), 0, "no time between readings");
	assert.equal(parseStat("intr 1\ncpu0 1 2 3 4\n"), null, "no added-up line");
	assert.equal(parseStat("cpu  1 2\n"), null, "too short");
});

it("falls back to the load average per core without /proc/stat", () => {
	assert.equal(loadAverage([3, 1, 0.5], 12), 25);
	assert.equal(loadAverage([30, 1, 0.5], 12), 100, "capped");
	assert.equal(loadAverage([], 12), 0);
	assert.equal(loadAverage([1], 0), 0);
});

it("finds the CPU's chip by its driver, by a sensor's name, or not at all", () => {
	const k10 = {
		name: "k10temp",
		sensors: [
			{ label: "Tctl", temp: 53.5 },
			{ label: "Tccd1", temp: 46 },
		],
	};
	const nvme = { name: "nvme", sensors: [{ label: "Composite", temp: 40 }] };
	const nct = { name: "nct6798", sensors: [{ label: "SYSTIN", temp: 35 }] };
	assert.equal(cpuChip([nvme, nct, k10])?.sensors[0]?.temp, 53.5, "the driver's chip, wherever it is");
	const pkg = { name: "acpitz", sensors: [{ label: "x", temp: 20 }] };
	const core = { name: "coretemp", sensors: [{ label: "Package id 1", temp: 61 }] };
	assert.equal(cpuChip([pkg, core])?.sensors[0]?.temp, 61);
	const unnamed = { name: "random", sensors: [{ label: "CPU", temp: 70 }] };
	assert.equal(cpuChip([nvme, unnamed])?.sensors[0]?.temp, 70, "a sensor named like a CPU's");
	assert.equal(cpuChip([nvme, nct]), undefined, "nothing that looks like a CPU");
	assert.equal(cpuChip([{ name: "k10temp", sensors: [] }]), undefined, "the driver's chip with nothing readable");
});

it("reads the chips of /sys/class/hwmon: names, sensors and their labels, skipping what isn't a number", async () => {
	const found = await chips(
		machine({
			"/sys/class/hwmon/hwmon2/name": "k10temp\n",
			"/sys/class/hwmon/hwmon2/temp1_input": "53500\n",
			"/sys/class/hwmon/hwmon2/temp1_label": "Tctl\n",
			"/sys/class/hwmon/hwmon2/temp3_input": "46000\n",
			"/sys/class/hwmon/hwmon2/temp3_label": "Tccd1\n",
			"/sys/class/hwmon/hwmon6/name": "amdgpu\n",
			"/sys/class/hwmon/hwmon6/temp1_input": "41000\n",
			"/sys/class/hwmon/hwmon6/temp1_label": "edge\n",
			"/sys/class/hwmon/hwmon6/temp2_input": "51000\n",
			"/sys/class/hwmon/hwmon6/temp2_label": "junction\n",
			"/sys/class/hwmon/hwmon6/fan1_input": "1333\n",
			"/sys/class/hwmon/hwmon3/name": "asusec\n",
			"/sys/class/hwmon/hwmon3/temp2_input": "0\n",
		}),
	);
	// In the order of their folders, whatever order they were listed in.
	assert.deepEqual(found, [
		{
			name: "k10temp",
			sensors: [
				{ label: "Tctl", temp: 53.5 },
				{ label: "Tccd1", temp: 46 },
			],
		},
		{ name: "asusec", sensors: [{ label: "", temp: 0 }] },
		{
			name: "amdgpu",
			sensors: [
				{ label: "edge", temp: 41 },
				{ label: "junction", temp: 51 },
			],
		},
	]);
	assert.equal(celsius("nan"), null);
	assert.equal(celsius(""), null, "a sensor that can't be read is not 0°");
	assert.equal(celsius("-273150"), null, "a sensor that reads nothing");
});

it("takes a GPU's edge temperature, else its junction, else its first", () => {
	const edge = { label: "edge", temp: 41 };
	const junction = { label: "junction", temp: 51 };
	assert.equal(gpuTemp([{ label: "mem", temp: 42 }, junction, edge]), 41);
	assert.equal(gpuTemp([{ label: "mem", temp: 42 }, junction]), 51);
	assert.equal(gpuTemp([{ label: "mem", temp: 42 }]), 42);
	assert.equal(gpuTemp([]), null);
});

it("reads nvidia-smi's line, and what it leaves out", () => {
	assert.deepEqual(parseNvidia("NVIDIA GeForce RTX 4090, 12, 45, 2048, 24564"), {
		name: "NVIDIA GeForce RTX 4090",
		load: 12,
		temp: 45,
		memory: (100 * 2048) / 24564,
	});
	assert.deepEqual(parseNvidia("NVIDIA RTX 6000, 0, [N/A], 1024, 49140"), {
		name: "NVIDIA RTX 6000",
		load: 0,
		temp: null,
		memory: (100 * 1024) / 49140,
	});
	assert.equal(parseNvidia(""), null);
	assert.equal(parseNvidia("NVIDIA, x, 45, 1, 2"), null, "no load to read");
});

it("reads the memory in use from /proc/meminfo, by what the kernel says is available", () => {
	const meminfo =
		"MemTotal:       65773176 kB\nMemFree:        10240000 kB\nMemAvailable:   51653000 kB\nBuffers:         1000 kB\n";
	assert.equal(Math.round(memoryUsed(meminfo) ?? 0), 21);
	assert.equal(memoryUsed("MemTotal: 1 kB\n"), null);
	assert.equal(memoryUsed(""), null);
});

it("reads a machine: the kernel's GPU, the CPU's chip, and the load from the reading before", async () => {
	const files = machine({
		"/proc/stat": STAT(150, 0, 150, 900, 0, 0, 0, 0),
		"/proc/meminfo": "MemTotal: 100 kB\nMemAvailable: 75 kB\n",
		"/sys/class/hwmon/hwmon2/name": "k10temp",
		"/sys/class/hwmon/hwmon2/temp1_input": "53500",
		"/sys/class/hwmon/hwmon2/temp1_label": "Tctl",
		"/sys/class/drm/card1/device/gpu_busy_percent": "7",
		"/sys/class/drm/card1/device/mem_busy_percent": "3",
		"/sys/class/drm/card1/device/mem_info_vram_used": "300",
		"/sys/class/drm/card1/device/mem_info_vram_total": "1000",
		"/sys/class/drm/card1/device/uevent": "DRIVER=amdgpu\nPCI_ID=1002:73DF\n",
		"/sys/class/drm/card1/device/hwmon/hwmon6/name": "amdgpu",
		"/sys/class/drm/card1/device/hwmon/hwmon6/temp1_input": "41000",
		"/sys/class/drm/card1/device/hwmon/hwmon6/temp1_label": "edge",
		"/sys/class/drm/card1/device/hwmon/hwmon6/temp2_input": "51000",
		"/sys/class/drm/card1/device/hwmon/hwmon6/temp2_label": "junction",
	});
	let nvidia = 0;
	const { sample, counts } = await readHardware(
		files,
		async () => {
			nvidia++;
			return "NVIDIA, 1, 2, 3, 4";
		},
		parseStat(STAT(100, 0, 100, 800, 0, 0, 0, 0)),
	);
	assert.deepEqual(sample, {
		cpu: { load: 50, temp: 53.5 },
		gpu: { name: "", load: 7, temp: 41, memory: 30 },
		memory: 25,
		readAt: sample.readAt,
	});
	assert.deepEqual(counts, [150, 0, 150, 900, 0, 0, 0, 0, 0, 0]);
	assert.equal(nvidia, 0, "nvidia-smi isn't asked when the kernel says the GPU");
});

it("reads a machine with NVIDIA's GPU, or none, and a Mac's load average", async () => {
	const bare = machine({ "/proc/meminfo": "MemTotal: 10 kB\nMemAvailable: 5 kB\n" });
	const nvidia = await readHardware(bare, async () => "NVIDIA RTX 6000, 10, [N/A], 1024, 2048", null);
	assert.deepEqual(nvidia.sample.gpu, { name: "NVIDIA RTX 6000", load: 10, temp: null, memory: 50 });
	const none = await readHardware(bare, async () => null, null);
	assert.equal(none.sample.gpu, null);
	assert.equal(none.sample.cpu.temp, null);
	assert.equal(none.sample.memory, 50);
	assert.ok(none.sample.cpu.load >= 0 && none.sample.cpu.load <= 100, "the load average, with no /proc/stat");
});

it("takes temp1 before temp10: a many-core Intel's package, not one of its cores", async () => {
	const at = "/sys/class/hwmon/hwmon0";
	const [chip] = await chips(
		machine({ [`${at}/name`]: "coretemp", [`${at}/temp10_input`]: "50000", [`${at}/temp1_input`]: "61000" }),
	);
	assert.equal(chip?.sensors[0]?.temp, 61);
});

it("says nothing of memory it can't read", async () => {
	const { sample } = await readHardware(machine({}), async () => null, null);
	assert.equal(sample.memory, null);
});
