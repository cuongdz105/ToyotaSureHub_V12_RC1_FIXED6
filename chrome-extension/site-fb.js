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
//   - Nút "Tiếp" → trang "Niêm yết ở những nơi khác" (tick tối đa 20 nhóm) → "Đăng"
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

  if (document.visibilityState !== "visible" || !document.hasFocus()) {
    steps.push(`⚠️ Cửa sổ Facebook đang bị che/ẩn (${document.visibilityState}, focus=${document.hasFocus()}) — menu chọn có thể không mở`);
  }
  const stepPhase = opts.phase || "all";
  if (/login|checkpoint/i.test(location.href) || (stepPhase !== "post" && stepPhase !== "finish" && !document.querySelector('label[role="combobox"], input[type="file"]'))) {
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

  const optText = (o) => (o.textContent || "").replace(/\s+/g, " ").trim();
  const listboxes = () => [...document.querySelectorAll('[role="listbox"], [role="menu"]')].filter(vis);
  // Chỉ lấy lựa chọn của menu vừa mở (Facebook hay để menu cũ chồng lên nhau)
  let currentMenu = null;
  const options = () => {
    const scope = currentMenu && currentMenu.isConnected && vis(currentMenu) ? currentMenu : document;
    return [...scope.querySelectorAll('[role="option"], [role="menuitemradio"], [role="menuitem"]')].filter((o) => vis(o) && optText(o));
  };

  const bestOption = (items, wants) => {
    for (const want of wants.map(norm).filter(Boolean)) {
      const exact = items.find((o) => norm(optText(o)) === want);
      if (exact) return exact;
      const part = items.find((o) => {
        const t = norm(optText(o));
        return t && (t.includes(want) || (want.length > 3 && want.includes(t)));
      });
      if (part) return part;
    }
    return null;
  };

  const closeMenus = async () => {
    for (let i = 0; i < 3 && listboxes().length; i += 1) {
      const target = document.activeElement || document.body;
      for (const type of ["keydown", "keyup"]) target.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      await sleep(250);
      if (listboxes().length) {
        const header = [...document.querySelectorAll("span, h1, h2")].find((el) => vis(el) && /^(xe cần bán|vehicle for sale)$/i.test(optText(el)));
        (header || document.body).click();
        await sleep(250);
      }
    }
  };

  const missing = [];
  // Chọn theo CHỮ hiện trên màn hình: bấm ô → tìm phần tử MỚI hiện ra có đúng chữ
  // cần chọn (vd "2019") → bấm vào nó. Không phụ thuộc Facebook đặt role gì.
  const leaves = () => [...document.querySelectorAll("body *")].filter((e) => !e.children.length && vis(e) && optText(e));
  const choose = async (labelName, wants, { required = true } = {}) => {
    await closeMenus();
    const label = labelFor(labelName);
    if (!label) { if (required) missing.push(labelName); return false; }
    const before = new Set(leaves());
    const fresh = () => leaves().filter((e) => !before.has(e) && !label.contains(e));
    // Menu Facebook mở CHẬM (đã thấy trễ vài giây) và các lựa chọn có sẵn nhưng ẩn
    // → bấm ô rồi chờ tới 6 giây cho lựa chọn hiện ra; chưa hiện thì bấm kiểu chuột thật
    label.click();
    for (let i = 0; i < 24 && !fresh().length; i += 1) {
      await sleep(250);
      if (i === 8 && !fresh().length) {
        for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
          label.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
      }
    }
    await sleep(300);
    const findHit = () => {
      const items = fresh();
      for (const want of wants.map(norm).filter(Boolean)) {
        const exact = items.find((e) => norm(optText(e)) === want);
        if (exact) return exact;
      }
      for (const want of wants.map(norm).filter(Boolean)) {
        const part = items.find((e) => { const t = norm(optText(e)); return t.length > 1 && (t.includes(want) || (want.length > 3 && want.includes(t))); });
        if (part) return part;
      }
      return null;
    };
    let hit = findHit();
    // Danh sách dài (Năm): cuộn khung chứa danh sách mới hiện từ trên xuống, 1 lượt
    if (!hit) {
      const first = fresh()[0];
      let box = first ? first.parentElement : null;
      while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 2) box = box.parentElement;
      if (box && box !== document.body) {
        box.scrollTop = 0;
        await sleep(300);
        hit = findHit();
        for (let i = 0; i < 60 && !hit; i += 1) {
          const top = box.scrollTop;
          box.scrollTop = top + Math.max(80, Math.floor(box.clientHeight * 0.5));
          await sleep(250);
          hit = findHit();
          if (box.scrollTop === top) break;
        }
      }
    }
    // Dự phòng 1: phần tử có aria-label đúng chữ cần chọn
    if (!hit) {
      const want = String(wants[0]);
      hit = [...document.querySelectorAll("[aria-label]")].find((e) => vis(e) && !label.contains(e) && (e.getAttribute("aria-label") || "").trim() === want) || null;
      if (hit) step(`${labelName}: tìm thấy theo aria-label`);
    }
    // Dự phòng 2: gõ phím chữ cần chọn rồi Enter (menu Facebook có tìm theo phím gõ)
    if (!hit) {
      const target = document.activeElement || label;
      for (const ch of String(wants[0])) {
        for (const type of ["keydown", "keypress", "keyup"]) target.dispatchEvent(new KeyboardEvent(type, { key: ch, code: /\d/.test(ch) ? "Digit" + ch : "Key" + ch.toUpperCase(), bubbles: true }));
        await sleep(80);
      }
      await sleep(400);
      for (const type of ["keydown", "keyup"]) (document.activeElement || target).dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
      await sleep(800);
      if (norm(label.innerText).includes(norm(wants[0]))) {
        step(`${labelName}: ${wants[0]} (chọn bằng gõ phím)`);
        await closeMenus();
        return true;
      }
    }
    if (!hit) {
      const sample = fresh().slice(0, 12).map(optText).join(", ");
      step(`⚠️ ${labelName}: không thấy "${wants[0]}" (đang hiện: ${sample || "không có gì mới"})`);
      // Ghi cấu trúc thật quanh chữ cần chọn để con dò lỗi
      const leaf = [...document.querySelectorAll("body *")].find((e) => !e.children.length && optText(e) === String(wants[0]));
      const chain = [];
      for (let n = leaf, i = 0; n && i < 7; n = n.parentElement, i += 1) chain.push(`${n.tagName.toLowerCase()}[${n.getAttribute("role") || "-"}|vis=${vis(n) ? 1 : 0}|h=${n.clientHeight}/${n.scrollHeight}]`);
      step(`DÒ: "${wants[0]}" ${leaf ? chain.join(" < ") : "không có trên trang"} · ô sau khi chọn: "${optText(label).slice(0, 40)}"`);
      if (required) missing.push(`${labelName} "${wants[0]}"`);
      await closeMenus();
      return false;
    }
    const target = hit.closest('[role="option"], [role="menuitemradio"], [role="menuitem"], [role="radio"], [tabindex]') || hit;
    target.scrollIntoView({ block: "center" });
    await sleep(200);
    target.click();
    await sleep(800);
    // Kiểm tra ô đã nhận chưa; chưa thì bấm thẳng vào chữ và các tầng bao ngoài
    if (!norm(label.innerText).includes(norm(optText(hit)))) {
      for (let n = hit, i = 0; n && i < 5 && !norm(label.innerText).includes(norm(optText(hit))); n = n.parentElement, i += 1) {
        for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) n.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        await sleep(500);
      }
    }
    if (!norm(label.innerText).includes(norm(optText(hit)))) step(`⚠️ ${labelName}: đã bấm "${optText(hit)}" nhưng ô chưa nhận (thẻ ${target.tagName.toLowerCase()}[${target.getAttribute("role") || "-"}])`);
    step(`${labelName}: ${optText(hit)}`);
    await closeMenus();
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
      currentMenu = listboxes().pop() || null;
      const hit = bestOption(options(), [String(value)]);
      if (hit) { hit.click(); await sleep(600); }
      await closeMenus();
      currentMenu = null;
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
    bodyN.includes("coupe") ? ["Ô tô 2 cửa", "Coupe"] :
    bodyN.includes("wagon") ? ["Wagon", "Xe wagon"] : ["Khác", "Other"];
  const fuelN = norm(data.fuel);
  const fuelWants =
    fuelN.includes("dau") || fuelN.includes("diesel") ? ["Diesel", "Dầu diesel"] :
    fuelN.includes("hybrid") ? ["Lai", "Hybrid"] :
    fuelN.includes("dien") ? ["Chạy thuần động cơ điện", "Điện"] : ["Xăng", "Gasoline"];
  const gearWants = norm(data.gearbox).includes("tay") ? ["Hộp số sàn", "Số sàn", "Manual"] : ["Hộp số tự động", "Tự động", "Automatic"];

  // Các bước (tiện ích chạy lần lượt, xen giữa là bấm chuột thật cho các ô chọn,
  // vì Facebook bỏ qua cú bấm giả và chỉ hiện ô "Số dặm" SAU KHI đã chọn Năm):
  //   "images" : thêm ảnh + vị trí → trả về ô chọn Loại xe, Năm
  //   "text"   : Hãng, Mẫu xe, Số dặm, Giá, giấy tờ, Mô tả → trả về ô chọn còn lại
  //   "finish" : chờ nút Tiếp, tick nhóm, đăng/dừng
  //   "all"    : làm hết bằng cú bấm giả (cách cũ)
  const phase = opts.phase || "all";
  const combos = [];
  const pickCombo = async (labelName, wants, o = {}) => {
    if (phase !== "all") { combos.push({ label: labelName, wants }); return true; }
    return choose(labelName, wants, o);
  };

  if (phase === "all" || phase === "images") {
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
    try {
      if (!/xe hơi|ô tô|car/i.test(labelFor(LABELS.vehicleType)?.innerText || "")) await pickCombo(LABELS.vehicleType, ["Xe hơi/Xe tải", "Ô tô/xe tải", "Car/Truck"]);
      await sleep(800);
      const locInput = labelFor(LABELS.location)?.querySelector("input");
      if (locInput && !locInput.value.trim()) await typeInto(LABELS.location, data.location || "Hà Nội", { pickOption: true, required: false });
      await pickCombo(LABELS.year, [String(data.year || "")]);
    } catch (error) {
      return done(false, "fill", "Lỗi khi điền form: " + error.message);
    }
    if (phase === "images") return done(true, "images", "", { combos });
  }

  if (phase === "all" || phase === "text") {
    try {
      await typeInto(LABELS.make, data.brand || "Toyota", { pickOption: true });
      await typeInto(LABELS.model, String(data.model || "").slice(0, 60));
      await typeInto(LABELS.mileage, data.km || 0);
      // Ông dặn: giá Marketplace chỉ để số đầu tiên (650 triệu → 6 đ) để khách nhắn hỏi giá
      const firstDigit = String(Math.round(Number(data.price) || 0)).replace(/^0+/, "").charAt(0) || "1";
      await typeInto(LABELS.price, firstDigit);
      await pickCombo(LABELS.body, bodyWants, { required: false });
      const clearTitle = [...document.querySelectorAll('input[type="checkbox"]')].find((c) => /quyền sở hữu rõ ràng|clean title/i.test(c.closest("label")?.innerText || c.getAttribute("aria-label") || ""));
      if (clearTitle && !clearTitle.checked) clearTitle.click();
      // Ông dặn: đi từ 50.000 km trở xuống → "Xuất sắc", còn lại → "Tốt"
      const conditionWants = Number(data.km) > 0 && Number(data.km) <= 50000 ? ["Xuất sắc", "Excellent"] : ["Tốt", "Good"];
      await pickCombo(LABELS.condition, conditionWants, { required: false });
      await pickCombo(LABELS.fuel, fuelWants, { required: false });
      await pickCombo(LABELS.gearbox, gearWants, { required: false });
      const desc = [data.description, data.km ? `ODO: ${Number(data.km).toLocaleString("vi-VN")} km` : ""].filter(Boolean).join("\n\n");
      await typeInto(LABELS.description, desc);
    } catch (error) {
      return done(false, "fill", "Lỗi khi điền form: " + error.message);
    }
    if (!data.price) missing.push("Giá");
    if (missing.length) return done(false, "missing", "Thiếu/không khớp: " + missing.join(", "));
    if (phase === "text") return done(true, "text", "", { combos });
  }

  if (phase === "all" || phase === "finish") {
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

  next.click();
  step('Bấm "Tiếp"');
  await sleep(4000);

  // ---------- 4. "Niêm yết ở những nơi khác" ----------
  // Chờ danh sách nhóm hiện ra. Việc tick nhóm do tiện ích bấm chuột thật
  // (fbNextGroup bên dưới) vì Facebook bỏ qua cú bấm giả.
  for (let i = 0; i < 20; i += 1) {
    // chữ "51,2K thành viên · Công khai" nằm chung thẻ với biểu tượng → xét chữ riêng của thẻ
    if ([...document.querySelectorAll("body *")].some((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && /thành viên/i.test(n.textContent)))) break;
    await sleep(500);
  }
  if (phase === "finish") return done(true, "groups", "");
  }

  if (phase === "all" || phase === "post") {
  const findBtn = (re) =>
    [...document.querySelectorAll('[role="button"], button')].filter(vis).find((b) => re.test((b.getAttribute("aria-label") || b.innerText || "").trim()));
  if (opts.mode !== "auto") {
    const postBtn = findBtn(LABELS.post);
    postBtn?.scrollIntoView({ block: "center" });
    return done(true, "review", "", { submitted: false });
  }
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
  return done(false, "phase", "Bước không hợp lệ: " + phase);
}

