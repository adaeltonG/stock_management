// Builds ../Stock-Manager-pitch.pptx, the Stock Manager pitch deck for JLL management.
//
//   npm install
//   node build-deck.js
//
// The app screens in assets/screens come from a local demo database (demonstration data),
// and the invoice photo in them has the customer's details blurred. The figures on the
// "Already live" slide are the real ones from the live system on 23 December 2026.
"use strict";
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");
const JSZip = require(require.resolve("jszip", { paths: [require.resolve("pptxgenjs")] }));

const HERE = __dirname;
const SCREENS = path.join(HERE, "assets", "screens");
const CACHE = path.join(HERE, ".cache");
const ICONS = path.join(HERE, "node_modules", "lucide-static", "icons");
const OUT = process.env.DECK_OUT || path.resolve(HERE, "..", "Stock-Manager-pitch.pptx");
fs.mkdirSync(CACHE, { recursive: true });

// ---------------------------------------------------------------- theme
const THEME = {
	name: "Stock Manager",
	headFontFace: "Segoe UI Semibold",
	bodyFontFace: "Segoe UI",
	colors: {
		dk1: "0F1F15", // text
		lt1: "FFFFFF",
		dk2: "163C23", // deep forest, dark slides and hero cards
		lt2: "EEF5EF", // soft green tint
		accent1: "2F7A45", // brand green
		accent2: "E9A23B", // honey: "coming next" and numbers on dark slides
		accent3: "256238", // icon green
		accent4: "8BBF98", // muted green on dark
		accent5: "5B6B60", // muted text on light
		accent6: "D9EADC", // hairlines, light text on dark
		hlink: "2F7A45",
		folHlink: "256238",
	},
};
const HEX = THEME.colors;
const LIGHT_FACE = "Segoe UI Light"; // big numerals and the monogram only

// ---------------------------------------------------------------- image helpers
const svg = (s) => Buffer.from(s);
const dataUri = (buf, type = "png") => `image/${type};base64,${buf.toString("base64")}`;

async function roundCorners(buf, w, h, r) {
	const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`;
	return sharp(buf).composite([{ input: svg(mask), blend: "dest-in" }]).png().toBuffer();
}

async function blurredShape(cw, ch, x, y, w, h, r, opacity, sigma) {
	const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#04120a" fill-opacity="${opacity}"/></svg>`;
	return sharp(svg(s)).blur(sigma).png().toBuffer();
}

