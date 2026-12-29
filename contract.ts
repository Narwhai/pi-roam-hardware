// What the page and the server share: one reading of the machine the Pi runs on, and the owners' object that shows it.
// Numbers only; nothing here tells anyone more than the machine's load and temperature.
import { EpochMs, nullable, num, obj, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { hardwarePlugin } from "./plugin.ts";

/** A load and a temperature. */
export const Reading = obj({
	/** Percent busy, 0 to 100. */
	load: num(),
	/** Degrees Celsius; null when the machine doesn't say. */
	temp: nullable(num()),
});
export type Reading = Static<typeof Reading>;

/** A GPU: its name, how busy and hot it is, and how full its memory is. */
export const Gpu = obj({
	/** Its name as nvidia-smi says it; "" for a card read from the kernel, which has none. */
	name: str(),
	load: num(),
	/** Degrees Celsius; null when the card doesn't say. */
	temp: nullable(num()),
	/** Percent of its memory in use; null when the card doesn't say. */
	memory: nullable(num()),
});
export type Gpu = Static<typeof Gpu>;

export const Sample = obj({
	cpu: Reading,
	/** The GPU, null when none was found. */
	gpu: nullable(Gpu),
	/** Percent of the machine's memory in use; null when the machine doesn't say. */
	memory: nullable(num()),
	readAt: EpochMs,
});
export type Sample = Static<typeof Sample>;

/** The machine's load, for owners. `null` until the first reading (a moment after the server starts). */
export const Load = hardwarePlugin.remote("load", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { sample: nullable(Sample) },
});
