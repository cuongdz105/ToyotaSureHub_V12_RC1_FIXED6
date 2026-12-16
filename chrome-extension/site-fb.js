// ==========================================================
// ĐIỀN FORM FACEBOOK MARKETPLACE (xe) — facebook.com/marketplace/create/vehicle
// ==========================================================
// Bơm bằng chrome.scripting.executeScript (world MAIN) → PHẢI tự chứa mọi thứ.
//
// Dò ngày 15/12/2026 (giao diện tiếng Việt):
//   - Ô chọn là <label role=combobox> "Loại xe", "Năm", "Kiểu thân xe",
//     "Tình trạng xe", "Loại nhiên liệu", "Hộp số" → bấm, chọn [role=option]
//   - Giá: chỉ để số đầu tiên của giá (650 triệu → 6) theo cách ông đăng tay
//   - Ô chữ nằm trong <label>: "Vị trí", "Hãng", "Mẫu xe", "Số dặm đã đi",
//     "Giá", "Mô tả" (textarea) → React: phải đặt value bằng setter gốc
//   - Ảnh: input[type=file][accept^=image]
//   - Nút "Tiếp" → trang chọn nơi niêm yết → "Đăng"
// Facebook đổi giao diện thường xuyên: sửa chữ trong LABELS là chính.
// ==========================================================

