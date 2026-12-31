// ==========================================================
// 🌐 ĐĂNG WEB RAO VẶT — Bonbanh, oto.com.vn, Facebook Marketplace
// ==========================================================
// Chạy độc lập với phần đăng Facebook (không cần đúng nick FB):
//   1. Lấy job pending trong bảng site_listings
//   2. Mở trang đăng tin, điền form + tải ảnh
//   3. mode review → dừng, báo ông bấm "Đăng tin"; tiện ích canh tab,
//      thấy trang chuyển sau khi bấm thì tự báo "Đã đăng" về app
//      mode auto   → tự bấm "Đăng tin" rồi đọc kết quả
// Chỉ bật ở hồ sơ Chrome đã đăng nhập Bonbanh (Cài đặt → 🌐 Web rao vặt).
// ==========================================================

import { rest, getSession } from "./supabase.js";
import { fillBonbanh, readBonbanhResult, markSoldBonbanh } from "./site-bonbanh.js";
import { fillOto, readOtoResult, markSoldOto, openOtoUnpaidTab, payOtoUnpaid } from "./site-oto.js";
import { fillFbMarketplace, readFbMarketResult, fbLabelInfo, fbFindOption, fbNextGroup, fbGroupChecked } from "./site-fb.js";

const SITES = {
  bonbanh: {
    label: "Bonbanh",
    url: "https://bonbanh.com/dang-tin-ban-xe",
    manageUrl: "https://bonbanh.com/my-bonbanh",
    markSold: markSoldBonbanh,
    formRe: /bonbanh\.com\/dang-tin-ban-xe/i,
    maxImages: 10,
    fill: fillBonbanh,
    read: readBonbanhResult,
  },
  otocomvn: {
    label: "oto.com.vn",
    url: "https://oto.com.vn/dang-tin-ban-xe",
    manageUrl: "https://oto.com.vn/member/quan-ly-tin-rao",
    markSold: markSoldOto,
    formRe: /oto\.com\.vn\/dang-tin-ban-xe/i,
    maxImages: 20,
    fill: fillOto,
    read: readOtoResult,
  },
  fb_marketplace: {
    label: "FB Marketplace",
    url: "https://www.facebook.com/marketplace/create/vehicle",
    manageUrl: "https://www.facebook.com/marketplace/you/selling",
    formRe: /facebook\.com\/marketplace\/create/i,
    maxImages: 20,
    fill: fillFbMarketplace,
    read: readFbMarketResult,
  },
};

// Quá 5 phút chưa xong → coi như bị kẹt (ông dặn: làm chuẩn chỉ mất ~1 phút)
const STUCK_MIN = 5;
const WATCH_KEY = "siteWatch"; // { [tabId]: { jobId, site, windowId, submittedAt } }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function log(message, level = "info") {
  const { logs = [] } = await chrome.storage.local.get("logs");
  logs.unshift({ at: new Date().toISOString(), level, message });
  await chrome.storage.local.set({ logs: logs.slice(0, 80) });
  console[level === "error" ? "error" : "log"]("[TSH Web]", message);
}

function notify(title, message) {
  try {
    chrome.notifications.create({ type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 2 });
  } catch { /* bỏ qua */ }
}

const withLog = (job, message) => [...(job.logs || []), { at: new Date().toISOString(), message }];

async function patchJob(job, patch, message) {
  const body = { ...patch, updated_at: new Date().toISOString() };
  if (message) body.logs = withLog(job, message);
  const rows = await rest("PATCH", `site_listings?id=eq.${job.id}`, body);
  return rows?.[0] || { ...job, ...body };
}

async function getWatch() {
  const { [WATCH_KEY]: watch = {} } = await chrome.storage.local.get(WATCH_KEY);
  return watch;
}
async function setWatch(watch) {
  await chrome.storage.local.set({ [WATCH_KEY]: watch });
}

export function enabledSites(settings) {
  if (!settings.siteEnabled) return [];
  return Object.keys(SITES).filter((key) => settings[`site_${key}`] !== false);
}

// ---------------- Ảnh ----------------

