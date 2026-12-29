// The machine's load on the server: one reading a second while any page holds it, shared by every owner's page. The
// reading is the server's own: the machine the Pi runs on, read from its /proc and /sys, never the browser's.
import { setTimeout } from "node:timers/promises";
import { defineFacet, type FacetHost, nullable, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Load, Sample } from "./contract.ts";
import { hardwarePlugin } from "./plugin.ts";
import { Machine } from "./read.ts";

const EVERY_MS = 1_000;
/** Pages come and go as they reload; a reading this fresh serves the next one. */
const LINGER_MS = 2_000;

/** The server's one reading (`roman.hardware.now`), followed by every owner's page. */
export const LoadNow = hardwarePlugin.local("now", {
	version: 1,
	params: {},
	members: { sample: nullable(Sample) },
});

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	host.serve(
		LoadNow,
		(_params, self) => {
			const sample = self.writable<Sample | null>(null);
			const machine = new Machine();
			// While any page holds it: one reading, a second's rest, the next, so a slow one never overlaps another. Its
			// context ends once the last page let go, and the readings with it.
			self.onLive(async (ctx) => {
				while (!ctx.abortSignal?.aborted) {
					sample.set(await machine.read());
					await setTimeout(EVERY_MS, undefined, { signal: ctx.abortSignal }).catch(() => {});
				}
			});
			return { sample: self.derive([sample], ([now]) => now) };
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		Load,
		(_params, _principal, _admitted, self) => {
			const now = self.get(LoadNow, {});
			return { sample: now.sample };
		},
		{ admit: admitOwner },
	);
});
