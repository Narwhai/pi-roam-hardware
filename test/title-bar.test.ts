// The title bar in a browser (PI_ROAM_BROWSER_TESTS=1, CHROMIUM_BIN; screenshots in PI_ROAM_SHOTS): the figures, their
// panel, and their place left of the usage limits' when that plugin's folder is beside this one.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LIMITS = fileURLToPath(new URL("../../pi-roam-limits/", import.meta.url));

// The limits read logins under the home folder: none of the person running the tests.
const real = { home: process.env.HOME, codex: process.env.CODEX_HOME };
let home: string;
before(() => {
	home = mkdtempSync(join(tmpdir(), "hardware-home-"));
	process.env.HOME = home;
	delete process.env.CODEX_HOME;
});
after(() => {
	process.env.HOME = real.home;
	if (real.codex !== undefined) process.env.CODEX_HOME = real.codex;
	rmSync(home, { recursive: true, force: true });
});

it("shows the figures left of the usage limits, and all of them in a panel", { skip: BROWSER_SKIP }, async () => {
	const beside = existsSync(LIMITS);
	const page = await openPage(
		{ plugins: beside ? [LIMITS, ROOT] : [ROOT], as: owner, viewport: DESKTOP, colorScheme: "light" },
		context,
	);
	const { browser } = page;
	const shot = (name: string) => browser.screenshot(join(SHOTS, `hardware-${name}.png`));
	const has = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
	const edge = (selector: string, side: "left" | "right") =>
		browser.evaluate<number>(`document.querySelector('${selector}').getBoundingClientRect().${side}`);
	try {
		await page.open("/?app=pi.coding.app");
		await browser.wait(has("[data-hardware] [data-hardware-figure=cpu]"));
		if (beside) {
			await browser.wait(has("[data-limits]"));
			const right = await edge("[data-hardware]", "right");
			const left = await edge("[data-limits]", "left");
			assert.ok(right > 0 && right <= left, `ends at ${right}, the limits start at ${left}`);
		}
		assert.match(
			await browser.evaluate<string>("document.querySelector('[data-hardware-figure=cpu]').innerText"),
			/CPU\s*\d+%/,
		);
		await shot("bar");
		await browser.click("[data-hardware]");
		await browser.wait(has("[data-hardware-popup] [data-hardware-part=gpu]"));
		await shot("panel-light");
		await browser.colorScheme("dark");
		await shot("panel-dark");
		await browser.size(PHONE);
		await page.open("/");
		await shot("phone");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
