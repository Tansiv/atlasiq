// Optional integration check: CHROME_PATH must point to a Chromium executable.
// Uses the browser's debugging protocol, with no additional test dependency.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const chromePath = process.env.CHROME_PATH;
if (!chromePath) throw new Error("Set CHROME_PATH to a Chrome/Chromium executable; run npm run build first.");
const base = "http://127.0.0.1:3682";
const debugging = "http://127.0.0.1:9382";
const artifacts = mkdtempSync(path.join(tmpdir(), "atlasiq-workspace-browser-"));
const api = spawn(process.execPath, ["backend/server.mjs"], {
  env: { ...process.env, PORT: "3682", HOST: "127.0.0.1", SESSION_SECRET: "browser-test-session-only", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", GEMINI_API_KEY: "" }, stdio: "pipe",
});
const chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=9382", `--user-data-dir=${path.join(artifacts, "profile")}`, "about:blank"], { stdio: "pipe", windowsHide: true });
let chromeErrors = "";
chrome.stderr.on("data", (chunk) => { chromeErrors += chunk; });
chrome.on("error", (error) => { chromeErrors += error.message; });
let socket;
let sequence = 0;
const pending = new Map();
const exceptions = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function ready(url) {
  for (let i = 0; i < 100; i++) {
    try { const response = await fetch(url); if (response.ok) return response; } catch { /* Retry local startup only. */ }
    await delay(100);
  }
  throw new Error(`Local test process did not start: ${url}\n${chromeErrors}`);
}
function send(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timed out: ${method}`)); }, 10000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text + JSON.stringify(response.exceptionDetails.exception));
  return response.result.value;
}
async function until(expression) {
  for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await delay(100); }
  throw new Error(`Browser condition timed out: ${expression}`);
}

// Measure rendered colors, including translucent surfaces and CSS color mixing.
function findLowContrast(checks) {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function rgba(color) {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data;
  }
  const composite = (top, bottom) => bottom.map((value, i) => value + (top[i] - value) * top[3] / 255);
  const luminance = rgb => rgb.map(value => value / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  return checks.flatMap(([selector, property = "color", minimum = 4.5]) => {
    const nodes = [...document.querySelectorAll(selector)].filter(node => node.getClientRects().length && getComputedStyle(node).visibility === "visible");
    if (!nodes.length) return [{ selector, missing: true }];
    return nodes.flatMap(node => {
      const stack = [];
      for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
        stack.push(rgba(getComputedStyle(ancestor).backgroundColor));
      }
      const background = stack.reverse().reduce((bottom, top) => composite(top, bottom), [255, 255, 255]);
      const style = property === "placeholder" ? getComputedStyle(node, "::placeholder") : getComputedStyle(node);
      const foreground = composite(rgba(style[property === "placeholder" ? "color" : property]), background);
      const levels = [luminance(foreground), luminance(background)];
      const ratio = (Math.max(...levels) + .05) / (Math.min(...levels) + .05);
      return ratio >= minimum ? [] : [{ selector, property, ratio, text: node.textContent.trim().slice(0, 40) }];
    });
  });
}

async function assertContrast(checks, label) {
  const failures = await evaluate(`(${findLowContrast})(${JSON.stringify(checks)})`);
  assert.deepEqual(failures, [], label);
}
async function request(endpoint, body, cookie) {
  const response = await fetch(base + endpoint, { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "AtlasIQ", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  const json = await response.json();
  assert.ok(response.ok, JSON.stringify(json));
  return { json, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
async function session(cookie, route = "overview") {
  const separator = cookie.indexOf("=");
  await send("Network.setCookie", { name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: base, httpOnly: true, sameSite: "Strict" });
  const search = `?browser-session=${++sequence}`;
  await send("Page.navigate", { url: `${base}/${search}#${route}` });
  const selector = { reports: ".report-library", assistant: ".assistant-page" }[route] ?? ".role-command-center";
  await until(`location.search === ${JSON.stringify(search)} && Boolean(document.querySelector(${JSON.stringify(selector)})) && !document.querySelector(".loading-workspace")`);
}
async function checkAccountButtons() {
  assert.ok(await evaluate('Boolean(document.querySelector(".login-art"))'));
  const buttons = await evaluate(`Array.from(document.querySelectorAll(".atlasiq-auth-viewport button"), button => {
    const style = getComputedStyle(button);
    return [button.className, style.height, style.width, style.backgroundColor, style.backgroundImage];
  })`);
  assert.ok(buttons.length >= 4);
  for (const [name, height, width, color, image] of buttons) {
    assert.equal(height, "44px", name);
    if (/eye-btn|control-btn/.test(name)) assert.equal(width, height, name);
    assert.equal(color, "rgba(0, 0, 0, 0)", name);
    assert.equal(image, "none", name);
  }
}

async function screenshot(name) {
  await delay(350);
  const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  writeFileSync(path.join(artifacts, `${name}.png`), Buffer.from(data, "base64"));
}

try {
  await ready(base + "/health");
  const targets = await (await ready(debugging + "/json/list")).json();
  socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id); clearTimeout(waiter.timer);
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error))); else waiter.resolve(message.result);
  });
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: base });
  await until('Boolean(document.querySelector(".atlasiq-auth-form .atlasiq-checkbox-label input[name=privacy_consent]"))');
  for (const width of [1440, 901, 900, 820, 390, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: width < 500 ? 844 : 1000, deviceScaleFactor: 1, mobile: false });
    const consentLayout = await evaluate(`(() => {
      const label = document.querySelector(".atlasiq-auth-form .atlasiq-checkbox-label");
      const checkbox = label.querySelector("input").getBoundingClientRect();
      const copy = label.querySelector("span").getBoundingClientRect();
      const cardElement = document.querySelector(".atlasiq-split-card");
      const card = cardElement.getBoundingClientRect();
      const cardStyle = getComputedStyle(cardElement);
      const canvas = getComputedStyle(cardElement.parentElement);
      const left = document.querySelector(".atlasiq-left-panel").getBoundingClientRect();
      const right = document.querySelector(".atlasiq-right-panel").getBoundingClientRect();
      const divider = document.querySelector(".atlasiq-vertical-divider").getBoundingClientRect();
      return {
        display: getComputedStyle(label).display,
        checkboxX: checkbox.x,
        copyX: copy.x,
        checkboxY: checkbox.y,
        copyY: copy.y,
        overflowX: document.documentElement.scrollWidth > innerWidth,
        stacked: cardStyle.gridTemplateColumns.split(" ").length === 1,
        canvasColor: canvas.backgroundColor,
        backgroundLayers: canvas.backgroundImage.match(/(?:radial|linear)-gradient/g),
        cardRadius: cardStyle.borderTopLeftRadius,
        cardBorder: cardStyle.borderTop,
        cardWidth: card.width,
        cardCenterX: card.left + card.width / 2,
        cardCenterY: card.top + card.height / 2,
        viewportCenterX: document.documentElement.clientWidth / 2,
        leftWidth: left.width,
        rightWidth: right.width,
        dividerWidth: divider.width,
        dividerVisible: divider.width > 0,
        formAbove: right.top < left.top,
        cardHeight: card.height,
      };
    })()`);
    assert.equal(consentLayout.display, "flex");
    assert.ok(consentLayout.copyX > consentLayout.checkboxX, `Consent copy sits beside its checkbox at ${width}px`);
    assert.ok(Math.abs(consentLayout.copyY - consentLayout.checkboxY) < 8, `Consent copy aligns with its checkbox at ${width}px`);
    assert.equal(consentLayout.overflowX, false, `Sign-in has no horizontal overflow at ${width}px`);
    assert.equal(consentLayout.canvasColor, "rgb(9, 14, 26)");
    assert.deepEqual(consentLayout.backgroundLayers, ["radial-gradient", "radial-gradient", "linear-gradient", "linear-gradient"]);
    assert.equal(consentLayout.cardRadius, "22px");
    assert.equal(consentLayout.cardBorder, "1px solid rgba(255, 255, 255, 0.08)");
    assert.ok(Math.abs(consentLayout.cardCenterX - consentLayout.viewportCenterX) < 1, `Card is horizontally centered at ${width}px`);
    if (width === 1440) {
      assert.equal(consentLayout.cardWidth, 1080);
      assert.ok(Math.abs(consentLayout.cardCenterY - 500) < 1, "Desktop card is vertically centered");
    }
    if (width > 900) {
      assert.equal(consentLayout.stacked, false, `Split card keeps two columns at ${width}px`);
      assert.ok(Math.abs(consentLayout.leftWidth - consentLayout.rightWidth) < 2, `Split card columns stay equal at ${width}px`);
      assert.ok(consentLayout.dividerVisible, `Vertical divider is visible at ${width}px`);
      assert.ok(Math.abs(consentLayout.dividerWidth - 1) < 1, `Divider is 1px at ${width}px`);
      assert.ok(consentLayout.leftWidth > 0 && consentLayout.rightWidth > 0, `Both panels render at ${width}px`);
    } else {
      assert.equal(consentLayout.stacked, true, `Split card stacks at ${width}px`);
      assert.equal(consentLayout.dividerVisible, false, `Divider is removed when stacked at ${width}px`);
      assert.ok(consentLayout.formAbove, `Form comes first when stacked at ${width}px`);
      assert.ok(consentLayout.cardHeight > 0, `Stacked card has height at ${width}px`);
    }
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await delay(100);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".atlasiq-ribbon-wrapper")).animationName'), "none");
  await checkAccountButtons();
  // Global reduced-motion styles set a duration even when no properties transition.
  assert.ok(await evaluate('Array.from(document.querySelectorAll(".atlasiq-auth-viewport button")).every(button => getComputedStyle(button).transitionProperty === "none")'));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  const initialAuthTheme = await evaluate("document.documentElement.dataset.theme");
  const authColors = [
    [".atlasiq-heading-section h1"], [".atlasiq-heading-section p"], [".atlasiq-field-label"],
    [".atlasiq-text-input[name=email]"], [".atlasiq-text-input[name=email]", "placeholder"],
    [".atlasiq-text-input[name=email]", "borderTopColor", 1.5],
    [".atlasiq-primary-btn"], [".account-switch"], [".account-link"], [".account-footer a"], [".atlasiq-hero-headline"],
  ];
  await assertContrast(authColors, "Account contrast in initial theme");
  if (initialAuthTheme !== "dark") {
    await evaluate('document.querySelector(".theme-toggle-pill-btn").click()');
    await until('document.documentElement.dataset.theme === "dark"');
  }
  await delay(200);
  const darkFieldContrast = await evaluate(`(() => {
    const style = getComputedStyle(document.querySelector('.atlasiq-text-input[name="email"]'));
    const rgb = value => value.match(/[\\d.]+/g).slice(0, 3).map(Number);
    const luminance = ([r, g, b]) => [r, g, b].map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const foreground = luminance(rgb(style.color));
    const background = luminance(rgb(style.backgroundColor));
    return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05);
  })()`);
  assert.ok(darkFieldContrast >= 4.5, `Dark-theme field contrast ${darkFieldContrast.toFixed(2)}:1`);
  if (initialAuthTheme === "dark") {
    await evaluate('document.querySelector(".theme-toggle-pill-btn").click()');
    await until('document.documentElement.dataset.theme === "light"');
  }
  await delay(250);
  await assertContrast(authColors, "Account contrast after switching theme");
  if (initialAuthTheme !== "dark") {
    await evaluate('document.querySelector(".theme-toggle-pill-btn").click()');
    await until(`document.documentElement.dataset.theme === ${JSON.stringify(initialAuthTheme)}`);
  }
  await screenshot("sign-in-desktop");
  await evaluate('document.querySelector(".atlasiq-forgot-link").click()');
  await until('document.activeElement.id === "account-title" && document.activeElement.textContent === "Reset your password"');
  assert.ok(await evaluate('Boolean(document.querySelector("#account-email"))'));
  assert.equal(await evaluate('Boolean(document.querySelector("#account-password"))'), false);
  await evaluate(`(() => {
    const form = document.querySelector(".atlasiq-auth-form");
    form.elements.email.value = "reviewer@browser.test";
    form.requestSubmit();
  })()`);
  await until('Boolean(document.querySelector(".atlasiq-error-box"))');
  assert.match(await evaluate('document.querySelector(".atlasiq-error-box").textContent'), /not configured/i);
  await evaluate('document.querySelector(".account-link").click()');
  await until('document.activeElement.id === "account-title" && document.activeElement.textContent === "Sign in to AtlasIQ"');
  await evaluate('document.querySelector(".atlasiq-eye-btn").click()');
  assert.equal(await evaluate('document.querySelector("#account-password").type'), "text");
  await evaluate('document.querySelector(".account-link").click()');
  await until('document.activeElement.id === "account-title" && document.activeElement.textContent === "Create your account"');
  assert.equal(await evaluate('document.querySelector("#account-password").minLength'), 8);
  assert.equal(await evaluate('document.querySelector("#account-password").type'), "password");
  for (const width of [1440, 820, 390, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: false });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector(".atlasiq-primary-btn").getBoundingClientRect().right <= innerWidth'), `Sign-up fits at ${width}px`);
    await checkAccountButtons();
    if (width === 1440) await screenshot("create-account-desktop");
  }
  await screenshot("create-account-mobile");
  await evaluate('document.querySelector(".account-link").click()');
  await until('document.activeElement.id === "account-title" && document.activeElement.textContent === "Sign in to AtlasIQ"');
  await screenshot("sign-in-mobile");
  await evaluate('document.querySelector(".account-link").click()');
  await until('Boolean(document.querySelector(".atlasiq-text-input[name=workspace]"))');
  await evaluate(`(() => {
    const form = document.querySelector(".atlasiq-auth-form");
    form.elements.given_name.value = "Browser";
    form.elements.family_name.value = "Reviewer";
    form.elements.workspace.value = "Browser test workspace";
    form.elements.email.value = "reviewer@browser.test";
    form.elements.password.value = "BrowserTest123!";
    form.elements.privacy_consent.checked = true;
    form.requestSubmit();
  })()`);
  await until('Boolean(document.querySelector(".app-frame"))');
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate('document.querySelector(".profile-menu").click()');
  await until('Boolean(document.querySelector(".atlasiq-auth-form"))');
  await evaluate(`(() => {
    const form = document.querySelector(".atlasiq-auth-form");
    form.elements.email.value = "reviewer@browser.test";
    form.elements.password.value = "InvalidPassword";
    form.elements.privacy_consent.checked = true;
    form.requestSubmit();
  })()`);
  await until('Boolean(document.querySelector(".atlasiq-error-box"))');
  await evaluate(`(() => {
    const form = document.querySelector(".atlasiq-auth-form");
    form.elements.password.value = "BrowserTest123!";
    form.requestSubmit();
  })()`);
  await until('Boolean(document.querySelector(".app-frame"))');
  const { cookies } = await send("Network.getCookies", { urls: [base] });
  const sessionCookie = cookies.find(({ name }) => name === "atlasiq_session");
  assert.ok(sessionCookie?.httpOnly);
  const admin = { cookie: `${sessionCookie.name}=${sessionCookie.value}` };
  console.log("PASS sign-in and sign-up layouts, consent, mode switching, password visibility, error feedback, reduced motion, and live registration and sign-in");
  await session(admin.cookie);
  if (await evaluate('document.documentElement.dataset.theme === "dark"')) await evaluate('document.querySelector(".theme-toggle").click()');
  assert.equal(await evaluate('Boolean(document.querySelector(".overview-rail"))'), false);
  assert.equal(await evaluate('document.querySelectorAll(".admin-command .role-action-card").length'), 3);
  assert.match(await evaluate('document.querySelector(".role-action-badge").textContent'), /^\d+ members?$/);
  assert.ok(await evaluate('[...document.querySelectorAll(".workspace-overview .welcome-actions button")].some(button => button.textContent.includes("Open AI analyst"))'));
  assert.ok(await evaluate('[...document.querySelectorAll(".workspace-overview .welcome-actions button")].some(button => button.textContent.includes("New report"))'));
  assert.match(await evaluate('document.querySelector(".dashboard-empty").textContent'), /No data/);
  assert.equal(await evaluate('Math.round(document.querySelector(".topbar").getBoundingClientRect().height)'), 54);
  assert.equal(await evaluate('document.querySelector(".topbar-search kbd").textContent'), "⌘K");
  assert.equal(await evaluate('document.querySelector(".brand-word").textContent'), "atlasiq");
  assert.ok(await evaluate('Boolean(document.querySelector(".brand-symbol linearGradient"))'));
  for (const width of [1440, 820, 390, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: width < 500 ? 844 : 1000, deviceScaleFactor: 1, mobile: false });
    await delay(100);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), `Empty Overview has no horizontal overflow at ${width}px`);
    if (width === 390) await screenshot("admin-empty-390");
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await screenshot("admin-empty");
  const data = await request("/api/datasets/upload", { filename: "browser-check.csv", content: "id,category,revenue,order_date\n1,Research,100,2026-01-01\n2,Services,200,2026-02-01\n3,Research,150,2026-03-01\n" }, admin.cookie);
  const uploadFixture = path.join(artifacts, "filelist-check.csv");
  writeFileSync(uploadFixture, "order_id,amount\nA-1,12\nA-2,18\n");
  await evaluate('[...document.querySelectorAll("button")].find(node => node.textContent.includes("Data catalog")).click()');
  await until('location.hash === "#catalog"');
  const uploadDocument = await send("DOM.getDocument");
  const fileInput = await send("DOM.querySelector", { nodeId: uploadDocument.root.nodeId, selector: 'input[type="file"]' });
  assert.ok(fileInput.nodeId, "Data catalog upload input is present");
  await send("DOM.setFileInputFiles", { files: [uploadFixture], nodeId: fileInput.nodeId });
  await until('Boolean(document.querySelector(".upload-review-modal .upload-overview"))');
  assert.match(await evaluate('document.querySelector(".upload-review-modal").textContent'), /2 rows/);
  assert.match(await evaluate('document.querySelector(".upload-overview").textContent'), /Suggested measures: amount/);
  await screenshot("upload-overview-preview");
  await evaluate('document.querySelector(".upload-review-modal .modal-header button").click()');
  await until('!document.querySelector(".upload-review-modal")');
  console.log("PASS catalog upload preserves selected FileList through policy fetch and renders deterministic overview");
  await request("/api/reports/generate", { dataset_id: data.json.dataset.id }, admin.cookie);
  await session(admin.cookie);
  await evaluate('document.querySelector("[aria-label=\'Collapse sidebar\']").click()');
  await until('document.querySelector(".app-frame").dataset.sidebarCollapsed === "true"');
  await evaluate('document.querySelector("[aria-label=\'Expand sidebar\']").click()');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", modifiers: 2 });
  await until('document.activeElement?.getAttribute("aria-label") === "Filter workspace views"');
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "k", code: "KeyK", modifiers: 2 });
  await send("Input.insertText", { text: "audit" });
  await until('Boolean(document.querySelector(".search-field button"))');
  await evaluate('document.querySelector(".search-field button").click()');
  await until('document.activeElement?.getAttribute("aria-label") === "Filter workspace views" && document.activeElement.value === ""');
  await send("Input.insertText", { text: "audit" });
  await until('document.querySelector(".palette-results button")?.textContent === "Audit trail"');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await until('!document.querySelector(".command-palette") && location.hash === "#audit"');
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate('document.querySelector(".mobile-menu").click()');
  await until('document.querySelector(".main-shell").inert && document.activeElement.matches(".drawer-close")');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", modifiers: 8, windowsVirtualKeyCode: 9 });
  await until('document.activeElement.matches(".profile-menu")');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until('!document.querySelector(".main-shell").inert && document.activeElement.matches(".mobile-menu")');
  await until('getComputedStyle(document.querySelector(".mobile-backdrop")).visibility === "hidden"');
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await evaluate('document.querySelector(".mobile-menu").click()');
  try {
    await until('document.activeElement.matches(".drawer-close")');
  } catch (error) {
    const state = await evaluate(`(() => {
      const close = document.querySelector(".drawer-close");
      const focus = document.activeElement.tagName + "." + document.activeElement.className;
      close.focus();
      return {
      width: innerWidth,
      mobile: matchMedia("(max-width: 700px)").matches,
      open: document.querySelector(".app-frame").dataset.navigationOpen,
      focus, manualFocus: document.activeElement === close,
      rect: close.getBoundingClientRect().toJSON(),
      inert: Boolean(close.closest("[inert]")),
      visibility: getComputedStyle(close).visibility
      };
    })()`);
    throw new Error(`Reduced-motion drawer focus failed (${JSON.stringify(state)})`, { cause: error });
  }
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".sidebar")).transitionProperty'), "none");
  await evaluate('document.querySelector(".drawer-close").click()');
  await until('document.activeElement.matches(".mobile-menu")');
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  console.log("PASS mobile drawer focus containment, Escape, and focus restoration");
  console.log("PASS collapsible sidebar and keyboard command palette");
  const roles = { admin: admin.cookie };
  for (const role of ["analyst", "stakeholder"]) {
    const invitation = await request("/api/admin/invitations", { email: `${role}@browser.test`, role }, admin.cookie);
    roles[role] = (await request("/api/auth/invitations/accept", { token: invitation.json.invitation.token, name: `Browser ${role}`, password: "BrowserTest123!" })).cookie;
  }
  for (const [role, cookie] of Object.entries(roles)) {
    await session(cookie);
    await until('Boolean(document.querySelector(".executive-dashboard"))');
    assert.equal(await evaluate('document.querySelector(".executive-dashboard").dataset.role'), role);
    assert.equal(await evaluate('Boolean(document.querySelector(".executive-admin"))'), role === "admin");
    assert.equal(await evaluate('document.querySelector(".app-frame").dataset.role'), role);
    assert.equal(await evaluate('document.querySelector(".portal-context").dataset.portalRole'), role);
    assert.match(await evaluate('document.querySelector(".portal-context").textContent.toUpperCase()'), new RegExp(`${role.toUpperCase()} PORTAL`));
    const expected = { admin: ["Overview", "Team & access", "Audit trail"], analyst: ["Overview", "Data catalog", "Query studio"], stakeholder: ["Overview", "Shared reports", "Ask AtlasIQ"] }[role];
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('nav[aria-label="Workspace navigation"] button')].map(node => node.textContent)`), expected);
    for (const width of [1440, 820, 390, 320]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
      await delay(100);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), `${role}: overflow at ${width}: ${await evaluate('JSON.stringify([...document.querySelectorAll("body *")].filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(node => ({ class: node.className, right: node.getBoundingClientRect().right })))')}`);
      assert.equal(await evaluate('getComputedStyle(document.querySelector(".theme-icons")).display'), "grid", `Theme icon visible at ${width}`);
      if (width === 390 || width === 1440) await screenshot(`${role}-${width}`);
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await session(cookie, "reports");
    await evaluate('[...document.querySelectorAll("button")].find(node => node.textContent.includes("Read brief")).click()');
    await until('Boolean(document.querySelector(".report-card.is-expanded"))');
    assert.ok(await evaluate('document.querySelector(".report-reading pre").textContent.length > 0'));
    const routeBeforeSkip = await evaluate("location.hash");
    await evaluate('document.querySelector(".skip-link").click()');
    assert.equal(await evaluate("location.hash"), routeBeforeSkip);
    assert.equal(await evaluate("document.activeElement.id"), "workspace-content");
    await screenshot(`${role}-report`);
    if (role === "stakeholder") {
      await evaluate('[...document.querySelectorAll(\'nav[aria-label="Workspace navigation"] button\')].find(node => node.textContent === "Ask AtlasIQ").click()');
      await until('Boolean(document.querySelector(".assistant-page .message-compose"))');
      await evaluate('document.querySelector(".assistant-consent input").click(); document.querySelector(".message-compose input").focus()');
      await send("Input.insertText", { text: "What is the data health?" });
      await evaluate('document.querySelector(".message-compose").requestSubmit()');
      await until('Boolean(document.querySelector(".assistant-sources"))');
      assert.match(await evaluate('document.querySelector(".assistant-sources summary").textContent'), /Sources and evidence/);
      await screenshot("stakeholder-assistant-sources");
    }
    console.log(`PASS ${role}: primary navigation, 1440/820/390/320 layouts, report expansion`);
  }
  const reportingFixture = await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const originalFetch = window.fetch;
    window.fetch = async (url, init) => {
      if (url === "/api/auth/me") {
        const response = await originalFetch(url, init);
        if (!response.ok) return response;
        const body = await response.json();
        return Response.json({ ...body, user: { ...body.user, postgres_assistant: true } });
      }
      if (url !== "/api/assistant") return originalFetch(url, init);
      if (init.method !== "POST") return Response.json({ schema: "reporting", tables: ["orders"] });
      window.reportingRequest = JSON.parse(init.body);
      return Response.json({
        executiveSummary: "Review the order counts.", roleUsed: "scientist", assumptions: [], caveats: [],
        findings: [], nextSteps: [], pythonSnippets: [],
        sqlQueries: [{ title: "Orders per team", sql: "SELECT team, COUNT(*) AS total FROM reporting.orders GROUP BY team", status: "verified" }],
        chartSpecs: [{ type: "bar", title: "Orders by team", xKey: "team", seriesKeys: ["total"], seriesLabels: ["Orders"], rows: [{ team: "North", total: 12 }], status: "ready" }],
        diagnostics: { schema: "reporting", table: "orders", queryRowLimit: 100 },
      });
    };
  ` });
  await session(admin.cookie, "assistant");
  const selectReporting = (label, value) => evaluate(`(() => {
    const field = Array.from(document.querySelectorAll(".assistant-reporting-controls label"))
      .find(node => node.firstChild.textContent === ${JSON.stringify(label)}).querySelector("select");
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await until('Boolean(document.querySelector(".assistant-reporting-controls select"))');
  await selectReporting("Source", "postgres");
  await until('Array.from(document.querySelectorAll(".assistant-reporting-controls option")).some(node => node.value === "orders")');
  await selectReporting("Assistant role", "scientist");
  await selectReporting("Reporting table", "orders");
  await evaluate('document.querySelector(".assistant-reporting-controls input").focus()');
  await send("Input.insertText", { text: "team" });
  await evaluate('document.querySelectorAll(".assistant-reporting-controls input")[1].focus()');
  await send("Input.insertText", { text: "North" });
  await evaluate('document.querySelector(".assistant-consent input").click(); document.querySelector(".message-compose input").focus()');
  await send("Input.insertText", { text: "Review the order counts" });
  await evaluate('document.querySelector(".message-compose").requestSubmit()');
  await until('Boolean(document.querySelector(".assistant-figure svg"))');
  assert.deepEqual(await evaluate("window.reportingRequest"), {
    question: "Review the order counts", role: "scientist", table: "orders", activeFilters: [{ column: "team", value: "North" }],
  });
  assert.match(await evaluate('document.querySelector(".assistant-artifacts pre").textContent'), /SELECT team/);
  assert.match(await evaluate('document.querySelector(".assistant-table tbody").textContent'), /North12/);
  for (const width of [1440, 390, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await until('document.documentElement.scrollWidth <= window.innerWidth');
    if (width !== 320) await screenshot(`postgres-assistant-${width}`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.removeScriptToEvaluateOnNewDocument", reportingFixture);
  console.log("PASS PostgreSQL assistant role, table, filter, query and responsive chart (API fixture)");
  await session(admin.cookie);
  await evaluate('[...document.querySelectorAll("button")].find(node => node.textContent.includes("Data catalog")).click()');
  await until('Boolean(document.querySelector(\'button[aria-label="Inspect browser-check.csv"]\'))');
  await evaluate('document.querySelector(\'button[aria-label="Inspect browser-check.csv"]\').click()');
  await until('Boolean(document.querySelector(".analysis-mode-switch"))');
  await until('Boolean(document.querySelector(".analysis-recommendations li button"))');
  assert.ok(await evaluate('document.querySelectorAll(".analysis-why").length > 0'));
  await evaluate('document.querySelector(".analysis-recommendations li button").click()');
  await evaluate('document.querySelectorAll(".analysis-mode-switch button")[1].click()');
  await until('[...document.querySelectorAll(".analysis-panel h3")].some(node => node.textContent === "Analyst chart builder")');
  await evaluate('[...document.querySelectorAll(".analysis-panel")].find(panel => panel.querySelector("h3")?.textContent === "Analyst chart builder").querySelector("button").click()');
  await until('[...document.querySelectorAll(".analysis-panel h3")].some(node => node.textContent === "SUM revenue by category")');
  await evaluate('[...document.querySelectorAll(".analysis-panel button")].find(node => node.textContent === "Pin to Final Report").click()');
  await evaluate('[...document.querySelectorAll(".analysis-panel button")].find(node => node.textContent.includes("Final Report (2)")).click()');
  await until('Boolean(document.querySelector(".analysis-final-report"))');
  assert.ok(await evaluate('[...document.querySelectorAll(".analysis-final-report .analysis-panel h3")].some(node => node.textContent === "SUM revenue by category")'));
  assert.equal(await evaluate('document.querySelectorAll(".analysis-final-report .analysis-panel").length'), 2);
  await evaluate('document.querySelectorAll(".analysis-mode-switch button")[2].click()');
  assert.equal(await evaluate('document.querySelector(".analysis-mode-switch button[aria-pressed=true]").textContent'), "Hybrid (AI + Manual Overrides)");
  await evaluate('document.querySelectorAll(".analysis-mode-switch button")[0].click()');
  await evaluate('document.querySelectorAll(".analysis-mode-switch button")[1].click()');
  assert.equal(await evaluate('document.querySelectorAll(".analysis-final-report .analysis-panel").length'), 2);
  console.log("PASS analytics mode switching, custom chart calculation, pinning and final report state");
  await session(admin.cookie);
  await until('Boolean(document.querySelector(".executive-dashboard"))');
  assert.equal(await evaluate('document.querySelectorAll(".executive-kpi").length'), 4);
  assert.ok(await evaluate('[...document.querySelectorAll(".executive-export button")].some(node => node.textContent === "CSV")'));
  assert.ok(await evaluate('Boolean(document.querySelector("[aria-label=\\"Data quality alert threshold\\"]"))'));
  const globalFilter = await evaluate('document.querySelector("[aria-label=\\"Filter executive dashboard categories\\"]") !== null');
  assert.equal(globalFilter, true);
  await evaluate('document.querySelector(".content-area").scrollTop = document.querySelector(".content-area").scrollHeight');
  await until('Boolean(document.querySelector(".role-visual-grid"))');
  const workspaceColors = [
    [".main-nav button.active"], [".sidebar .profile-meta small"], [".topbar-search-path b"],
    [".metric-card .metric-value"], [".metric-card .metric-note"], [".workspace-overview .welcome-actions .button"],
    [".executive-controls select"], [".executive-search input", "placeholder"],
    [".executive-controls select", "borderTopColor", 3],
  ];
  await assertContrast(workspaceColors, "Workspace contrast in light mode");
  await evaluate('document.querySelector(".theme-toggle").click()');
  await until('document.documentElement.dataset.theme === "dark"');
  await delay(250);
  await assertContrast(workspaceColors, "Workspace contrast in dark mode");
  await evaluate('document.querySelector(".theme-toggle").click()');
  await until('document.documentElement.dataset.theme === "light"');
  await until('Boolean(document.querySelector(".role-visual-grid .recharts-bar-rectangle path"))');
  assert.ok(await evaluate(`(() => {
    const fill = document.querySelector(".role-visual-grid .recharts-bar-rectangle path")?.getAttribute("fill");
    return fill?.startsWith("url(#atlasiq-primary-vertical)") && Boolean(document.getElementById("atlasiq-primary-vertical"));
  })()`), "Source-health bars reference the shared gradient");
  assert.ok(await evaluate('document.querySelector(".metric-grid").compareDocumentPosition(document.querySelector(".role-visual-grid")) & Node.DOCUMENT_POSITION_FOLLOWING'), "Overview metrics precede visualizations in reading order");
  await evaluate('document.querySelector(".content-area").scrollTop = 500');
  await delay(120);
  assert.equal(await evaluate('Boolean(document.querySelector(".overview-rail"))'), false);
  const overviewWidths = await evaluate('JSON.stringify([document.querySelector(".overview-columns").getBoundingClientRect().width, document.querySelector(".overview-primary").getBoundingClientRect().width])');
  assert.ok(Math.abs(JSON.parse(overviewWidths)[0] - JSON.parse(overviewWidths)[1]) < 1, "The Overview content uses the full available width");
  await evaluate('document.querySelector(".content-area").scrollTop = 0');
  console.log("PASS overview KPI reading order and full-width desktop content");
  await send("Page.navigate", { url: `${base}/?scroll-check=${++sequence}#profile` });
  await until('Boolean(document.querySelector(".profile-layout")) && location.hash === "#profile"');
  if (await evaluate('document.documentElement.dataset.theme !== "dark"')) await evaluate('document.querySelector(".theme-toggle").click()');
  await until('document.documentElement.dataset.theme === "dark"');
  assert.ok(await evaluate('document.documentElement.scrollHeight <= document.documentElement.clientHeight + 1'), "The browser viewport remains locked");
  assert.equal(await evaluate('getComputedStyle(document.documentElement).overflow'), "hidden");
  assert.equal(await evaluate('getComputedStyle(document.body).overflow'), "hidden");
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#root")).overflow'), "hidden");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".content-area")).overflowY'), "auto");
  assert.ok(await evaluate('document.querySelector(".content-area").scrollHeight > document.querySelector(".content-area").clientHeight'), "Long workspace content scrolls inside its pane");
  assert.ok(await evaluate('getComputedStyle(document.body).backgroundAttachment.split(",").every(value => value.trim() === "fixed")'), "Dark workspace backdrop stays fixed");
  const shellBeforeScroll = await evaluate('JSON.stringify([".app-frame", ".sidebar", ".topbar"].map(selector => { const rect = document.querySelector(selector).getBoundingClientRect(); return [selector, rect.top, rect.left, rect.width, rect.height]; }))');
  await evaluate('document.querySelector(".content-area").scrollTop = document.querySelector(".content-area").scrollHeight');
  await delay(100);
  assert.ok(await evaluate('document.querySelector(".content-area").scrollTop > 0'), "The content pane scrolls independently");
  assert.equal(await evaluate('document.documentElement.scrollTop'), 0, "The page itself does not scroll");
  assert.equal(await evaluate('JSON.stringify([".app-frame", ".sidebar", ".topbar"].map(selector => { const rect = document.querySelector(selector).getBoundingClientRect(); return [selector, rect.top, rect.left, rect.width, rect.height]; }))'), shellBeforeScroll, "The shell, sidebar, and header remain fixed while the content scrolls");
  for (const width of [820, 390]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await delay(100);
    assert.ok(await evaluate('document.documentElement.scrollHeight <= document.documentElement.clientHeight + 1'), `The browser viewport stays locked at ${width}px`);
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".content-area")).overflowY'), "auto", `The content pane remains scrollable at ${width}px`);
    assert.ok(await evaluate('document.querySelector(".content-area").scrollHeight > document.querySelector(".content-area").clientHeight'), `Long content remains inside the pane at ${width}px`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate('document.querySelector(".theme-toggle").click()');
  await until('document.documentElement.dataset.theme === "light"');
  assert.ok(await evaluate('getComputedStyle(document.body).backgroundAttachment === "fixed"'), "Light workspace backdrop stays fixed");
  console.log("PASS fixed viewport and backdrop, independent content scrolling at desktop and mobile sizes");
  await session(admin.cookie);
  await send("Network.emulateNetworkConditions", { offline: false, latency: 500, downloadThroughput: -1, uploadThroughput: -1 });
  await send("Page.reload");
  await until('Boolean(document.querySelector(".loading-workspace"))');
  await until('Boolean(document.querySelector(".role-command-center")) && !document.querySelector(".loading-workspace")');
  await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send("Network.setBlockedURLs", { urls: ["*/api/insights/role-view*"] });
  await send("Page.reload");
  await until('Boolean(document.querySelector(".global-error"))');
  await send("Network.setBlockedURLs", { urls: [] });
  await session(admin.cookie);
  await evaluate('[...document.querySelectorAll("nav button")].find(node => node.textContent.includes("Team & access")).click()');
  await until('Boolean([...document.querySelectorAll("button")].find(node => node.textContent.includes("Invite teammate")))');
  await evaluate('[...document.querySelectorAll("button")].find(node => node.textContent.includes("Invite teammate")).click()');
  await until('Boolean(document.querySelector("[role=dialog]"))');
  assert.ok(await evaluate('document.querySelector("[role=dialog]").getBoundingClientRect().height > 0'), "Dialogs remain visible inside the fixed app shell");
  assert.ok(await evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)'));
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", modifiers: 8 });
  assert.ok(await evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)'));
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await until('!document.querySelector("[role=dialog]")');
  assert.match(await evaluate('document.activeElement.textContent'), /Invite teammate/);
  await evaluate('document.querySelector(".theme-toggle").click()');
  await until('document.documentElement.dataset.theme === "dark"');
  await screenshot("admin-dark");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector(".role-summary-card")).animationDuration) <= .01'));
  assert.equal(exceptions.length, 0, JSON.stringify(exceptions));
  console.log(`PASS loading/error states, dialog focus/Tab/Escape/restore, dark theme, reduced motion, no uncaught browser exceptions. Screenshots: ${artifacts}`);
} finally {
  socket?.close();
  for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error("Browser test ended")); }
  chrome.kill(); api.kill();
}