export function readFbMarketResult() {
  const onForm = /marketplace\/create/i.test(location.href);
  const link = [...document.querySelectorAll('a[href*="/marketplace/item/"]')].map((a) => a.href)[0] || "";
  return { hasForm: onForm, link, url: location.href, alertText: "" };
}


// ---------- Dùng cho bấm chuột "thật" (chrome.debugger) ----------
// Trả về toạ độ ô chọn trên màn hình + chữ đang hiện trong ô
export function fbLabelInfo(labelName) {
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const label = [...document.querySelectorAll("label")].filter(vis).find((l) => norm(l.innerText).startsWith(norm(labelName)));
  if (!label) return null;
  label.scrollIntoView({ block: "center" });
  const r = label.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: label.innerText.replace(/\s+/g, " ").trim() };
}

// Tìm lựa chọn đang HIỆN có chữ khớp → toạ độ; không thấy thì cuộn danh sách 1 nấc
export function fbFindOption(wants, reset) {
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight; };
  const opts = [...document.querySelectorAll('[role="option"], [role="menuitemradio"], [role="menuitem"]')].filter(vis);
  const textOf = (o) => (o.textContent || "").replace(/\s+/g, " ").trim();
  let hit = null;
  for (const w of wants.map(norm)) { hit = opts.find((o) => norm(textOf(o)) === w); if (hit) break; }
  if (!hit) for (const w of wants.map(norm)) { hit = opts.find((o) => { const t = norm(textOf(o)); return t && (t.includes(w) || (w.length > 3 && w.includes(t))); }); if (hit) break; }
  if (hit) {
    hit.scrollIntoView({ block: "nearest" });
    const r = hit.getBoundingClientRect();
    return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: textOf(hit), count: opts.length };
  }
  if (!opts.length) return { found: false, open: false, count: 0 };
  let box = opts[0].parentElement;
  while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 2) box = box.parentElement;
  if (!box || box === document.body) return { found: false, open: true, canScroll: false, count: opts.length, sample: opts.slice(0, 8).map(textOf).join(", ") };
  if (reset) { box.scrollTop = 0; return { found: false, open: true, canScroll: true, count: opts.length }; }
  const top = box.scrollTop;
  box.scrollTop = top + Math.max(80, Math.floor(box.clientHeight * 0.6));
  return { found: false, open: true, canScroll: box.scrollTop !== top, count: opts.length, sample: opts.slice(0, 8).map(textOf).join(", ") };
}


