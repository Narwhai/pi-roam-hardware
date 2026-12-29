// The reading on a real server: the owner's page gets the machine's load within a couple of seconds, and it moves;
// anyone else is refused.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Load } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("reads the machine for its owner, once a second", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const me = await owner(server, context);
		const client = await server.client(me, context);
		await client.root(async (ctx) => {
			const ref = await ctx.get(Load, {});
			await until(ref.sample, (sample) => sample !== null, within("the first reading", ctx));
			const first = ref.sample.value;
			assert.ok(first !== null);
			assert.ok(first.cpu.load >= 0 && first.cpu.load <= 100, `the CPU's load, ${first.cpu.load}`);
			assert.ok(
				first.memory !== null && first.memory >= 0 && first.memory <= 100,
				`the memory in use, ${first.memory}`,
			);
			assert.ok(first.readAt > Date.now() - 10_000, "read now");
			// A second reading follows: the time moves on.
			await until(
				ref.sample,
				(sample) => sample !== null && sample.readAt > first.readAt,
				within("the next reading", ctx),
			);
		}, context);
	} finally {
		await server.close(context);
	}
});

it("refuses the reading to anyone who isn't the owner", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const guest = await person(server, { name: "Guest" }, context);
		const client = await server.client(guest, context);
		await client.root(async (ctx) => {
			await assert.rejects(ctx.get(Load, {}));
		}, context);
	} finally {
		await server.close(context);
	}
});
