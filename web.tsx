// The machine's load on every page, for owners: a CPU figure and a GPU figure in the title bar, and all of them in a
// popover, a sheet on a phone. A page hold, so it is read once for every page and lives as long as the page does.
import { Button, Meter } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type Held,
	Popover,
	pageHold,
	SheetFrame,
	useHeld,
	useMe,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type Gpu, Load, type Reading, type Sample } from "./contract.ts";
import styles from "./hardware.module.css";
import { messages } from "./messages.ts";
import { hardwarePlugin } from "./plugin.ts";
import { type Level, levelOf, round, type T } from "./words.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, LoadHold);
});

const SAMPLE = ["sample"] as const;
type HeldLoad = Held<typeof Load, typeof SAMPLE>;
const SHEET = "hardware";

function LoadHold() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const hold = useHeld(Load, owner ? {} : undefined, SAMPLE);
	if (hold.kind !== "ready") return null;
	return (
		<TitleBarItem id={hardwarePlugin.id("title-bar")}>
			<LoadControl held={hold.held} />
		</TitleBarItem>
	);
}

function LoadControl({ held }: { readonly held: HeldLoad }) {
	const { t, locale } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const { sample } = held.data;
	if (sample === null) return null;
	const open = sheet.isOpen(SHEET);
	const inSheet = narrow || open;
	const figures = [said(t("cpu"), sample.cpu, locale, t)];
	if (sample.gpu !== null) figures.push(said(t("gpu"), sample.gpu, locale, t));
	const trigger = (
		<Button
			aria-label={t("summary", figures.join(", "))}
			className={styles.button}
			data-compact={narrow ? "" : undefined}
			data-hardware=""
			density="compact"
			hierarchy="tertiary"
			onClick={inSheet ? () => sheet.open(SHEET) : undefined}
		>
			<span className={styles.trigger}>
				<Figure label={t("cpu")} reading={sample.cpu} kind="cpu" locale={locale} t={t} />
				{sample.gpu === null ? null : (
					<Figure label={t("gpu")} reading={sample.gpu} kind="gpu" locale={locale} t={t} />
				)}
			</span>
		</Button>
	);
	const panel = <Panel sample={sample} />;
	if (inSheet)
		return (
			<>
				{trigger}
				{open ? (
					<SheetFrame onClose={sheet.close} title={t("title")}>
						{panel}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="end" side="bottom" sideOffset={4}>
					<Popover.Popup aria-label={t("title")} className={styles.popup} data-hardware-popup="">
						{panel}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** A figure in words for someone who can't see it: `CPU 45% at 52°`. */
function said(name: string, { load, temp }: Reading, locale: string | undefined, t: T): string {
	return t("said", name, t("percent", round(load, locale)), temp === null ? null : t("degrees", round(temp, locale)));
}

/** One figure in the bar: its name, then its load and temperature, coloured by how hot it is. */
function Figure({
	label,
	reading,
	kind,
	locale,
	t,
}: {
	readonly label: string;
	readonly reading: Reading;
	readonly kind: "cpu" | "gpu";
	readonly locale: string | undefined;
	readonly t: T;
}) {
	const load = t("percent", round(reading.load, locale));
	const temp = reading.temp === null ? null : t("degrees", round(reading.temp, locale));
	return (
		<span className={styles.figure} data-hardware-figure={kind} data-level={levelOf(reading.temp, kind)}>
			<span className={styles.label}>{label}</span>
			{t("figure", load, temp)}
		</span>
	);
}

function Panel({ sample }: { readonly sample: Sample }) {
	const { t, locale } = useMessages(messages);
	const { cpu, gpu, memory } = sample;
	return (
		<div className={styles.panel}>
			<section className={styles.part} data-hardware-part="cpu">
				<h3 className={styles.name}>{t("cpu")}</h3>
				<MeterRow label={t("load")} value={cpu.load} unit="percent" level="neutral" locale={locale} />
				<MeterRow
					label={t("temperature")}
					value={cpu.temp}
					unit="celsius"
					level={levelOf(cpu.temp, "cpu")}
					locale={locale}
				/>
			</section>
			<section className={styles.part} data-hardware-part="memory">
				<h3 className={styles.name}>{t("memory")}</h3>
				<MeterRow label={t("inUse")} value={memory} unit="percent" level="neutral" locale={locale} />
			</section>
			<section className={styles.part} data-hardware-part="gpu">
				<h3 className={styles.name}>{t("gpu")}</h3>
				{gpu === null ? <p className={styles.note}>{t("noGpu")}</p> : <GpuRows gpu={gpu} locale={locale} />}
			</section>
		</div>
	);
}

function GpuRows({ gpu, locale }: { readonly gpu: Gpu; readonly locale: string | undefined }) {
	const { t } = useMessages(messages);
	return (
		<>
			{gpu.name === "" ? null : <p className={styles.note}>{gpu.name}</p>}
			<MeterRow label={t("load")} value={gpu.load} unit="percent" level="neutral" locale={locale} />
			<MeterRow
				label={t("temperature")}
				value={gpu.temp}
				unit="celsius"
				level={levelOf(gpu.temp, "gpu")}
				locale={locale}
			/>
			<MeterRow label={t("gpuMemory")} value={gpu.memory} unit="percent" level="neutral" locale={locale} />
		</>
	);
}

/** A labelled meter of one figure: a percent, or degrees on a 0–100 °C track; `–` when the machine doesn't say. */
function MeterRow({
	label,
	value,
	unit,
	level,
	locale,
}: {
	readonly label: string;
	readonly value: number | null;
	readonly unit: "percent" | "celsius";
	readonly level: Level;
	readonly locale: string | undefined;
}) {
	const { t } = useMessages(messages);
	const known = value !== null;
	return (
		<Meter.Root className={styles.meter} semantic={level} value={known ? Math.max(0, Math.min(100, value)) : 0}>
			<Meter.Label>{label}</Meter.Label>
			<Meter.Value>
				{() =>
					known
						? unit === "percent"
							? t("percent", round(value, locale))
							: t("degrees", round(value, locale))
						: "–"
				}
			</Meter.Value>
			<Meter.Track className={styles.track}>
				<Meter.Indicator />
			</Meter.Track>
		</Meter.Root>
	);
}