// Puts a soft two-layer shadow under a framed screen. Returns the picture and where the
// frame sits inside it, so a slide can place the frame itself at exact coordinates.
async function withShadow(buf, w, h, r, dark = false) {
	const sigma = Math.max(8, Math.round(w * 0.02));
	const dy = Math.round(w * 0.016);
	const pad = Math.ceil(sigma * 3 + dy);
	const cw = w + pad * 2, ch = h + pad * 2;
	const far = await blurredShape(cw, ch, pad, pad + dy, w, h, r, dark ? 0.6 : 0.2, sigma);
	const near = await blurredShape(cw, ch, pad, pad + Math.round(dy / 4), w, h, r, dark ? 0.4 : 0.12, Math.max(2, Math.round(sigma / 6)));
	const out = await sharp({ create: { width: cw, height: ch, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
		.composite([{ input: far }, { input: near }, { input: buf, left: pad, top: pad }])
		.png({ compressionLevel: 9 })
		.toBuffer();
	return { buf: out, W: cw, H: ch, pad, cw: w, ch: h };
}

async function cached(name, make) {
	const file = path.join(CACHE, name + ".png");
	const meta = file + ".json";
	if (fs.existsSync(file) && fs.existsSync(meta)) return { ...JSON.parse(fs.readFileSync(meta, "utf8")), buf: fs.readFileSync(file) };
	const out = await make();
	fs.writeFileSync(file, out.buf);
	const { buf, ...rest } = out;
	fs.writeFileSync(meta, JSON.stringify(rest));
	return out;
}

// A browser window around a desktop screen.
function browser(file, { width = 2200, crop, dark = false } = {}) {
	return cached(`browser-${path.parse(file).name}-${width}${crop ? "-crop" : ""}${dark ? "-dark" : ""}`, async () => {
		const src = path.join(SCREENS, file);
		const meta = await sharp(src).metadata();
		const box = crop || { left: 0, top: 0, width: meta.width, height: meta.height };
		const tw = width, th = Math.round((box.height * width) / box.width);
		const shot = await sharp(src).extract(box).resize(tw, th, { kernel: "lanczos3" }).png().toBuffer();
		const bar = Math.round(tw * 0.032), r = Math.round(tw * 0.014);
		const w = tw, h = th + bar;
		const dot = (i) => `<circle cx="${Math.round(bar * 0.72 + i * bar * 0.5)}" cy="${bar / 2}" r="${(bar * 0.13).toFixed(1)}" fill="#cbd3cd"/>`;
		const pw = Math.round(tw * 0.3), ph = Math.round(bar * 0.56);
		const chrome = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#ffffff"/><rect width="${w}" height="${bar}" fill="#edf1ee"/>${dot(0)}${dot(1)}${dot(2)}<rect x="${(w - pw) / 2}" y="${(bar - ph) / 2}" width="${pw}" height="${ph}" rx="${ph / 2}" fill="#ffffff"/></svg>`;
		let win = await sharp(svg(chrome)).composite([{ input: shot, left: 0, top: bar }]).png().toBuffer();
		win = await roundCorners(win, w, h, r);
		const edge = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${r}" fill="none" stroke="#0f1f15" stroke-opacity="0.12" stroke-width="2"/></svg>`;
		win = await sharp(win).composite([{ input: svg(edge) }]).png().toBuffer();
		return withShadow(win, w, h, r, dark);
	});
}

// A phone around a 390 x 844 screen, with a status strip in the screen's own top colour.
function phone(file, { width = 780, dark = false } = {}) {
	return cached(`phone-${path.parse(file).name}-${width}${dark ? "-dark" : ""}`, async () => {
		const src = path.join(SCREENS, file);
		const meta = await sharp(src).metadata();
		const sw = width, sh = Math.round((meta.height * width) / meta.width);
		const shot = await sharp(src).resize(sw, sh, { kernel: "lanczos3" }).png().toBuffer();
		const px = await sharp(src).extract({ left: 4, top: 4, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
		const bez = Math.round(sw * 0.042), status = Math.round(sw * 0.12);
		const scw = sw, sch = sh + status, ri = Math.round(sw * 0.13), ro = ri + bez;
		const w = scw + bez * 2, h = sch + bez * 2;
		const iw = Math.round(sw * 0.3), ih = Math.round(status * 0.42);
		const island = `<svg xmlns="http://www.w3.org/2000/svg" width="${scw}" height="${sch}"><rect x="${(scw - iw) / 2}" y="${Math.round(status * 0.28)}" width="${iw}" height="${ih}" rx="${ih / 2}" fill="#050906"/></svg>`;
		let screen = await sharp({ create: { width: scw, height: sch, channels: 4, background: { r: px[0], g: px[1], b: px[2], alpha: 1 } } })
			.composite([{ input: shot, left: 0, top: status }, { input: svg(island) }])
			.png()
			.toBuffer();
		screen = await roundCorners(screen, scw, sch, ri);
		const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${ro}" fill="#0c1811"/><rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${ro - 2}" fill="none" stroke="#405447" stroke-width="3"/></svg>`;
		const dev = await sharp(svg(body)).composite([{ input: screen, left: bez, top: bez }]).png().toBuffer();
		return withShadow(dev, w, h, ro, dark);
	});
}

// An iPad in landscape.
function tablet(file, { width = 2100, dark = false } = {}) {
	return cached(`tablet-${path.parse(file).name}-${width}${dark ? "-dark" : ""}`, async () => {
		const src = path.join(SCREENS, file);
		const meta = await sharp(src).metadata();
		const sw = width, sh = Math.round((meta.height * width) / meta.width);
		const shot = await sharp(src).resize(sw, sh, { kernel: "lanczos3" }).png().toBuffer();
		const bez = Math.round(sw * 0.026), ri = Math.round(sw * 0.016), ro = ri + bez;
		const w = sw + bez * 2, h = sh + bez * 2;
		const screen = await roundCorners(shot, sw, sh, ri);
		const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${ro}" fill="#0c1811"/><rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${ro - 2}" fill="none" stroke="#405447" stroke-width="3"/><circle cx="${w / 2}" cy="${bez / 2}" r="${(bez * 0.14).toFixed(1)}" fill="#24342a"/></svg>`;
		const dev = await sharp(svg(body)).composite([{ input: screen, left: bez, top: bez }]).png().toBuffer();
		return withShadow(dev, w, h, ro, dark);
	});
}

// A floating card cut from a screen.
function card(file, box, { width = 1500, radius = 16 } = {}) {
	return cached(`card-${path.parse(file).name}-${width}`, async () => {
		const src = path.join(SCREENS, file);
		const th = Math.round((box.height * width) / box.width);
		const r = Math.round((radius * width) / box.width);
		let c = await sharp(src).extract(box).resize(width, th, { kernel: "lanczos3" }).png().toBuffer();
		c = await roundCorners(c, width, th, r);
		return withShadow(c, width, th, r);
	});
}

const iconCache = new Map();
async function icon(name, hex, stroke = 1.75) {
	const key = `${name}-${hex}-${stroke}`;
	if (!iconCache.has(key)) {
		let s = fs.readFileSync(path.join(ICONS, `${name}.svg`), "utf8");
		s = s
			.replace(/<!--[\s\S]*?-->/, "")
			.replace('stroke="currentColor"', `stroke="#${hex}"`)
			.replace('stroke-width="2"', `stroke-width="${stroke}"`)
			.replace('width="24"', 'width="256"')
			.replace('height="24"', 'height="256"');
		iconCache.set(key, dataUri(await sharp(svg(s)).png().toBuffer()));
	}
	return iconCache.get(key);
}

function logo(squareHex) {
	const s = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#${squareHex}"/><rect x="6" y="7" width="20" height="4" rx="1" fill="#fff"/><rect x="6" y="14" width="13" height="4" rx="1" fill="#fff" fill-opacity="0.85"/><rect x="6" y="21" width="16" height="4" rx="1" fill="#fff" fill-opacity="0.7"/></svg>`;
	return sharp(svg(s)).png().toBuffer().then((b) => dataUri(b));
}

async function backgrounds() {
	const dark = path.join(CACHE, "bg-dark.jpg");
	if (!fs.existsSync(dark)) {
		const s = `<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="2160">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a2114"/><stop offset="1" stop-color="#0d2b1a"/></linearGradient>
<radialGradient id="a" cx="0.73" cy="0.5" r="0.62"><stop offset="0" stop-color="#2f7a45" stop-opacity="0.58"/><stop offset="0.5" stop-color="#2f7a45" stop-opacity="0.16"/><stop offset="1" stop-color="#2f7a45" stop-opacity="0"/></radialGradient>
<radialGradient id="b" cx="0" cy="1" r="0.75"><stop offset="0" stop-color="#1d4e2d" stop-opacity="0.6"/><stop offset="1" stop-color="#1d4e2d" stop-opacity="0"/></radialGradient>
</defs>
<rect width="3840" height="2160" fill="url(#g)"/><rect width="3840" height="2160" fill="url(#b)"/><rect width="3840" height="2160" fill="url(#a)"/>
</svg>`;
		await sharp(svg(s)).jpeg({ quality: 93, chromaSubsampling: "4:4:4" }).toFile(dark);
	}
	const panel = path.join(CACHE, "bg-panel.jpg");
	if (!fs.existsSync(panel)) {
		const s = `<svg xmlns="http://www.w3.org/2000/svg" width="1868" height="2160">
<defs>
<linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f7f2"/><stop offset="1" stop-color="#e0ede3"/></linearGradient>
<radialGradient id="h" cx="0.5" cy="0.45" r="0.62"><stop offset="0" stop-color="#ffffff" stop-opacity="0.8"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1868" height="2160" fill="url(#p)"/><rect width="1868" height="2160" fill="url(#h)"/>
</svg>`;
		await sharp(svg(s)).jpeg({ quality: 93, chromaSubsampling: "4:4:4" }).toFile(panel);
	}
	return { dark, panel };
}

// ---------------------------------------------------------------- theme writer
// pptxgenjs writes Office's own colours into the theme; put ours in, and mend the two
// pptxgenjs faults PowerPoint would otherwise offer to repair.
async function applyTheme(file, theme) {
	const zip = await JSZip.loadAsync(fs.readFileSync(file));
	const slots = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
	const scheme = `<a:clrScheme name="${theme.name}">` + slots.map((k) => `<a:${k}><a:srgbClr val="${theme.colors[k]}"/></a:${k}>`).join("") + "</a:clrScheme>";
	const part = "ppt/theme/theme1.xml";
	const xml = await zip.file(part).async("string");
	zip.file(part, xml.replace(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/, () => scheme).replace(/(<a:(?:theme|fontScheme)\b[^>]*?\bname=")[^"]*"/g, (_, head) => `${head}${theme.name}"`));
	for (const name of Object.keys(zip.files)) {
		if (zip.files[name].dir) {
			delete zip.files[name];
			continue;
		}
		if (!name.endsWith(".xml")) continue;
		const x = await zip.file(name).async("string");
		const bad = x.match(/<a:srgbClr val="((?![0-9A-Fa-f]{6}")[^"]*)"/);
		if (bad) throw new Error(`${name}: colour "${bad[1]}" is not hex; a scheme colour went to a hex-only option`);
		if (x.includes('<c:crossesAt val="autoZero"/>')) zip.file(name, x.replaceAll('<c:crossesAt val="autoZero"/>', '<c:crosses val="autoZero"/>'));
	}
	fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

// ---------------------------------------------------------------- deck
async function main() {
	const bg = await backgrounds();
	const LOGO = await logo("256238");
	const LOGO_ON_DARK = await logo("2F7A45");

	const pres = new pptxgen();
	pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
	pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
	pres.author = "Adaelton Goulart";
	pres.company = "Stock Manager";
	pres.title = "Stock Manager";
	pres.subject = "Stock Manager: professional stock management for our pantries";
	const C = pres.SchemeColor;
	const SH = pres.shapes;

	const M = 0.6, R = 13.333 - 0.6; // left and right content edges
	const HEAD = "+mj-lt"; // theme heading font (Segoe UI Semibold)

	// ----- layouts
	const footerObjects = [
		{ image: { x: M, y: 6.95, w: 0.22, h: 0.22, data: LOGO } },
		{ text: { text: "Stock Manager", options: { x: 0.92, y: 6.92, w: 3, h: 0.28, fontSize: 10, color: C.accent5, valign: "middle", margin: 0 } } },
	];
	const slideNumber = { x: R - 0.6, y: 6.92, w: 0.6, h: 0.28, fontSize: 10, color: C.accent5, align: "right", valign: "middle", margin: 0 };

	pres.defineSlideMaster({
		title: "Title",
		background: { path: bg.dark },
		objects: [
			{ placeholder: { options: { name: "title", type: "title", x: M, y: 2.0, w: 5.75, h: 2.45, align: "left", fontSize: 44, color: C.background1, valign: "top", margin: 0, lineSpacingMultiple: 0.95 }, text: "" } },
			{ placeholder: { options: { name: "body", type: "body", align: "left", x: M, y: 4.65, w: 5.1, h: 1.0, fontSize: 16, color: C.accent6, valign: "top", margin: 0 }, text: "" } },
		],
	});
	pres.defineSlideMaster({
		title: "Content",
		background: { color: C.background1 },
		objects: [
			...footerObjects,
			{ placeholder: { options: { name: "title", type: "title", x: M, y: 0.5, w: R - M, h: 0.75, align: "left", fontSize: 36, color: C.text1, valign: "top", margin: 0 }, text: "" } },
			{ placeholder: { options: { name: "body", type: "body", align: "left", x: M, y: 1.24, w: 11.6, h: 0.45, fontSize: 16, color: C.accent5, valign: "top", margin: 0 }, text: "" } },
		],
		slideNumber,
	});
	const PANEL_X = 6.85, PANEL_W = 13.333 - 6.85;
	pres.defineSlideMaster({
		title: "Feature",
		background: { color: C.background1 },
		objects: [
			{ image: { x: PANEL_X, y: 0, w: PANEL_W, h: 7.5, path: bg.panel } },
			...footerObjects,
			{ placeholder: { options: { name: "title", type: "title", x: M, y: 0.5, w: 5.75, h: 1.35, align: "left", fontSize: 36, color: C.text1, valign: "top", margin: 0 }, text: "" } },
		],
		slideNumber,
	});
	pres.defineSlideMaster({
		title: "Closing",
		background: { path: bg.dark },
		objects: [
			{ placeholder: { options: { name: "title", type: "title", x: M, y: 0.75, w: R - M, h: 0.8, align: "left", fontSize: 40, color: C.background1, valign: "top", margin: 0 }, text: "" } },
			{ placeholder: { options: { name: "body", type: "body", align: "left", x: M, y: 1.55, w: 11.6, h: 0.75, fontSize: 16, color: C.accent6, valign: "top", margin: 0 }, text: "" } },
		],
	});

	// ----- slide-building helpers
	const text = (slide, value, opts) => slide.addText(value, { margin: 0, valign: "top", isTextBox: true, ...opts });

	function place(slide, dev, { x, y, w, alt, name }) {
		const s = w / dev.cw;
		slide.addImage({ data: dataUri(dev.buf), x: x - dev.pad * s, y: y - dev.pad * s, w: dev.W * s, h: dev.H * s, altText: alt, objectName: name });
		return dev.ch * s;
	}
	const heightAt = (dev, w) => (dev.ch * w) / dev.cw;

	async function iconTile(slide, { x, y, size = 0.56, name, fill = C.background2, iconHex = HEX.accent3, label }) {
		slide.addShape(SH.ROUNDED_RECTANGLE, { x, y, w: size, h: size, rectRadius: size * 0.24, fill: { color: fill }, line: { type: "none" }, objectName: `${label} icon tile` });
		const g = size * 0.54;
		slide.addImage({ data: await icon(name, iconHex), x: x + (size - g) / 2, y: y + (size - g) / 2, w: g, h: g, altText: "", objectName: `${label} icon` });
	}

	// Icon tile, then a heading and one line below it.
	async function featureRow(slide, { x, y, w, name, title, body, size = 0.56, titleSize = 17, bodySize = 14, dark = false }) {
		await iconTile(slide, { x, y, size, name, label: title, fill: dark ? C.background1 : C.background2 });
		const tx = x + size + 0.24;
		text(slide, [
			{ text: title, options: { fontFace: HEAD, fontSize: titleSize, color: dark ? C.background1 : C.text1, breakLine: true } },
			{ text: body, options: { fontSize: bodySize, color: dark ? C.accent6 : C.accent5 } },
		], { x: tx, y: y - 0.04, w: w - (tx - x), h: 0.95, paraSpaceAfter: 3, objectName: title });
	}

	// On the footer line: bottom left of the screen panel, or right-aligned beside the slide number.
	function demoCaption(slide, { x = PANEL_X + 0.35, y = 6.92, w = 5.2, extra = "", dark = false, align = "left" } = {}) {
		text(slide, `Screens show demonstration data.${extra ? " " + extra : ""}`, { x, y, w, h: 0.28, fontSize: 10, color: dark ? C.accent4 : C.accent5, align, valign: "middle", objectName: "Demonstration data note" });
	}
	const demoCaptionRight = (slide) => demoCaption(slide, { x: R - 0.75 - 4.5, w: 4.5, align: "right" });

	// Screens
	const devOverview = await browser("overview.png", { width: 2400, dark: true });
	const devStaffOnDark = await phone("staff-phone.png", { dark: true });
	const devDelivery = await browser("delivery-review-photo.png", { width: 2200, crop: { left: 480, top: 0, width: 2720, height: 2000 } });
	const devInvoiceLine = await card("delivery-review-photo.png", { left: 540, top: 722, width: 1722, height: 243 }, { width: 1722, radius: 10 });
	const devStaff = await phone("staff-phone.png");
	const devTake = await phone("staff-phone-take.png");
	const devIpad = await tablet("stocktake-ipad.png");
	const devItems = await browser("items.png", { width: 2200 });
	const devImport = await card("import.png", { left: 544, top: 298, width: 2272, height: 796 });
	const devReports = await browser("reports.png", { width: 2400 });
	const devAudit = await browser("audit.png", { width: 2200, crop: { left: 480, top: 0, width: 2400, height: 1800 } });

	// =========================================================== 1. Title
	pres.addSection({ title: "Introduction" });
	let s = pres.addSlide({ masterName: "Title", sectionTitle: "Introduction" });
	s.addImage({ data: LOGO_ON_DARK, x: M, y: 0.6, w: 0.44, h: 0.44, altText: "Stock Manager logo", objectName: "Logo" });
	text(s, "Stock Manager", { x: 1.17, y: 0.6, w: 4, h: 0.44, fontFace: HEAD, fontSize: 18, color: C.background1, valign: "middle", objectName: "Product name" });
	s.addText("Every Item.\nEvery Delivery.\nEvery Pound.", { placeholder: "title" });
	s.addText("The professional stock system for our pantries. Live at The Tower, and built to roll out across JLL contracts.", { placeholder: "body" });
	text(s, [
		{ text: "Adaelton Goulart (TOM)", options: { fontFace: HEAD, fontSize: 15, color: C.background1 } },
	], { x: M, y: 6.12, w: 4.5, h: 0.7, paraSpaceAfter: 2, objectName: "Presenter" });
	place(s, devOverview, { x: 6.55, y: 1.3, w: 5.95, alt: "Stock Manager overview dashboard in a browser", name: "Overview screen" });
	place(s, devStaffOnDark, { x: 11.05, y: 2.95, w: 1.68, alt: "Stock Manager employee app on a phone", name: "Employee app screen" });
	s.addNotes(
		"Thank you for the time today. I'm Adaelton Goulart. I want to show you Stock Manager, the system I built to replace the Google Sheet we use to run pantry stock.\n\n" +
			"It is already live at The Tower. In the next fifteen minutes I'll show what it does, what it already tells us, what's coming next, and how we could take it to other JLL contracts. At the end I'll tell you how I'd like to take it forward.\n\n" +
			"The screens on this slide and the product slides use demonstration data. The figures on the 'Already live' slide are real.",
	);

	// =========================================================== 2. Who I am
	s = pres.addSlide({ masterName: "Content", sectionTitle: "Introduction" });
	s.addText("Who I am", { placeholder: "title" });
	s.addText("The person behind Stock Manager", { placeholder: "body" });
	s.addShape(SH.ROUNDED_RECTANGLE, { x: M, y: 1.95, w: 4.1, h: 4.7, rectRadius: 0.22, fill: { color: C.text2 }, line: { type: "none" }, objectName: "Profile card" });
	text(s, "AG", { x: 0.98, y: 2.2, w: 3.4, h: 1.6, fontFace: LIGHT_FACE, fontSize: 96, color: C.background1, objectName: "Monogram" });
	text(s, [
		{ text: "Adaelton Goulart (TOM)", options: { fontFace: HEAD, fontSize: 20, color: C.background1, breakLine: true } },
		{ text: "Computer Science graduate", options: { fontSize: 14, color: C.accent6, breakLine: true } },
		{ text: "Optimising and modernising management tools", options: { fontSize: 14, color: C.accent4 } },
	], { x: 0.98, y: 4.75, w: 3.5, h: 1.6, paraSpaceAfter: 4, objectName: "Name and role" });
	text(s, "I specialise in optimising and modernising the management tools teams rely on every day.", { x: 5.2, y: 1.95, w: 7.3, h: 1.05, fontFace: HEAD, fontSize: 22, color: C.text1, objectName: "Statement" });
	await featureRow(s, { x: 5.2, y: 3.35, w: 7.5, name: "graduation-cap", title: "Engineering foundations", body: "A Computer Science degree: software design, databases and security." });
	await featureRow(s, { x: 5.2, y: 4.45, w: 7.5, name: "gauge", title: "Modernising how teams work", body: "Replacing manual, error-prone processes with fast, dependable systems people want to use." });
	await featureRow(s, { x: 5.2, y: 5.55, w: 7.5, name: "code-xml", title: "Stock Manager, end to end", body: "Designed, built, secured and supported in house: web app, employee app, invoice reading, reports, backups." });
	s.addNotes(
		"A little about me. I'm a Computer Science graduate, and the work I do best is taking the tools a team depends on and making them faster, clearer and more dependable.\n\n" +
			"Stock Manager is that work in practice. I designed it, built it, secured it and I run it. There is no outside vendor and no licence fee behind it, which matters when we talk about rolling it out further.",
	);

	// =========================================================== 3. The short version
	s = pres.addSlide({ masterName: "Content", sectionTitle: "Introduction" });
	s.addText("The short version", { placeholder: "title" });
	s.addText("One system to replace the pantry spreadsheet, live today and ready to grow", { placeholder: "body" });
	{
		const gap = 0.5, w = (R - M - 2 * gap) / 3, y = 2.0, h = 4.45;
		const tiles = [
			{ label: "Today", title: "A spreadsheet we can't rely on", body: "Typed in by hand, with no history of changes, no reports and no control over who edits it.", name: "file-spreadsheet", dark: false },
			{ label: "The solution", title: "Stock Manager, live at The Tower", body: "Every item, delivery, stock take and report in one system, across all our buildings.", logo: true, dark: true },
			{ label: "The ask", title: "Adopt it, then take it further", body: "Make it standard at The Tower and AI Center, retire the sheet, and pilot it on a second JLL contract.", name: "badge-check", dark: false },
		];
		for (let i = 0; i < 3; i++) {
			const t = tiles[i], x = M + i * (w + gap);
			s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.2, fill: { color: t.dark ? C.text2 : C.background2 }, line: { type: "none" }, objectName: `${t.label} tile` });
			if (t.logo) s.addImage({ data: LOGO_ON_DARK, x: x + 0.4, y: y + 0.4, w: 0.62, h: 0.62, altText: "Stock Manager logo", objectName: "Solution logo" });
			else await iconTile(s, { x: x + 0.4, y: y + 0.4, size: 0.62, name: t.name, fill: C.background1, label: t.label });
			text(s, t.label, { x: x + 0.4, y: y + 1.35, w: w - 0.8, h: 0.32, fontSize: 14, color: t.dark ? C.accent4 : C.accent5, objectName: `${t.label} label` });
			text(s, t.title, { x: x + 0.4, y: y + 1.7, w: w - 0.8, h: 0.95, fontFace: HEAD, fontSize: 22, color: t.dark ? C.background1 : C.text1, objectName: `${t.label} heading` });
			text(s, t.body, { x: x + 0.4, y: y + 2.75, w: w - 0.8, h: 1.45, fontSize: 15, color: t.dark ? C.accent6 : C.accent5, objectName: `${t.label} text` });
		}
		for (let i = 0; i < 2; i++) {
			const cx = M + (i + 1) * w + i * gap + gap / 2, d = 0.46;
			s.addShape(SH.OVAL, { x: cx - d / 2, y: y + h / 2 - d / 2, w: d, h: d, fill: { color: C.background1 }, line: { color: C.accent6, width: 1 }, objectName: `Arrow ${i + 1} circle` });
			s.addImage({ data: await icon("arrow-right", HEX.accent1, 2.25), x: cx - 0.13, y: y + h / 2 - 0.13, w: 0.26, h: 0.26, altText: "", objectName: `Arrow ${i + 1}` });
		}
	}
	s.addNotes(
		"If you remember one slide, make it this one.\n\n" +
			"Today our pantry stock lives in a shared spreadsheet. It's typed in by hand, there's no record of who changed what, and every report is built manually.\n\n" +
			"Stock Manager replaces it with one system for every item, delivery, stock take and report, across our buildings, and it is already live at The Tower.\n\n" +
			"What I'm asking for is approval to make it our standard here, retire the sheet, and try it on a second JLL contract.",
	);

	// =========================================================== 4. Spreadsheet vs system
	pres.addSection({ title: "The product" });
	s = pres.addSlide({ masterName: "Content", sectionTitle: "The product" });
	s.addText("From spreadsheet to system", { placeholder: "title" });
	s.addText("What changes for the team, for the client and for the budget", { placeholder: "body" });
	{
		const rows = [
			["Stock levels", "Updated by hand, often out of date", "Updated the moment stock moves"],
			["Deliveries", "Re-typed from paper invoices", "Read from a photo of the invoice"],
			["Stock takes", "Clipboard counts, typed up later", "Counted on iPad, variance in £ at once"],
			["Buildings", "Separate tabs and copies", "One catalogue, stock per building"],
			["History", "No record of who changed what", "Every change logged, by whom and when"],
			["Reports", "Built by hand when someone asks", "Six reports, PDF or CSV in one click"],
			["Access", "Shared file, hard to control who edits", "Named users, roles and building access"],
		];
		const cardX = 7.55, top = 2.72, rh = 0.555;
		s.addShape(SH.ROUNDED_RECTANGLE, { x: cardX, y: 1.95, w: R - cardX, h: 4.75, rectRadius: 0.2, fill: { color: C.background2 }, line: { type: "none" }, objectName: "Stock Manager column" });
		text(s, "Google Sheet today", { x: 2.95, y: 2.15, w: 4.2, h: 0.36, fontFace: HEAD, fontSize: 15, color: C.accent5, valign: "middle", objectName: "Sheet heading" });
		s.addImage({ data: LOGO, x: 7.9, y: 2.17, w: 0.32, h: 0.32, altText: "Stock Manager logo", objectName: "Column logo" });
		text(s, "Stock Manager", { x: 8.34, y: 2.15, w: 4, h: 0.36, fontFace: HEAD, fontSize: 15, color: C.accent1, valign: "middle", objectName: "Stock Manager heading" });
		const cross = await icon("x", HEX.accent5, 2.25), tick = await icon("check", HEX.accent1, 2.75);
		rows.forEach(([label, before, after], i) => {
			const y = top + i * rh;
			s.addShape(SH.LINE, { x: M, y, w: 6.65, h: 0, line: { color: C.accent6, width: 0.75 }, objectName: `Row ${i + 1} rule` });
			if (i > 0) s.addShape(SH.LINE, { x: 7.9, y, w: R - 0.35 - 7.9, h: 0, line: { color: C.background1, width: 1.25 }, objectName: `Row ${i + 1} rule, Stock Manager` });
			text(s, label, { x: M, y, w: 2.2, h: rh, fontFace: HEAD, fontSize: 15, color: C.text1, valign: "middle", objectName: `${label} label` });
			s.addImage({ data: cross, x: 2.95, y: y + rh / 2 - 0.1, w: 0.2, h: 0.2, altText: "", objectName: `${label} cross` });
			text(s, before, { x: 3.32, y, w: 4.0, h: rh, fontSize: 14, color: C.accent5, valign: "middle", objectName: `${label} today` });
			s.addImage({ data: tick, x: 7.9, y: y + rh / 2 - 0.11, w: 0.22, h: 0.22, altText: "", objectName: `${label} tick` });
			text(s, after, { x: 8.3, y, w: R - 0.3 - 8.3, h: rh, fontSize: 14, color: C.text1, valign: "middle", objectName: `${label} with Stock Manager` });
		});
		s.addShape(SH.LINE, { x: M, y: top + rows.length * rh, w: 6.65, h: 0, line: { color: C.accent6, width: 0.75 }, objectName: "Last rule" });
	}
	s.addNotes(
		"Here is what changes day to day.\n\n" +
			"On the left is how the spreadsheet works now. On the right is what Stock Manager does today. Everything in the green column is live, not a promise.\n\n" +
			"The two that matter most for management are history and reports. Every change now has a name and a time against it, and the reports the client asks for come out in one click instead of being built by hand.",
	);

	// =========================================================== 5. How it works
	s = pres.addSlide({ masterName: "Content", sectionTitle: "The product" });
	s.addText("One simple loop, in every building", { placeholder: "title" });
	s.addText("Each step takes seconds, on the device that suits it", { placeholder: "body" });
	{
		const steps = [
			{ name: "receipt-text", title: "Receive", body: "Photograph the invoice. Lines, prices and VAT are read for you.", chip: "Phone or desktop", chipIcon: "smartphone" },
			{ name: "warehouse", title: "Store", body: "Stock updates per building once the invoice is scanned.", chip: "Automatic", chipIcon: "refresh-cw" },
			{ name: "shopping-basket", title: "Use", body: "Staff take items out on their phone, by tap or barcode scan.", chip: "Employee app", chipIcon: "smartphone" },
			{ name: "clipboard-check", title: "Count", body: "Stock takes on iPad or laptop, with every difference valued in pounds.", chip: "iPad", chipIcon: "tablet" },
			{ name: "chart-column", title: "Report", body: "Usage, value and reorder reports, ready to send to the client.", chip: "Desktop", chipIcon: "monitor" },
		];
		const gap = 0.3, w = (R - M - 4 * gap) / 5, d = 0.9, y = 2.05;
		for (let i = 0; i < steps.length; i++) {
			const st = steps[i], x = M + i * (w + gap);
			if (i < steps.length - 1) s.addShape(SH.LINE, { x: x + d + 0.15, y: y + d / 2, w: w + gap - d - 0.3, h: 0, line: { color: C.accent4, width: 1.5, dashType: "dash" }, objectName: `Link ${i + 1}` });
			s.addShape(SH.OVAL, { x, y, w: d, h: d, fill: { color: i === 4 ? C.accent1 : C.text2 }, line: { type: "none" }, objectName: `${st.title} circle` });
			s.addImage({ data: await icon(st.name, HEX.lt1), x: x + 0.24, y: y + 0.24, w: d - 0.48, h: d - 0.48, altText: "", objectName: `${st.title} icon` });
			text(s, `${i + 1}`, { x, y: y + 1.12, w: 0.4, h: 0.32, fontFace: HEAD, fontSize: 14, color: C.accent1, objectName: `${st.title} number` });
			text(s, st.title, { x, y: y + 1.38, w, h: 0.45, fontFace: HEAD, fontSize: 22, color: C.text1, objectName: `${st.title} heading` });
			text(s, st.body, { x, y: y + 1.9, w, h: 1.2, fontSize: 14, color: C.accent5, objectName: `${st.title} text` });
			const cw = 0.42 + st.chip.length * 0.083;
			s.addShape(SH.ROUNDED_RECTANGLE, { x, y: y + 3.2, w: cw, h: 0.34, rectRadius: 0.17, fill: { color: C.background2 }, line: { type: "none" }, objectName: `${st.title} device chip` });
			s.addImage({ data: await icon(st.chipIcon, HEX.accent3), x: x + 0.12, y: y + 3.27, w: 0.2, h: 0.2, altText: "", objectName: `${st.title} device icon` });
			text(s, st.chip, { x: x + 0.38, y: y + 3.2, w: cw - 0.42, h: 0.34, fontSize: 11, color: C.accent3, valign: "middle", objectName: `${st.title} device` });
		}
		s.addShape(SH.ROUNDED_RECTANGLE, { x: M, y: 5.85, w: R - M, h: 0.72, rectRadius: 0.16, fill: { color: C.background2 }, line: { type: "none" }, objectName: "Loop banner" });
		s.addImage({ data: await icon("repeat", HEX.accent1, 2), x: M + 0.3, y: 5.85 + 0.21, w: 0.3, h: 0.3, altText: "", objectName: "Loop icon" });
		text(s, "The low-stock list shows what to reorder, and the loop starts again.", { x: M + 0.8, y: 5.85, w: 10.5, h: 0.72, fontSize: 15, color: C.text1, valign: "middle", objectName: "Loop text" });
	}
	s.addNotes(
		"The whole system follows the way stock really moves through a pantry.\n\n" +
			"A delivery arrives and we photograph the invoice. Stock goes up in the right building. Staff take items out on their phones. Once a month we count on an iPad, and any difference is valued in pounds. Then the reports show usage, value and what's running low, and that low-stock list drives the next order.\n\n" +
			"Every step happens on the device that suits it, and every step is recorded.",
	);

	// =========================================================== 6. Deliveries
	s = pres.addSlide({ masterName: "Feature", sectionTitle: "The product" });
	s.addText("Deliveries straight from the invoice photo", { placeholder: "title" });
	await featureRow(s, { x: M, y: 2.2, w: 5.75, name: "camera", title: "Snap the invoice", body: "From a phone at the L33, or upload a scan in the office." });
	await featureRow(s, { x: M, y: 3.32, w: 5.75, name: "scan-text", title: "Read on our own server", body: "No per-scan fees, and invoices never leave our system." });
	await featureRow(s, { x: M, y: 4.44, w: 5.75, name: "wand-sparkles", title: "Matched to our catalogue", body: "Each line is matched to an item, learning from past deliveries." });
	await featureRow(s, { x: M, y: 5.56, w: 5.75, name: "shield-check", title: "Checked before stock moves", body: "Totals and VAT are cross-checked, unclear lines are flagged, and a manager approves." });
	{
		const w = 5.85, x = PANEL_X + (PANEL_W - w) / 2, h = heightAt(devDelivery, w), y = 0.9;
		place(s, devDelivery, { x, y, w, alt: "Checking a scanned invoice: each invoice line matched to a stock item, with the invoice photo beside it", name: "Invoice check screen" });
		place(s, devInvoiceLine, { x: PANEL_X + 0.22, y: y + h - 0.42, w: 5.3, alt: "One invoice line: 'MINI BABY BELL CHEESE' on the invoice matched to the Mini Babybel Cheese item, 1 case of 288", name: "Invoice line, magnified" });
	}
	demoCaption(s, { w: 5.2, extra: "Customer details on the invoice are blurred." });
	s.addNotes(
		"Deliveries were the slowest part of the spreadsheet: someone re-typed every invoice line.\n\n" +
			"Now you photograph the invoice. The text is read on our own server, so there are no per-scan fees and the invoice never goes to an outside service. Each line is matched to a catalogue item, and the matching learns from past deliveries, so it gets better with every invoice from the same supplier.\n\n" +
			"Nothing hits stock until it's checked: totals and VAT are cross-checked against the invoice, anything unclear is flagged, and when staff submit a delivery a manager approves it.\n\n" +
			"This screen uses demonstration data, and the customer's details on the invoice are blurred.",
	);

	// =========================================================== 7. Employee app
	s = pres.addSlide({ masterName: "Feature", sectionTitle: "The product" });
	s.addText("An app in every team member's pocket", { placeholder: "title" });
	await featureRow(s, { x: M, y: 2.2, w: 5.75, name: "shopping-basket", title: "Take stock out in seconds", body: "Tap a product or scan its barcode, as singles or whole cases." });
	await featureRow(s, { x: M, y: 3.32, w: 5.75, name: "receipt", title: "Hand in invoices on the spot", body: "Photograph the delivery; it waits for a manager to approve." });
	await featureRow(s, { x: M, y: 4.44, w: 5.75, name: "building-2", title: "Always the right building", body: "Everyone sees the stock of the building they work in." });
	await featureRow(s, { x: M, y: 5.56, w: 5.75, name: "smartphone", title: "Nothing to install", body: "Opens in the phone's browser and adds to the home screen." });
	{
		const w = 2.3, h = heightAt(devStaff, w), gap = 0.5, x1 = PANEL_X + (PANEL_W - (2 * w + gap)) / 2;
		place(s, devStaff, { x: x1, y: (7.5 - h) / 2 - 0.35, w, alt: "Employee app: product grid for taking stock out", name: "Employee app, products" });
		place(s, devTake, { x: x1 + w + gap, y: (7.5 - h) / 2 + 0.15, w, alt: "Employee app: choosing how many cans to take out", name: "Employee app, taking stock" });
	}
	demoCaption(s);
	s.addNotes(
		"This is the part the team uses every day. Staff open the app on their own phone; there's nothing to install from an app store.\n\n" +
			"To take stock out they tap a product, or scan its barcode, and choose singles or whole cases. They can also photograph a delivery note on the spot, and it waits for a manager to approve before stock changes.\n\n" +
			"Each person sees the stock of the building they work in, so The Tower and AI Center never get mixed up.",
	);

	// =========================================================== 8. Stock takes
	s = pres.addSlide({ masterName: "Feature", sectionTitle: "The product" });
	s.addText("Stock takes on iPad!", { placeholder: "title" });
	await featureRow(s, { x: M, y: 2.2, w: 5.75, name: "clipboard-check", title: "Count item by item", body: "Tap a tile or scan a barcode; every product shows its photo." });
	await featureRow(s, { x: M, y: 3.32, w: 5.75, name: "circle-check", title: "One tap when it matches", body: "Confirm an expected count without typing a number." });
	await featureRow(s, { x: M, y: 4.44, w: 5.75, name: "users", title: "Several people at once", body: "Split the room; every count lands in one stock take." });
	await featureRow(s, { x: M, y: 5.56, w: 5.75, name: "scale", title: "Variance in units and £", body: "Differences are valued per item and kept with the record." });
	{
		const w = 5.9, x = PANEL_X + (PANEL_W - w) / 2, h = heightAt(devIpad, w);
		place(s, devIpad, { x, y: (7.5 - h) / 2 - 0.12, w, alt: "Stock take on an iPad: product tiles with counts, 26 of 38 counted", name: "Stock take screen" });
	}
	demoCaption(s);
	s.addNotes(
		"Stock takes used to mean clipboards and an evening of typing.\n\n" +
			"Now the team counts on an iPad. Every product shows its photo, so anyone can count, and when the shelf matches what the system expects it's a single tap. Several people can count at the same time and it all lands in one stock take.\n\n" +
			"When it's finished, every difference is shown in units and in pounds, per item and per building. That variance is the number management usually never sees.",
	);

	// =========================================================== 9. Catalogue
	s = pres.addSlide({ masterName: "Feature", sectionTitle: "The product" });
	s.addText("One catalogue, stock for every building", { placeholder: "title" });
	await featureRow(s, { x: M, y: 2.2, w: 5.75, name: "package", title: "Everything about an item", body: "Photo, SKU, barcode, pack sizes, supplier and cost price." });
	await featureRow(s, { x: M, y: 3.32, w: 5.75, name: "warehouse", title: "Levels per building", body: "Each building keeps its own stock and its own reorder levels." });
	await featureRow(s, { x: M, y: 4.44, w: 5.75, name: "printer", title: "Barcode shelf labels", body: "Print labels in one go, ready for scanning." });
	await featureRow(s, { x: M, y: 5.56, w: 5.75, name: "file-spreadsheet", title: "Moves off our sheet in minutes", body: "Upload Excel or CSV, or paste a Google Sheets link; columns are matched for you." });
	{
		const w = 5.75, x = PANEL_X + 0.5, h = heightAt(devItems, w), y = 0.85;
		place(s, devItems, { x, y, w, alt: "Items list with photos, stock levels and reorder levels", name: "Items screen" });
		place(s, devImport, { x: PANEL_X + 0.25, y: y + h - 0.3, w: 4.3, alt: "Import items from an Excel or CSV file or a Google Sheets link", name: "Import card" });
	}
	demoCaption(s);
	s.addNotes(
		"Everything about an item lives in one place: photo, SKU, barcode, pack sizes, supplier and cost price.\n\n" +
			"The catalogue is shared, but each building keeps its own stock and its own reorder levels, which is what makes this work across sites. Shelf labels with barcodes print in one go.\n\n" +
			"And moving off the spreadsheet is quick: upload the Excel or CSV, or paste the Google Sheets link, and the columns are matched automatically. That's also how a new contract would start.",
	);

	// =========================================================== 10. Reports
	s = pres.addSlide({ masterName: "Content", sectionTitle: "The product" });
	s.addText("Reports and insights in one click", { placeholder: "title" });
	s.addText("Six standard reports for any date range, on screen or as PDF and CSV", { placeholder: "body" });
	{
		const w = 7.0, h = place(s, devReports, { x: M, y: 2.0, w, alt: "Insights: stock value, monthly usage and usage by category", name: "Reports screen" });
		demoCaptionRight(s);
		const reports = ["Stock on hand and valuation", "Low stock and reorder", "Stock movements", "Usage by item, with average per day", "Deliveries received", "Stock-take variance"];
		const x = 8.1, top = 2.0, rh = 0.5, bottom = 2.0 + h;
		const fileIcon = await icon("file-text", HEX.accent3);
		reports.forEach((r, i) => {
			const y = top + i * rh;
			s.addImage({ data: fileIcon, x, y: y + 0.08, w: 0.26, h: 0.26, altText: "", objectName: `Report ${i + 1} icon` });
			text(s, r, { x: x + 0.42, y, w: R - x - 0.42, h: 0.42, fontSize: 15, color: C.text1, valign: "middle", objectName: `Report ${i + 1}` });
		});
		const by = top + reports.length * rh + 0.2;
		s.addShape(SH.ROUNDED_RECTANGLE, { x, y: by, w: R - x, h: bottom - by, rectRadius: 0.16, fill: { color: C.background2 }, line: { type: "none" }, objectName: "Insights box" });
		text(s, [
			{ text: "Plus live insights", options: { fontFace: HEAD, fontSize: 15, color: C.text1, breakLine: true } },
			{ text: "Usage against deliveries, by category, top 10 items, busiest weekdays and slow movers.", options: { fontSize: 14, color: C.accent5 } },
		], { x: x + 0.3, y: by + 0.2, w: R - x - 0.6, h: bottom - by - 0.3, paraSpaceAfter: 3, objectName: "Insights text" });
	}
	s.addNotes(
		"Reporting is where the spreadsheet cost us the most time.\n\n" +
			"There are six standard reports: stock on hand and its value, low stock and what to reorder, every movement, usage per item with the average per day, deliveries received, and stock-take variance. Each one runs for any date range and building, on screen or as a PDF or CSV to send to the client.\n\n" +
			"On top of that, the insights page shows monthly usage against deliveries, usage by category, the top ten items, the busiest weekdays and the slow movers.",
	);

	// =========================================================== 11. Savings
	pres.addSection({ title: "Value and control" });
	s = pres.addSlide({ masterName: "Content", sectionTitle: "Value and control" });
	s.addText("Where the savings come from", { placeholder: "title" });
	s.addText("Savings come from seeing exactly what we use, waste and pay for", { placeholder: "body" });
	{
		const items = [
			{ name: "chart-line", title: "Order to real usage", body: "Average use per day for every item, so orders match what we consume." },
			{ name: "bell-ring", title: "No emergency top-ups", body: "The running-low list flags items before they run out." },
			{ name: "trash-2", title: "Waste made visible", body: "Write-offs carry a reason, such as expired or damaged, so repeat waste gets fixed." },
			{ name: "scale", title: "Losses priced in pounds", body: "Stock-take differences are valued per item and building." },
			{ name: "receipt", title: "True cost prices", body: "Each invoice updates cost prices, so stock is valued at what we pay." },
			{ name: "hourglass", title: "Slow movers flagged", body: "Items nobody uses stand out, so we stop reordering them." },
		];
		const gap = 0.3, w = (R - M - 2 * gap) / 3, h = 1.78;
		for (let i = 0; i < items.length; i++) {
			const it = items[i], x = M + (i % 3) * (w + gap), y = 1.98 + Math.floor(i / 3) * (h + gap);
			s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.18, fill: { color: C.background1 }, line: { color: C.accent6, width: 1 }, objectName: `${it.title} card` });
			await iconTile(s, { x: x + 0.28, y: y + 0.3, size: 0.52, name: it.name, label: it.title });
			text(s, [
				{ text: it.title, options: { fontFace: HEAD, fontSize: 16, color: C.text1, breakLine: true } },
				{ text: it.body, options: { fontSize: 14, color: C.accent5 } },
			], { x: x + 1.0, y: y + 0.26, w: w - 1.24, h: h - 0.45, paraSpaceAfter: 3, objectName: it.title });
		}
		const by = 1.98 + 2 * h + gap + 0.22;
		s.addImage({ data: await icon("clock", HEX.accent1, 2), x: M, y: by + 0.04, w: 0.3, h: 0.3, altText: "", objectName: "Time icon" });
		text(s, [
			{ text: "And time back: ", options: { fontFace: HEAD, fontSize: 15, color: C.text1 } },
			{ text: "no re-typing invoices, no typing up counts, no building reports by hand.", options: { fontSize: 15, color: C.text1 } },
		], { x: M + 0.45, y: by, w: 11.5, h: 0.4, valign: "middle", objectName: "Time saved" });
	}
	s.addNotes(
		"I'm not putting a savings figure on this slide, because it depends on each contract and I'd rather show you real numbers after a few months of data. What I can show you is exactly where the savings come from.\n\n" +
			"We order to real usage instead of habit. We stop paying for emergency top-ups because the running-low list warns us first. Waste is recorded with a reason, so repeat waste gets fixed. Stock-take losses are priced in pounds. Cost prices come from each invoice, so we see what we actually pay. And slow movers stand out, so we stop reordering them.\n\n" +
			"On top of that there's the time: no re-typing invoices, no typing up counts and no building reports by hand.",
	);

	// =========================================================== 12. Security
	s = pres.addSlide({ masterName: "Content", sectionTitle: "Value and control" });
	s.addText("Secure, controlled and fully auditable", { placeholder: "title" });
	s.addText("The controls a client audit expects, built in from day one", { placeholder: "body" });
	{
		const items = [
			{ name: "users", title: "Named users and roles", body: "Admin, Manager and Staff access." },
			{ name: "building-2", title: "Access by building", body: "People see only their building." },
			{ name: "history", title: "Full audit log", body: "Who changed what and when, with CSV export." },
			{ name: "badge-check", title: "Delivery approval", body: "Staff submissions wait for a manager." },
			{ name: "lock-keyhole", title: "Protected sign-in", body: "Lockout on repeated failures; revocable sessions." },
			{ name: "globe", title: "Encrypted connections", body: "HTTPS throughout, strict browser security headers." },
			{ name: "database", title: "Offsite backups", body: "Daily, encrypted and kept away from the server." },
			{ name: "server", title: "Hardened server", body: "Firewall, key-only admin access, intrusion blocking." },
		];
		const colW = 3.0, gapX = 0.2, rh = 1.15;
		for (let i = 0; i < items.length; i++) {
			const it = items[i], x = M + (i % 2) * (colW + gapX), y = 2.0 + Math.floor(i / 2) * rh;
			await iconTile(s, { x, y, size: 0.46, name: it.name, label: it.title });
			text(s, [
				{ text: it.title, options: { fontFace: HEAD, fontSize: 15, color: C.text1, breakLine: true } },
				{ text: it.body, options: { fontSize: 14, color: C.accent5 } },
			], { x: x + 0.62, y: y - 0.04, w: colW - 0.62, h: rh - 0.1, paraSpaceAfter: 2, objectName: it.title });
		}
		const w = 5.55, x = R - w;
		place(s, devAudit, { x, y: 2.0, w, alt: "Audit log: every change with the person, time and details", name: "Audit log screen" });
		demoCaptionRight(s);
	}
	s.addNotes(
		"Because this holds client stock and spend, I built it to the standard a client audit would expect.\n\n" +
			"Everyone has a named account with a role, and staff only see their own building. Every change is in the audit log: who, what and when, and it exports to CSV. Deliveries submitted by staff wait for a manager.\n\n" +
			"Sign-in locks out after repeated failures and sessions can be revoked. Connections are encrypted, the server is firewalled with key-only admin access, and the database is backed up daily, encrypted, with copies kept away from the server.\n\n" +
			"If IT or the client want a deeper review, I'm happy to walk them through it.",
	);

	// =========================================================== 13. Already live
	s = pres.addSlide({ masterName: "Content", sectionTitle: "Value and control" });
	s.addText("Already live at The Tower", { placeholder: "title" });
	s.addText("Real figures from the live system on 23 December 2026, the day after go-live", { placeholder: "body" });
	{
		const stats = [
			["£13.7k", "value of stock at The Tower"],
			["12,462", "units on hand across 38 items"],
			["£13.9k", "of deliveries posted, 2 of the 5 read from invoice photos"],
			["2", "buildings set up, with 3 suppliers and 4 categories"],
		];
		const colW = 2.95, gapX = 0.3, rowH = 2.2;
		stats.forEach(([n, label], i) => {
			const x = M + (i % 2) * (colW + gapX), y = 2.0 + Math.floor(i / 2) * rowH;
			text(s, n, { x, y, w: colW, h: 1.0, fontFace: LIGHT_FACE, fontSize: 56, color: C.text2, objectName: `Figure ${i + 1}` });
			text(s, label, { x, y: y + 1.05, w: colW - 0.1, h: 0.8, fontSize: 14, color: C.accent5, objectName: `Figure ${i + 1} label` });
		});
		const px = 7.0, py = 1.98, pw = R - px, ph = 4.62;
		s.addShape(SH.ROUNDED_RECTANGLE, { x: px, y: py, w: pw, h: ph, rectRadius: 0.2, fill: { color: C.background2 }, line: { type: "none" }, objectName: "Chart panel" });
		text(s, "Stock value by category, The Tower", { x: px + 0.35, y: py + 0.3, w: pw - 0.7, h: 0.36, fontFace: HEAD, fontSize: 15, color: C.text1, objectName: "Chart heading" });
		s.addChart(
			pres.charts.BAR,
			[{ name: "Stock value", labels: ["Soft drinks", "Snacks", "Dairy", "Fruit and veg"], values: [5850.96, 5697.04, 1590.72, 585.81] }],
			{
				x: px + 0.2, y: py + 0.78, w: pw - 0.4, h: ph - 1.4,
				barDir: "bar",
				chartColors: [HEX.accent1],
				barGapWidthPct: 55,
				catAxisOrientation: "maxMin",
				catAxisLabelColor: HEX.dk1, catAxisLabelFontSize: 13, catAxisLabelFontFace: "+mn-lt",
				catAxisLineShow: false,
				valAxisHidden: true,
				valAxisMinVal: 0, valAxisMaxVal: 7000,
				valGridLine: { style: "none" },
				catGridLine: { style: "none" },
				showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "£#,##0",
				dataLabelColor: HEX.dk1, dataLabelFontSize: 13, dataLabelFontFace: "+mn-lt",
				showLegend: false, showTitle: false,
				objectName: "Stock value by category chart",
				altText: "Bar chart of stock value by category at The Tower: soft drinks £5,851, snacks £5,697, dairy £1,591, fruit and veg £586",
			},
		);
		text(s, "Live since 22 December 2026. Stock is valued at cost price.", { x: px + 0.35, y: py + ph - 0.52, w: pw - 0.7, h: 0.26, fontSize: 10, color: C.accent5, objectName: "Source note" });
	}
	s.addNotes(
		"These are real numbers from the live system, taken on 23 December, the day after we went live.\n\n" +
			"The whole of The Tower's stock is on record: 12,462 units across 38 items, worth £13.7k at cost. Five deliveries have been posted, worth £13.9k, and two of them were read straight from invoice photos.\n\n" +
			"The chart shows where the money sits: soft drinks and snacks hold over 80% of the value, which is where tighter ordering will pay off first.\n\n" +
			"Both buildings are set up, with our three suppliers. AI Center is ready to go live next.",
	);

	// =========================================================== 14. Roadmap
	pres.addSection({ title: "The plan" });
	s = pres.addSlide({ masterName: "Content", sectionTitle: "The plan" });
	s.addText("What's next: forecasting and budgets", { placeholder: "title" });
	s.addText("Built on the usage history Stock Manager already records", { placeholder: "body" });
	{
		const y = 1.98, h = 4.42, gap = 0.3;
		const wNow = 3.55, wNext = 5.0, wLater = R - M - wNow - wNext - 2 * gap;
		const xNow = M, xNext = xNow + wNow + gap, xLater = xNext + wNext + gap;
		const chip = (x, cy, label, fill, color) => {
			const cw = 0.36 + label.length * 0.085;
			s.addShape(SH.ROUNDED_RECTANGLE, { x, y: cy, w: cw, h: 0.34, rectRadius: 0.17, fill: { color: fill }, line: { type: "none" }, objectName: `${label} chip` });
			text(s, label, { x, y: cy, w: cw, h: 0.34, fontFace: HEAD, fontSize: 11, color, align: "center", valign: "middle", objectName: `${label} chip text` });
		};
		// Now
		s.addShape(SH.ROUNDED_RECTANGLE, { x: xNow, y, w: wNow, h, rectRadius: 0.2, fill: { color: C.background2 }, line: { type: "none" }, objectName: "Now column" });
		chip(xNow + 0.3, y + 0.3, "Live", C.accent1, C.background1);
		text(s, "Now", { x: xNow + 0.3, y: y + 0.78, w: wNow - 0.6, h: 0.5, fontFace: HEAD, fontSize: 22, color: C.text1, objectName: "Now heading" });
		const now = ["Stock per building", "Deliveries from photos", "Employee app", "Stock takes on iPad", "Six reports and insights", "Audit log and backups"];
		const tick = await icon("check", HEX.accent1, 2.75);
		now.forEach((t, i) => {
			const ly = y + 1.42 + i * 0.47;
			s.addImage({ data: tick, x: xNow + 0.3, y: ly + 0.07, w: 0.2, h: 0.2, altText: "", objectName: `Now ${i + 1} tick` });
			text(s, t, { x: xNow + 0.62, y: ly, w: wNow - 0.85, h: 0.36, fontSize: 14, color: C.text1, valign: "middle", objectName: `Now ${i + 1}` });
		});
		// Next
		s.addShape(SH.ROUNDED_RECTANGLE, { x: xNext, y, w: wNext, h, rectRadius: 0.2, fill: { color: C.text2 }, line: { type: "none" }, objectName: "Next column" });
		chip(xNext + 0.35, y + 0.3, "Coming next", C.accent2, C.text1);
		text(s, "Next", { x: xNext + 0.35, y: y + 0.78, w: wNext - 0.7, h: 0.5, fontFace: HEAD, fontSize: 22, color: C.background1, objectName: "Next heading" });
		const blocks = [
			{ name: "chart-spline", title: "Forecasting", lines: ["Days of stock left for every item", "Predicted run-out dates", "Suggested order quantities"] },
			{ name: "wallet", title: "Budgets", lines: ["Monthly budget per building and category", "Spend tracked against budget", "Early warning before an overspend"] },
		];
		for (let b = 0; b < blocks.length; b++) {
			const bl = blocks[b], by = y + 1.45 + b * 1.45;
			s.addImage({ data: await icon(bl.name, HEX.accent2), x: xNext + 0.35, y: by + 0.02, w: 0.32, h: 0.32, altText: "", objectName: `${bl.title} icon` });
			text(s, [
				{ text: bl.title, options: { fontFace: HEAD, fontSize: 17, color: C.background1, breakLine: true } },
				...bl.lines.map((l, i) => ({ text: l, options: { fontSize: 14, color: C.accent6, breakLine: i < bl.lines.length - 1 } })),
			], { x: xNext + 0.85, y: by - 0.02, w: wNext - 1.15, h: 1.35, paraSpaceAfter: 2, objectName: `${bl.title} plan` });
		}
		// Later
		s.addShape(SH.ROUNDED_RECTANGLE, { x: xLater, y, w: wLater, h, rectRadius: 0.2, fill: { color: C.background1 }, line: { color: C.accent6, width: 1 }, objectName: "Later column" });
		chip(xLater + 0.3, y + 0.3, "Later", C.accent6, C.text1);
		text(s, "Later", { x: xLater + 0.3, y: y + 0.78, w: wLater - 0.6, h: 0.5, fontFace: HEAD, fontSize: 22, color: C.text1, objectName: "Later heading" });
		const later = ["Purchase orders to suppliers", "One view across contracts", "Company single sign-on"];
		text(s, later.map((t, i) => ({ text: t, options: { fontSize: 14, color: C.accent5, breakLine: i < later.length - 1 } })), { x: xLater + 0.3, y: y + 1.42, w: wLater - 0.5, h: 2.2, paraSpaceAfter: 11, objectName: "Later ideas" });
		text(s, "Forecasting and budgets are planned. They are not part of the live system yet.", { x: M, y: 6.55, w: 9, h: 0.26, fontSize: 10, color: C.accent5, objectName: "Roadmap note" });
	}
	s.addNotes(
		"To be clear: forecasting and budgets are not in the live system yet. They are what I'll build next.\n\n" +
			"They're realistic because the system already records every movement with a date, a building and a cost. From that history we can show how many days of stock are left for every item, predict run-out dates and suggest order quantities.\n\n" +
			"Budgets would let us set a monthly budget per building and category, track spend against it from the invoices we already capture, and warn us before an overspend rather than after.\n\n" +
			"Later ideas, depending on what the business needs: purchase orders sent straight to suppliers, one view across contracts, and sign-in with company accounts.",
	);

	// =========================================================== 15. Other contracts
	s = pres.addSlide({ masterName: "Content", sectionTitle: "The plan" });
	s.addText("Ready for other JLL contracts", { placeholder: "title" });
	s.addText("A new contract can start from the spreadsheet it already has", { placeholder: "body" });
	{
		const steps = [
			["Set up", "Add the contract's buildings, users and suppliers."],
			["Import", "Bring in its sheet from Excel, CSV or Google Sheets."],
			["Label and train", "Print shelf labels; staff open the app on their phones."],
			["Go live", "Run a first stock take, then manage stock day to day."],
		];
		const d = 0.52, step = 1.12, top = 2.05;
		steps.forEach(([title, body], i) => {
			const y = top + i * step;
			if (i < steps.length - 1) s.addShape(SH.LINE, { x: M + d / 2, y: y + d + 0.08, w: 0, h: step - d - 0.16, line: { color: C.accent4, width: 1.5, dashType: "dash" }, objectName: `Step ${i + 1} link` });
			s.addShape(SH.OVAL, { x: M, y, w: d, h: d, fill: { color: C.accent1 }, line: { type: "none" }, objectName: `Step ${i + 1} circle` });
			text(s, `${i + 1}`, { x: M, y, w: d, h: d, fontFace: HEAD, fontSize: 16, color: C.background1, align: "center", valign: "middle", objectName: `Step ${i + 1} number` });
			text(s, [
				{ text: title, options: { fontFace: HEAD, fontSize: 17, color: C.text1, breakLine: true } },
				{ text: body, options: { fontSize: 14, color: C.accent5 } },
			], { x: M + d + 0.3, y: y - 0.02, w: 5.3, h: 0.95, paraSpaceAfter: 2, objectName: `Step ${i + 1}` });
		});
		const px = 6.95, py = 1.98, pw = R - px, ph = 4.6;
		s.addShape(SH.ROUNDED_RECTANGLE, { x: px, y: py, w: pw, h: ph, rectRadius: 0.2, fill: { color: C.text2 }, line: { type: "none" }, objectName: "Why it scales panel" });
		text(s, "Why it scales", { x: px + 0.4, y: py + 0.32, w: pw - 0.8, h: 0.45, fontFace: HEAD, fontSize: 20, color: C.background1, objectName: "Why it scales heading" });
		const why = [
			["coins", "No per-user licence fees", "Hosting is the main running cost."],
			["scan-text", "No per-scan fees", "Invoice reading runs on our own server."],
			["container", "Runs on any standard server", "Packaged with Docker, wherever IT approves."],
			["layers", "Each contract kept separate", "Its own buildings, users and data."],
			["wrench", "Supported in house", "Built, documented and maintained by our team."],
		];
		for (let i = 0; i < why.length; i++) {
			const [name, title, body] = why[i], y = py + 1.0 + i * 0.7;
			s.addImage({ data: await icon(name, HEX.accent4), x: px + 0.4, y: y + 0.03, w: 0.3, h: 0.3, altText: "", objectName: `${title} icon` });
			text(s, [
				{ text: title, options: { fontFace: HEAD, fontSize: 15, color: C.background1, breakLine: true } },
				{ text: body, options: { fontSize: 14, color: C.accent6 } },
			], { x: px + 0.9, y: y - 0.03, w: pw - 1.25, h: 0.66, objectName: title });
		}
	}
	s.addNotes(
		"Nothing in Stock Manager is specific to The Tower. A new contract goes live in four steps: set up its buildings, users and suppliers; import the spreadsheet it already has; print shelf labels and give staff the app; then do a first stock take.\n\n" +
			"It scales well on cost too. There are no per-user licence fees, invoice reading runs on our own server so there are no per-scan fees, and it's packaged to run on any standard server IT approves. Each contract keeps its own buildings, users and data. And it's supported in house, by me.\n\n" +
			"Long-term hosting is something I'd like to agree with IT as part of this.",
	);

	// =========================================================== 16. The ask
	s = pres.addSlide({ masterName: "Closing", sectionTitle: "The plan" });
	s.addText("Let me take it from here", { placeholder: "title" });
	s.addText("I'm with the team through an agency today. I'm asking for the opportunity to take ownership of Stock Manager and implement it with the facilities teams.", { placeholder: "body" });
	{
		const roles = [
			["Own it", "Be the named owner: run, support and improve Stock Manager every day."],
			["Implement it", "Take The Tower and AI Center fully live, and retire the spreadsheet."],
			["Work with facilities", "Train the teams, set up each site and act on their feedback."],
			["Grow it across JLL", "Pilot it on another contract, then build forecasting and budgets."],
		];
		const gap = 0.3, w = (R - M - gap) / 2, h = 1.5, top = 2.65;
		roles.forEach(([title, body], i) => {
			const x = M + (i % 2) * (w + gap), y = top + Math.floor(i / 2) * (h + 0.25);
			s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.2, fill: { color: C.background1, transparency: 91 }, line: { color: C.background1, width: 0.75, transparency: 80 }, objectName: `${title} card` });
			text(s, `${i + 1}`, { x: x + 0.4, y: y + 0.26, w: 0.6, h: 0.9, fontFace: LIGHT_FACE, fontSize: 40, color: C.accent2, objectName: `${title} number` });
			text(s, [
				{ text: title, options: { fontFace: HEAD, fontSize: 19, color: C.background1, breakLine: true } },
				{ text: body, options: { fontSize: 15, color: C.accent6 } },
			], { x: x + 1.15, y: y + 0.3, w: w - 1.5, h: h - 0.5, paraSpaceAfter: 4, objectName: title });
		});
		text(s, [
			{ text: "Thank you", options: { fontFace: HEAD, fontSize: 22, color: C.background1, breakLine: true } },
			{ text: "Adaelton Goulart (TOM)", options: { fontSize: 14, color: C.accent4 } },
		], { x: M, y: 6.25, w: 6, h: 0.9, paraSpaceAfter: 2, objectName: "Thank you" });
		s.addImage({ data: LOGO_ON_DARK, x: R - 2.1, y: 6.52, w: 0.36, h: 0.36, altText: "Stock Manager logo", objectName: "Logo" });
		text(s, "Stock Manager", { x: R - 1.62, y: 6.52, w: 1.62, h: 0.36, fontFace: HEAD, fontSize: 15, color: C.background1, valign: "middle", objectName: "Product name" });
	}
	s.addNotes(
		"I'll finish with what I'm asking for.\n\n" +
			"I'm with the team through an agency today, and my role here isn't in technology. Stock Manager shows what I can bring: I designed it, built it, and it's already running The Tower's stock.\n\n" +
			"I'd like the opportunity to take ownership of it. That means implementing it properly at The Tower and AI Center and retiring the spreadsheet, working with the facilities teams to train people and set up each site, and keeping it improving, starting with forecasting and budgets. If it works as well as I expect, I'd like to help take it to other JLL contracts.\n\n" +
			"Thank you. I'm happy to take questions, or to show you the live system now.",
	);

	await pres.writeFile({ fileName: OUT });
	await applyTheme(OUT, THEME);
	console.log("Wrote", OUT, (fs.statSync(OUT).size / 1048576).toFixed(1) + " MB");
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