async function fetchImages(urls, max) {
  const result = [];
  for (const [index, url] of urls.slice(0, max).entries()) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Không tải được ảnh ${index + 1} (${res.status})`);
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    result.push({ b64: btoa(binary), type: blob.type || "image/jpeg" });
  }
  return result;
}

async function imageUrlsOf(job) {
  const saved = (job.payload?.imageUrls || []).filter((u) => /^https?:\/\//.test(u || ""));
  if (saved.length) return saved;
  const rows = await rest("GET", `car_images?select=public_url&car_id=eq.${job.car_id}&order=sort_order.asc`);
  return (rows || []).map((r) => r.public_url).filter(Boolean);
}

// ---------------- Mở tab ----------------

async function openPage(url, focused) {
  const win = await chrome.windows.create({ url, focused, type: "normal", width: 1280, height: 950 });
  const tabId = win.tabs[0].id;
  await waitComplete(tabId, 45000);
  await sleep(2500);
  return { windowId: win.id, tabId };
}

function waitComplete(tabId, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }
    function listener(id, info) {
      if (id === tabId && info.status === "complete") done();
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function runIn(tabId, func, args) {
  const [first] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args });
  return first?.result;
}

// ---------------- Vòng kiểm tra ----------------

let manualRun = false;

export async function siteTick(settings, { manual = false } = {}) {
  manualRun = manual;
  const sites = enabledSites(settings);
  if (!sites.length) return { ok: false, reason: "Chưa bật đăng web rao vặt ở Chrome này." };
  if (!(await getSession())) return { ok: false, reason: "Tiện ích chưa đăng nhập ToyotaSureHub." };

  const { state = {} } = await chrome.storage.local.get("state");
  if (state.siteBusySince && Date.now() - state.siteBusySince < STUCK_MIN * 60000) return { ok: false, reason: "Đang điền 1 tin web khác." };

  const hour = new Date().getHours();
  if (!manual && (hour < settings.activeFrom || hour >= settings.activeTo)) return { ok: false, reason: "Ngoài giờ hoạt động." };

  await recoverStuck();

  const rows = await rest(
    "GET",
    `site_listings?select=*&status=eq.pending&site=in.(${sites.join(",")})&order=created_at.asc&limit=3`
  );
  for (const row of rows || []) {
    const claimed = await rest("PATCH", `site_listings?id=eq.${row.id}&status=eq.pending`, {
      status: "processing",
      attempts: (Number(row.attempts) || 0) + 1,
      updated_at: new Date().toISOString(),
      logs: withLog(row, "🤖 Tiện ích Chrome nhận tin"),
    });
    if (!Array.isArray(claimed) || !claimed.length) continue;

    await setBusy(Date.now());
    try {
      return await runJob(claimed[0]);
    } finally {
      await setBusy(null);
    }
  }
  return { ok: false, reason: "Không có tin web nào đang chờ." };
}

async function setBusy(value) {
  const { state = {} } = await chrome.storage.local.get("state");
  await chrome.storage.local.set({ state: { ...state, siteBusySince: value } });
}

async function recoverStuck() {
  const cutoff = new Date(Date.now() - STUCK_MIN * 60000).toISOString();
  const rows = await rest("GET", `site_listings?select=*&status=eq.processing&updated_at=lt.${encodeURIComponent(cutoff)}&limit=10`);
  for (const row of rows || []) {
    await patchJob(row, { status: "manual_ready", error_reason: "Tiện ích bị gián đoạn khi đang điền form." }, "⚠️ Bị gián đoạn — ông kiểm tra xem tin đã lên chưa");
  }
}

async function runJob(job) {
  const site = SITES[job.site];
  if ((job.action || "post") === "mark_sold") return runMarkSold(job, site);
  if (job.action === "update_price") return runUpdatePrice(job, site);
  const label = `${site.label} · ${job.payload?.model || ""} ${job.payload?.year || ""}`;
  await log(`🌐 Bắt đầu điền tin ${label}`);

  let opened = null;
  let result;
  try {
    const images = await fetchImages(await imageUrlsOf(job), site.maxImages);
    if (!images.length) throw Object.assign(new Error("Xe chưa có ảnh."), { code: "no_image" });
    // Ông bấm "Lấy tin web ngay" → mở cửa sổ ra trước mặt cho ông xem
    // Facebook chỉ mở menu chọn (Năm, Kiểu thân xe...) khi cửa sổ ĐANG HIỆN trên màn hình
    // (cửa sổ nằm sau bị Chrome cho "ngủ" → menu không hiện) → luôn mở FB ra trước mặt
    const needFront = manualRun || job.site === "fb_marketplace";
    opened = await openPage(site.url, needFront);
    if (needFront) await chrome.windows.update(opened.windowId, { focused: true, state: "normal" }).catch(() => {});
    await log(`🌐 Đã mở cửa sổ ${site.label}, đang điền…`);
    result = job.site === "fb_marketplace"
      ? await runFbFlow(opened.tabId, job, images)
      : await runIn(opened.tabId, site.fill, [job.payload || {}, images, { mode: job.mode }]);
    if (!result) result = { ok: false, code: "script", reason: "Script không trả kết quả.", steps: [] };
  } catch (error) {
    result = { ok: false, code: error.code || "extension", reason: error.message, steps: [] };
  }
  const steps = (result.steps || []).slice(-25);

  if (!result.ok) {
    await patchJob(job, { status: "failed", error_reason: result.reason, payload: { ...job.payload, lastSteps: steps } }, `❌ ${result.reason}`);
    await log(`❌ ${label}: ${result.reason}`, "error");
    notify(result.code === "quota" ? `⛔ Hết tin đăng ${site.label}` : `ToyotaSureHub: lỗi đăng ${site.label}`, result.reason);
    // Lỗi đăng nhập / thiếu ô thì giữ cửa sổ cho ông xem; lỗi khác cũng giữ
    return { ok: false, reason: result.reason };
  }

  // Canh tab: ông bấm Đăng tin (review) hoặc tiện ích vừa bấm (auto)
  const watch = await getWatch();
  watch[opened.tabId] = { jobId: job.id, site: job.site, windowId: opened.windowId, submittedAt: result.submitted ? Date.now() : null };
  await setWatch(watch);

  if (result.submitted) {
    await patchJob(job, { payload: { ...job.payload, lastSteps: steps } }, '🚀 Tiện ích đã bấm "Đăng tin", đang chờ kết quả');
    await log(`🚀 ${label}: đã bấm Đăng tin`);
    // onUpdated (bên dưới) sẽ đọc kết quả khi trang tải xong
    return { ok: true, reason: `Đã bấm Đăng tin ${site.label}.` };
  }

  await patchJob(job, { status: "review", error_reason: "", payload: { ...job.payload, lastSteps: steps } }, `👀 Đã điền xong form + ảnh${result.note ? ` (${result.note})` : ""} — chờ ông xem và bấm ${job.site === "otocomvn" ? "Thanh toán" : "Đăng tin"}`);
  await chrome.windows.update(opened.windowId, { state: "normal", focused: true, drawAttention: true }).catch(() => {});
  notify(`Tin ${site.label} đã điền xong`, `${label}: ông mở cửa sổ ${site.label}, kiểm tra rồi bấm "Đăng tin".`);
  await log(`👀 ${label}: đã điền xong, chờ ông bấm Đăng tin`);
  return { ok: true, reason: `Đã điền xong tin ${site.label}, chờ ông bấm Đăng tin.` };
}

// ---------------- Facebook Marketplace: bấm chuột "thật" ----------------
// Facebook bỏ qua cú bấm do script tạo ra ở các ô chọn (Năm, Kiểu thân xe...),
// nên tiện ích dùng chrome.debugger bấm như chuột thật. Lúc đó Chrome hiện dải
// vàng "…đang gỡ lỗi trình duyệt này" vài giây — bình thường, xong sẽ tự tắt.

const nowTag = () => new Date().toLocaleTimeString("vi-VN");
const normText = (t) =>
  String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

async function realClick(tabId, x, y) {
  const target = { tabId };
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await sleep(60);
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

async function realEscape(tabId) {
  const target = { tabId };
  const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
  await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", { type: "keyDown", ...key }).catch(() => {});
  await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", { type: "keyUp", ...key }).catch(() => {});
}

async function fbRealChoose(tabId, label, wants) {
  const valueOf = (info) => normText(info?.text || "").replace(normText(label), "").trim();
  const isWanted = (value) => wants.some((w) => value === normText(w));
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const info = await runIn(tabId, fbLabelInfo, [label]);
    if (!info) return { ok: false, reason: `không thấy ô "${label}"` };
    if (isWanted(valueOf(info))) return { ok: true, text: `${info.text.replace(label, "").trim()} (có sẵn)` };
    await sleep(400);
    await realClick(tabId, info.x, info.y);
    await sleep(1000);
    let res = await runIn(tabId, fbFindOption, [wants, true]);
    for (let i = 0; i < 60 && !res?.found; i += 1) {
      if (!res?.open && i > 8) break;
      if (res?.open && res.canScroll === false) break;
      await sleep(250);
      res = await runIn(tabId, fbFindOption, [wants, false]);
    }
    if (res?.found) {
      await sleep(250);
      await realClick(tabId, res.x, res.y);
      await sleep(900);
      const after = await runIn(tabId, fbLabelInfo, [label]);
      if (isWanted(valueOf(after))) return { ok: true, text: res.text };
    }
    await realEscape(tabId);
    await sleep(500);
    if (attempt === 1) return { ok: false, reason: res?.open ? `menu mở nhưng không có "${wants[0]}" (có: ${res.sample || "?"})` : "menu không mở" };
  }
  return { ok: false, reason: "không chọn được" };
}

async function runFbFlow(tabId, job, images) {
  const payload = job.payload || {};
  const steps = [];
  const target = { tabId };
  const chooseAll = async (combos, requiredRe) => {
    const missing = [];
    try {
      await chrome.debugger.attach(target, "1.3");
    } catch (error) {
      if (!/already attached/i.test(error.message)) return [`Không bật được bấm chuột thật: ${error.message}`];
    }
    try {
      await chrome.windows.update((await chrome.tabs.get(tabId)).windowId, { focused: true }).catch(() => {});
      for (const combo of combos || []) {
        const r = await fbRealChoose(tabId, combo.label, combo.wants);
        steps.push(`${nowTag()} ${combo.label}: ${r.ok ? r.text : "⚠️ " + r.reason}`);
        if (!r.ok && requiredRe.test(combo.label)) missing.push(`${combo.label} "${combo.wants[0]}"`);
      }
    } finally {
      await chrome.debugger.detach(target).catch(() => {});
    }
    return missing;
  };

  // 1) Ảnh + vị trí → chọn Loại xe, Năm bằng chuột thật
  const a = await runIn(tabId, fillFbMarketplace, [payload, images, { mode: job.mode, phase: "images" }]);
  steps.push(...((a && a.steps) || []));
  if (!a?.ok) return { ...(a || { ok: false, reason: "Script không trả kết quả." }), steps };
  let missing = await chooseAll(a.combos, /^(Năm|Loại xe)$/);
  if (missing.length) return { ok: false, code: "missing", reason: "Thiếu/không khớp: " + missing.join(", "), steps };
  await sleep(1200);

  // 2) Hãng, Mẫu xe, Số dặm, Giá, Mô tả → chọn Kiểu thân xe, Tình trạng, Nhiên liệu, Hộp số
  const b = await runIn(tabId, fillFbMarketplace, [payload, [], { mode: job.mode, phase: "text" }]);
  steps.push(...((b && b.steps) || []));
  if (!b?.ok) return { ...(b || { ok: false, reason: "Script không trả kết quả." }), steps };
  missing = await chooseAll(b.combos, /^$/);
  await sleep(800);

  // 3) Tiếp → chờ danh sách nhóm
  const fin = await runIn(tabId, fillFbMarketplace, [payload, [], { mode: job.mode, phase: "finish" }]);
  steps.push(...((fin && fin.steps) || []));
  if (!fin?.ok) return { ...(fin || { ok: false, reason: "Script không trả kết quả." }), steps };

  // 4) Tick tối đa 20 nhóm bằng chuột thật (ưu tiên nhóm có tên dòng xe)
  const modelKey = normText(payload.model).split(" ").filter((w) => w.length > 2).pop() || "";
  const wanted = Number(payload.fbGroupLimit) || 20;
  const doneNames = [];
  const tickedNames = [];
  try {
    await chrome.debugger.attach(target, "1.3").catch((e) => { if (!/already attached/i.test(e.message)) throw e; });
    for (let i = 0; i < 80 && tickedNames.length < wanted; i += 1) {
      const g = await runIn(tabId, fbNextGroup, [modelKey, doneNames]);
      if (!g?.found) {
        if (i === 0) steps.push(`${nowTag()} Trang nhóm: thấy ${g?.total ?? 0} dòng nhóm`);
        if (!g?.scrolled) break;
        await sleep(900);
        continue;
      }
      doneNames.push(g.name);
      await sleep(250);
      await realClick(tabId, g.x, g.y);
      await sleep(500);
      const state = await runIn(tabId, fbGroupChecked, [g.name]);
      // null = không đọc được trạng thái → tin là đã tick (đếm vào)
      if (state !== false) tickedNames.push(g.name);
      if (i === 0) steps.push(`${nowTag()} Nhóm đầu: "${g.name}" bấm ${g.how} → ${state === null ? "không đọc được trạng thái" : state ? "đã tick" : "CHƯA tick"} (thấy ${g.total} nhóm)`);
    }
  } catch (error) {
    steps.push(`${nowTag()} ⚠️ Không tick được nhóm: ${error.message}`);
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
  steps.push(`${nowTag()} Tick ${tickedNames.length} nhóm: ${tickedNames.join(" · ")}`);

  // 5) Dừng chờ ông bấm Đăng / tự bấm Đăng
  const post = await runIn(tabId, fillFbMarketplace, [payload, [], { mode: job.mode, phase: "post" }]);
  const result = { ...(post || { ok: false, reason: "Script không trả kết quả." }), steps: [...steps, ...((post && post.steps) || [])] };
  if (result.ok) result.note = `đã tick ${tickedNames.length} nhóm`;
  return result;
}

// ---------------- Xe đã bán → chuyển tin về Đã bán ----------------
// Chưa có cấu trúc trang "Quản lý tin" của từng web → tạm thời mở trang
// quản lý tin cho ông + báo ông bấm tay. Có dữ liệu thì thay bằng tự bấm.

async function runMarkSold(job, site) {
  const label = `${site.label} · ${job.payload?.model || ""} ${job.payload?.year || ""}`;
  if (site.markSold) {
    let opened = null;
    let result;
    try {
      opened = await openPage(site.manageUrl, false);
      result = await runIn(opened.tabId, site.markSold, [job.payload || {}, { listingUrl: job.listing_url || "" }]);
    } catch (error) {
      result = { ok: false, reason: error.message, steps: [] };
    }
    if (result?.ok) {
      await patchJob(job, { status: "success", error_reason: "" }, `✅ Đã chuyển tin ${site.label}${result.listingId ? ` (mã ${result.listingId})` : ""} về Đã bán`);
      await log(`🔴 ${label}: đã chuyển Đã bán`);
      if (opened) setTimeout(() => chrome.windows.remove(opened.windowId).catch(() => {}), 4000);
      return { ok: true, reason: `Đã chuyển ${site.label} về Đã bán.` };
    }
    // Xe chưa từng đăng qua app, tìm không thấy trên web → coi như không có tin, bỏ qua lặng lẽ
    if (job.payload?.searchOnly && /^Không thấy tin/.test(result?.reason || "")) {
      await patchJob(job, { status: "cancelled", error_reason: "" }, `ℹ️ Không có tin ${site.label} nào của xe này — bỏ qua`);
      if (opened) chrome.windows.remove(opened.windowId).catch(() => {});
      return { ok: true, reason: "Không có tin để ẩn." };
    }
    await patchJob(job, { status: "manual_ready", error_reason: result?.reason || "Không tự chuyển được" }, `⚠️ ${result?.reason || "Không tự chuyển được"} — ông chuyển tay giúp`);
    notify(`Xe đã bán: ông chuyển tay tin ${site.label}`, `${label}: ${result?.reason || ""}`);
    return { ok: false, reason: result?.reason || "" };
  }
  const target = job.listing_url || site.manageUrl;
  await chrome.windows.create({ url: target, focused: false, type: "normal", width: 1280, height: 950 }).catch(() => {});
  await patchJob(job, { status: "manual_ready", error_reason: "" }, `🟠 Đã mở ${site.label} — ông bấm "Đã bán" cho tin này rồi bấm "Đã chuyển Đã bán rồi" trên app`);
  notify(`Xe đã bán: chuyển tin ${site.label}`, `${label}: tiện ích đã mở trang, ông bấm "Đã bán" giúp.`);
  return { ok: true, reason: `Đã mở ${site.label} để ông chuyển Đã bán.` };
}

// ---------------- Đổi giá trên ToyotaSureHub → đổi giá trên web ----------------

async function runUpdatePrice(job, site) {
  const p = job.payload || {};
  const label = `${site.label} · ${p.model || ""} ${p.year || ""}: ${p.oldPrice} → ${p.newPrice} triệu`;
  if (!site.markSold) {
    await patchJob(job, { status: "cancelled" }, `ℹ️ ${site.label} không cần đổi giá`);
    return { ok: true, reason: "" };
  }
  let opened = null;
  let result;
  try {
    opened = await openPage(site.manageUrl, false);
    result = await runIn(opened.tabId, site.markSold, [p, { listingUrl: job.listing_url || "", action: "price" }]);
  } catch (error) {
    result = { ok: false, reason: error.message, steps: [] };
  }
  const steps = (result?.steps || []).slice(-25);
  if (result?.ok) {
    await patchJob(job, { status: "success", error_reason: "", payload: { ...p, lastSteps: steps } }, `✅ Đã đổi giá ${site.label}${result.note ? ` (${result.note})` : ""}: ${p.oldPrice} → ${p.newPrice} triệu`);
    await log(`💰 ${label}`);
    if (opened) setTimeout(() => chrome.windows.remove(opened.windowId).catch(() => {}), 4000);
    return { ok: true, reason: `Đã đổi giá ${site.label}.` };
  }
  if (p.searchOnly && /^Không thấy tin/.test(result?.reason || "")) {
    await patchJob(job, { status: "cancelled", error_reason: "", payload: { ...p, lastSteps: steps } }, `ℹ️ Không có tin ${site.label} nào của xe này — bỏ qua`);
    if (opened) chrome.windows.remove(opened.windowId).catch(() => {});
    return { ok: true, reason: "Không có tin để đổi giá." };
  }
  await patchJob(job, { status: "manual_ready", error_reason: result?.reason || "Không tự đổi giá được", payload: { ...p, lastSteps: steps } }, `⚠️ ${result?.reason || "Không tự đổi giá được"} — ông đổi tay giúp`);
  notify(`Đổi giá: ông đổi tay tin ${site.label}`, `${label}. ${result?.reason || ""}`);
  return { ok: false, reason: result?.reason || "" };
}

// ---------------- oto.com.vn: thanh toán nốt tin "Thiếu phí" ----------------

const payingTabs = new Set(); // tab đang thanh toán → bỏ qua mọi lần trang tải lại

async function openOtoUnpaid(tabId) {
  await chrome.tabs.update(tabId, { url: SITES.otocomvn.manageUrl });
  await waitComplete(tabId, 30000);
  await sleep(2500);
  const tab = await runIn(tabId, openOtoUnpaidTab, []);
  await sleep(6000);
  return tab || { found: false, id: "" };
}

async function finishOto(tabId, job) {
  const p = job.payload || {};
  const label = `oto.com.vn · ${p.model || ""} ${p.year || ""}`;
  job = await patchJob(job, { status: "processing" }, "💳 Đang kiểm tra mục Thiếu phí trên oto.com.vn");
  let steps = [];
  let result;
  let id = "";
  try {
    const tab = await openOtoUnpaid(tabId);
    id = tab.id;
    if (!tab.found) throw new Error('Không thấy mục "Thiếu phí" ở trang Quản lý tin rao.');
    result = await runIn(tabId, payOtoUnpaid, [p, { id }]);
    if (!result) throw new Error("Script thanh toán không trả kết quả.");
    steps = result.steps || [];
    id = result.id || id;
    if (result.ok && result.code === "paid") {
      await sleep(7000);
      const again = await openOtoUnpaid(tabId);
      if (!again.found) throw new Error('Đã bấm Thanh toán nhưng không mở lại được mục "Thiếu phí" để kiểm tra.');
      const check = await runIn(tabId, payOtoUnpaid, [p, { id, check: true }]);
      if (!check?.ok) result = { ok: false, code: "still_unpaid", reason: check?.reason || "Không kiểm tra lại được tin." };
    }
  } catch (error) {
    result = { ok: false, reason: error.message };
  }
  const payload = { ...p, lastSteps: [...(p.lastSteps || []), ...steps].slice(-25) };
  // Giữ mã tin trong link để lúc đổi giá / đã bán tìm đúng tin
  const listing_url = id ? `${SITES.otocomvn.manageUrl}#aidxc${id}` : SITES.otocomvn.manageUrl;
  if (!result.ok) {
    await patchJob(job, { status: "manual_ready", error_reason: result.reason, listing_url, payload }, `⚠️ ${result.reason} — ông vào Quản lý tin rao → Thiếu phí → Thanh toán giúp`);
    await log(`⚠️ ${label}: ${result.reason}`, "error");
    notify(result.code === "quota" ? "⛔ Hết tin đăng oto.com.vn" : "oto.com.vn: tin còn Thiếu phí", `${label}: ${result.reason}`);
    return;
  }
  const how = result.code === "paid" ? `, đã thanh toán bằng ${result.name}` : "";
  await patchJob(job, { status: "success", error_reason: "", listing_url, payload, posted_at: new Date().toISOString() }, `✅ Đã gửi tin lên oto.com.vn${id ? ` (mã ${id})` : ""}${how}`);
  await log(`✅ ${label}: đã gửi tin${how}`);
  notify("Đã đăng tin oto.com.vn", `${label}${how}. Tin thường phải chờ web duyệt mới hiện.`);
}