// Tìm nhóm tiếp theo cần tick ở trang "Niêm yết ở những nơi khác" → toạ độ ô tick.
// Ưu tiên nhóm có tên dòng xe. Không còn nhóm nào trên màn hình thì cuộn danh sách.
export function fbNextGroup(modelKey, doneNames) {
  // (chạy bên trong trang nên phải tự chứa, không gọi hàm ngoài)
  const fbGroupRows = () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
    const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
    const isMember = (e) => /thành viên/i.test(own(e));
    const memberEls = [...document.querySelectorAll("body *")].filter((e) => vis(e) && isMember(e));
    const rows = [];
    for (const el of memberEls) {
      let row = el;
      while (row.parentElement && row.parentElement !== document.body) {
        const p = row.parentElement;
        if ([...p.querySelectorAll("*")].filter(isMember).length > 1) break;
        row = p;
      }
      const lines = (row.innerText || "").split("\n").map((x) => x.trim()).filter(Boolean);
      const name = lines.find((l) => !/thành viên/i.test(l)) || lines[0] || "";
      const box = row.querySelector('[aria-checked], input[type="checkbox"], [role="checkbox"]');
      const checked = Boolean(box && (box.getAttribute("aria-checked") === "true" || box.checked === true));
      rows.push({ name, checked, row, box, readable: Boolean(box) });
    }
    return rows;
  };
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const rows = fbGroupRows();
  const done = new Set(doneNames || []);
  const ticked = rows.filter((r) => r.checked).map((r) => r.name);
  const todo = rows.filter((r) => !r.checked && r.name && !done.has(r.name));
  todo.sort((a, b) => Number(norm(b.name).includes(modelKey)) - Number(norm(a.name).includes(modelKey)));
  if (todo.length) {
    const t = todo[0];
    t.row.scrollIntoView({ block: "center" });
    const useBox = t.box && vis(t.box);
    const r = (useBox ? t.box : t.row).getBoundingClientRect();
    return { found: true, name: t.name, x: Math.round(useBox ? r.left + r.width / 2 : r.right - 22), y: Math.round(r.top + r.height / 2), ticked, total: rows.length, how: useBox ? "ô tick" : "mép phải dòng" };
  }
  const last = rows[rows.length - 1]?.row;
  let box = last ? last.parentElement : null;
  while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 2) box = box.parentElement;
  if (!box || box === document.body) return { found: false, scrolled: false, ticked, total: rows.length };
  const top = box.scrollTop;
  box.scrollTop = top + box.clientHeight;
  return { found: false, scrolled: box.scrollTop !== top, ticked, total: rows.length };
}

export function fbGroupChecked(name) {
  // (chạy bên trong trang nên phải tự chứa, không gọi hàm ngoài)
  const fbGroupRows = () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
    const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
    const isMember = (e) => /thành viên/i.test(own(e));
    const memberEls = [...document.querySelectorAll("body *")].filter((e) => vis(e) && isMember(e));
    const rows = [];
    for (const el of memberEls) {
      let row = el;
      while (row.parentElement && row.parentElement !== document.body) {
        const p = row.parentElement;
        if ([...p.querySelectorAll("*")].filter(isMember).length > 1) break;
        row = p;
      }
      const lines = (row.innerText || "").split("\n").map((x) => x.trim()).filter(Boolean);
      const name = lines.find((l) => !/thành viên/i.test(l)) || lines[0] || "";
      const box = row.querySelector('[aria-checked], input[type="checkbox"], [role="checkbox"]');
      const checked = Boolean(box && (box.getAttribute("aria-checked") === "true" || box.checked === true));
      rows.push({ name, checked, row, box, readable: Boolean(box) });
    }
    return rows;
  };
  const row = fbGroupRows().find((r) => r.name === name);
  if (!row || !row.readable) return null;
  return row.checked;
}