export async function fillFbMarketplace(data, images, opts = {}) {
  const LABELS = {
    vehicleType: "Loại xe",
    year: "Năm",
    make: "Hãng",
    model: "Mẫu xe",
    mileage: "Số dặm đã đi",
    price: "Giá",
    body: "Kiểu thân xe",
    condition: "Tình trạng xe",
    fuel: "Loại nhiên liệu",
    gearbox: "Hộp số",
    description: "Mô tả",
    location: "Vị trí",
    next: /^(tiếp|next)$/i,
    post: /^(đăng|post|publish)$/i,
  };

  const steps = [];
  const step = (m) => steps.push(`${new Date().toLocaleTimeString("vi-VN")} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (ok, code, reason, extra = {}) => {
    step(ok ? "✅ Xong" : `❌ ${reason}`);
    return { ok, code, reason: reason || "", steps, url: location.href, ...extra };
  };
  const norm = (t) =>
    String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
  const vis = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden";
  };

  if (/login|checkpoint/i.test(location.href) || !document.querySelector('label[role="combobox"], input[type="file"]')) {
    return done(false, "login", "Facebook chưa đăng nhập hoặc không mở được trang đăng xe Marketplace.");
  }

  const labelFor = (name) =>
    [...document.querySelectorAll("label")].filter(vis).find((l) => norm(l.innerText).startsWith(norm(name)));

  const setValue = (el, value) => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, String(value));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const options = () => [...document.querySelectorAll('[role="option"]')].filter(vis);

  const bestOption = (items, wants) => {
    for (const want of wants.map(norm).filter(Boolean)) {
      const exact = items.find((o) => norm(o.innerText) === want);
      if (exact) return exact;
      const part = items.find((o) => norm(o.innerText).includes(want) || want.includes(norm(o.innerText)));
      if (part) return part;
    }
    return null;
  };

  const missing = [];
  const choose = async (labelName, wants, { required = true } = {}) => {
    const label = labelFor(labelName);
    if (!label) { if (required) missing.push(labelName); return false; }
    label.click();
    let items = [];
    for (let i = 0; i < 20 && !items.length; i += 1) { await sleep(250); items = options(); }
    let hit = bestOption(items, wants);
    // Danh sách dài (Năm) chỉ hiện 1 phần → cuộn dần xuống để tìm
    for (let i = 0; i < 25 && !hit && items.length; i += 1) {
      const last = items[items.length - 1];
      let box = last.parentElement;
      while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 2) box = box.parentElement;
      if (box && box !== document.body) box.scrollTop += Math.max(200, box.clientHeight - 40);
      else last.scrollIntoView({ block: "start" });
      await sleep(350);
      items = options();
      hit = bestOption(items, wants);
    }
    if (!hit) {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      step(`⚠️ ${labelName}: không thấy "${wants[0]}" (có: ${items.slice(0, 8).map((o) => o.innerText.trim()).join(", ")})`);
      if (required) missing.push(`${labelName} "${wants[0]}"`);
      await sleep(400);
      return false;
    }
    hit.click();
    await sleep(700);
    step(`${labelName}: ${hit.innerText.trim()}`);
    return true;
  };

  const typeInto = async (labelName, value, { pickOption = false, required = true } = {}) => {
    const label = labelFor(labelName);
    const input = label?.querySelector("input, textarea");
    if (!input) { if (required) missing.push(labelName); return false; }
    setValue(input, value);
    await sleep(600);
    if (pickOption) {
      await sleep(900);
      const hit = bestOption(options(), [String(value)]);
      if (hit) { hit.click(); await sleep(600); }
    }
    step(`${labelName}: ${value}`);
    return true;
  };

  // ---------- Đổi chữ sang chữ của Facebook ----------
  const bodyN = norm(data.body);
  const bodyWants =
    bodyN.includes("sedan") ? ["Sedan"] :
    bodyN.includes("suv") || bodyN.includes("crossover") ? ["SUV", "Xe thể thao đa dụng"] :
    bodyN.includes("hatch") ? ["Hatchback", "Xe hatchback"] :
    bodyN.includes("truck") || bodyN.includes("pickup") ? ["Xe bán tải", "Xe tải", "Truck"] :
    bodyN.includes("van") ? ["Minivan", "Xe tải nhỏ", "Van"] :
    bodyN.includes("coupe") ? ["Coupe", "Xe coupe"] :
    bodyN.includes("wagon") ? ["Wagon", "Xe wagon"] : ["Khác", "Other"];
  const fuelN = norm(data.fuel);
  const fuelWants =
    fuelN.includes("dau") || fuelN.includes("diesel") ? ["Dầu diesel", "Diesel"] :
    fuelN.includes("hybrid") ? ["Hybrid", "Xăng lai điện"] :
    fuelN.includes("dien") ? ["Điện", "Electric"] : ["Xăng", "Gasoline"];
  const gearWants = norm(data.gearbox).includes("tay") ? ["Hộp số sàn", "Số sàn", "Manual"] : ["Hộp số tự động", "Tự động", "Automatic"];

  // ---------- 1. Ảnh trước (Facebook cần thời gian tải) ----------
  try {
    const input = [...document.querySelectorAll('input[type="file"]')].find((i) => /image/.test(i.accept || ""));
    if (!input) return done(false, "no_upload", "Không thấy ô thêm ảnh.");
    const files = images.map((img, index) => {
      const bin = atob(img.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return new File([bytes], `xe-${index + 1}.jpg`, { type: img.type || "image/jpeg" });
    });
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    step(`Đưa ${files.length} ảnh vào Marketplace`);
    await sleep(3000);
  } catch (error) {
    return done(false, "upload", "Lỗi thêm ảnh: " + error.message);
  }

  // ---------- 2. Thông số ----------
  try {
    await choose(LABELS.vehicleType, ["Xe hơi/Xe tải", "Ô tô/xe tải", "Car/Truck"]);
    await sleep(800);
    const locLabel = labelFor(LABELS.location);
    const locInput = locLabel?.querySelector("input");
    if (locInput && !locInput.value.trim()) await typeInto(LABELS.location, data.location || "Hà Nội", { pickOption: true, required: false });
    await choose(LABELS.year, [String(data.year || "")]);
    await typeInto(LABELS.make, data.brand || "Toyota", { pickOption: true });
    await typeInto(LABELS.model, String(data.model || "").slice(0, 60));
    await typeInto(LABELS.mileage, data.km || 0);
    // Ông dặn: giá Marketplace chỉ để số đầu tiên (650 triệu → 6 đ) để khách nhắn hỏi giá
    const firstDigit = String(Math.round(Number(data.price) || 0)).replace(/^0+/, "").charAt(0) || "1";
    await typeInto(LABELS.price, firstDigit);
    await choose(LABELS.body, bodyWants, { required: false });
    const clearTitle = [...document.querySelectorAll('input[type="checkbox"]')].find((c) => /quyền sở hữu rõ ràng|clean title/i.test(c.closest("label")?.innerText || c.getAttribute("aria-label") || ""));
    if (clearTitle && !clearTitle.checked) clearTitle.click();
    // Ông dặn: đi từ 50.000 km trở xuống → "Xuất sắc", còn lại → "Tốt"
    const conditionWants = Number(data.km) > 0 && Number(data.km) <= 50000 ? ["Xuất sắc", "Excellent"] : ["Tốt", "Good"];
    await choose(LABELS.condition, conditionWants, { required: false });
    await choose(LABELS.fuel, fuelWants, { required: false });
    await choose(LABELS.gearbox, gearWants, { required: false });
    const desc = [data.description, data.km ? `ODO: ${Number(data.km).toLocaleString("vi-VN")} km` : ""].filter(Boolean).join("\n\n");
    await typeInto(LABELS.description, desc);
  } catch (error) {
    return done(false, "fill", "Lỗi khi điền form: " + error.message);
  }
  if (!data.price) missing.push("Giá");
  if (missing.length) return done(false, "missing", "Thiếu/không khớp: " + missing.join(", "));

  // ---------- 3. Chờ nút "Tiếp" sáng (ảnh tải xong) ----------
  const findBtn = (re) =>
    [...document.querySelectorAll('[role="button"], button')].filter(vis).find((b) => re.test((b.getAttribute("aria-label") || b.innerText || "").trim()));
  let next = null;
  const start = Date.now();
  while (Date.now() - start < 3 * 60 * 1000) {
    next = findBtn(LABELS.next);
    if (next && next.getAttribute("aria-disabled") !== "true") break;
    await sleep(1500);
  }
  if (!next || next.getAttribute("aria-disabled") === "true") {
    return done(false, "not_ready", 'Nút "Tiếp" vẫn mờ sau 3 phút — còn ô bắt buộc chưa điền hoặc ảnh chưa tải xong.');
  }
  step('Form đủ, nút "Tiếp" đã sáng');

  if (opts.mode !== "auto") {
    next.scrollIntoView({ block: "center" });
    return done(true, "review", "", { submitted: false });
  }
  next.click();
  step('Bấm "Tiếp"');
  await sleep(4000);
  let post = null;
  for (let i = 0; i < 20; i += 1) {
    post = findBtn(LABELS.post);
    if (post && post.getAttribute("aria-disabled") !== "true") break;
    await sleep(1000);
  }
  if (!post) return done(false, "no_submit", 'Không thấy nút "Đăng".');
  post.click();
  step('Bấm "Đăng"');
  return done(true, "submitted", "", { submitted: true });
}

export function readFbMarketResult() {
  const onForm = /marketplace\/create/i.test(location.href);
  const link = [...document.querySelectorAll('a[href*="/marketplace/item/"]')].map((a) => a.href)[0] || "";
  return { hasForm: onForm, link, url: location.href, alertText: "" };
}