// ---------------- Canh tab sau khi bấm Đăng tin ----------------
// Đăng ký ở cấp trên cùng (background.js import file này) để service worker
// thức dậy khi tab tải lại.

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  // Trang thường: chờ tải xong; Facebook (SPA) đổi link mà không tải lại → bắt cả info.url
  if (info.status !== "complete" && !info.url) return;
  if (payingTabs.has(tabId)) return;
  if (info.url) await sleep(2500);
  const watch = await getWatch();
  const item = watch[tabId];
  if (!item) return;
  const site = SITES[item.site];
  if (!site) return;

  let read;
  try {
    read = await runIn(tabId, site.read, []);
  } catch {
    return;
  }
  // Trang vẫn còn form: chưa bấm, hoặc bấm mà web báo lỗi → canh tiếp
  if (read?.hasForm && site.formRe.test(read.url || tab.url || "")) {
    if (read.alertText && /het (luot|so )?tin|vuot qua|gioi han/i.test(read.alertText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase())) {
      const job = (await rest("GET", `site_listings?select=*&id=eq.${item.jobId}`))?.[0];
      const reason = `Không đăng được do tài khoản ${site.label} đã hết tin đăng.`;
      if (job) await patchJob(job, { status: "failed", error_reason: reason }, `⛔ ${reason} (${site.label} báo: ${read.alertText})`);
      notify(`⛔ Hết tin đăng ${site.label}`, reason);
      delete watch[tabId];
      await setWatch(watch);
      return;
    }
    if (read.alertText && item.submittedAt) {
      const job = (await rest("GET", `site_listings?select=*&id=eq.${item.jobId}`))?.[0];
      if (job) await patchJob(job, { status: "review", error_reason: read.alertText }, `⚠️ ${site.label} báo: ${read.alertText} — ông sửa trên form rồi bấm Đăng tin lại`);
      notify(`${site.label} chưa nhận tin`, read.alertText);
    }
    return;
  }

  if (payingTabs.has(tabId)) return;
  if (item.site === "otocomvn") payingTabs.add(tabId);
  delete watch[tabId];
  await setWatch(watch);
  const job = (await rest("GET", `site_listings?select=*&id=eq.${item.jobId}`))?.[0];
  if (!job || job.status === "success" || job.status === "cancelled") { payingTabs.delete(tabId); return; }
  if (item.site === "otocomvn") {
    try { await finishOto(tabId, job); } finally { payingTabs.delete(tabId); }
    return;
  }
  await patchJob(
    job,
    { status: "success", error_reason: "", listing_url: read?.link || read?.url || tab.url || "", posted_at: new Date().toISOString() },
    `✅ Đã gửi tin lên ${site.label}${read?.link ? "" : ` (${site.label} duyệt tin xong mới hiện trên web)`}`
  );
  await log(`✅ Đã đăng tin ${site.label}`);
  notify(`Đã đăng tin ${site.label}`, `Tin đã gửi, chờ ${site.label} duyệt.`);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const watch = await getWatch();
  const item = watch[tabId];
  if (!item) return;
  delete watch[tabId];
  await setWatch(watch);
  try {
    const job = (await rest("GET", `site_listings?select=*&id=eq.${item.jobId}`))?.[0];
    if (job && ["review", "processing"].includes(job.status)) {
      await patchJob(job, { status: "manual_ready" }, "⚠️ Cửa sổ bị đóng trước khi đăng — nếu ông đã đăng thì bấm \"Tin đã lên rồi\"");
    }
  } catch { /* bỏ qua */ }
});
