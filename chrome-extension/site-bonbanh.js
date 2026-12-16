// ==========================================================
// ĐIỀN FORM BONBANH — chạy BÊN TRONG tab bonbanh.com/dang-tin-ban-xe
// ==========================================================
// Được chrome.scripting.executeScript bơm vào trang (world MAIN để
// dùng được jQuery của trang), nên PHẢI tự chứa mọi thứ.
//
// Đã thử tay ngày 15/12/2026 trên form thật:
//   - Ô chọn là <select> + plugin "custom-select" vẽ lại → đặt value,
//     bắn change, rồi tự sửa chữ ở nút .custom-select__option--value
//   - Chọn hãng xong danh sách dòng xe mới tải (AJAX) → phải chờ
//   - Ảnh: plupload, đặt file vào input[type=file] đầu tiên (ảnh xe,
//     input thứ 2 là "Ảnh giấy tờ") → web tự tải lên, chờ 100%
//   - Không cần điền tên/SĐT/địa chỉ (lấy từ tài khoản)
// ==========================================================

export async function fillBonbanh(data, images, opts = {}) {
  const steps = [];
  const step = (m) => steps.push(`${new Date().toLocaleTimeString("vi-VN")} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (ok, code, reason, extra = {}) => {
    step(ok ? "✅ Xong" : `❌ ${reason}`);
    return { ok, code, reason: reason || "", steps, url: location.href, ...extra };
  };
  const norm = (t) =>
    String(t || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const $ = window.jQuery;

  // Chờ form hiện (trang tải chậm) tối đa 15 giây
  let form = document.getElementById("frm_postcar");
  for (let i = 0; i < 30 && !form; i += 1) {
    await sleep(500);
    form = document.getElementById("frm_postcar");
  }
  if (!form) {
    const pageInfo = ` [trang: ${location.href} · "${document.title}"]`;
    const loggedIn = /xin chào/i.test(document.body.innerText);
    if (!loggedIn && (/dang-nhap|login/i.test(location.href) || [...document.querySelectorAll("input[type=password]")].some((i) => i.offsetParent !== null))) {
      return done(false, "login", "Chrome này chưa đăng nhập Bonbanh." + pageInfo);
    }
    if (/het (luot|so luong |so )?tin|vuot qua (so|gioi han)|gioi han (so )?tin|khong the dang them|da dang du/.test(norm(document.body.innerText))) {
      return done(false, "quota", "Không đăng được do tài khoản Bonbanh đã hết tin đăng.");
    }
    return done(false, "no_form", "Không thấy form đăng tin Bonbanh." + pageInfo);
  }

  // Bonbanh nhớ "tin đăng chưa hoàn thiện" (lần điền trước chưa bấm Đăng) và hỏi
  // "Tiếp tục" / "Tạo tin mới" → luôn chọn "Tạo tin mới" để không lẫn xe cũ
  const clickNewDraft = async () => {
    for (let i = 0; i < 4; i += 1) {
      const btn = [...document.querySelectorAll("button, a, input[type=button], span, div")]
        .filter((b) => b.offsetParent !== null && !b.children.length)
        .find((b) => /^tạo tin mới$/i.test((b.innerText || b.value || "").trim()));
      if (btn) {
        btn.click();
        step('Bonbanh hỏi tin chưa hoàn thiện → bấm "Tạo tin mới"');
        await sleep(2500);
        return true;
      }
      await sleep(500);
    }
    return false;
  };
  await sleep(2000);
  await clickNewDraft();

  // Kiểm tra còn tin đăng không (My Bonbanh ghi "Tin xe được cấp còn: 11 tin")
  try {
    const html = await (await fetch("/my-bonbanh", { credentials: "include" })).text();
    const text = new DOMParser().parseFromString(html, "text/html").body.textContent.replace(/\s+/g, " ");
    const m = text.match(/được cấp còn:?\s*(\d+)\s*tin/i);
    if (m) {
      step(`Tài khoản còn ${m[1]} tin`);
      if (Number(m[1]) <= 0) return done(false, "quota", "Không đăng được do tài khoản Bonbanh đã hết tin đăng (còn 0 tin).");
    }
  } catch { /* không đọc được thì cứ đăng */ }

  const fire = (el) => {
    if ($) $(el).trigger("change");
    else el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  // Sửa chữ hiển thị của plugin custom-select
  const refreshShow = (el) => {
    const text = el.options[el.selectedIndex]?.text || "";
    let node = el.nextElementSibling;
    for (let i = 0; i < 3 && node; i += 1, node = node.nextElementSibling) {
      const btn = node.querySelector?.(".custom-select__option--value");
      if (btn) { btn.textContent = text; return; }
      const leaf = [...node.querySelectorAll("*"), node].find((x) => !x.children.length && /chọn/i.test(x.textContent));
      if (leaf) { leaf.textContent = text; return; }
    }
  };

  // Tìm option khớp chữ nhất: trùng hẳn > option nằm trong chữ (dài nhất) > chữ nằm trong option
  const bestOption = (el, label, special = []) => {
    const want = norm(label);
    if (!want) return null;
    const opts = [...el.options].filter((o) => o.value !== "");
    for (const [re, target] of special) {
      if (re.test(want)) {
        const hit = opts.find((o) => norm(o.text) === target);
        if (hit) return hit;
      }
    }
    let best = null;
    let score = 0;
    for (const o of opts) {
      const t = norm(o.text);
      let s = 0;
      if (t === want) s = 1000;
      else if (want.includes(t)) s = 100 + t.length;
      else if (t.includes(want)) s = 50 - (t.length - want.length);
      if (s > score) { score = s; best = o; }
    }
    return best;
  };

  const waitOptions = async (id, min = 2, ms = 15000) => {
    const el = document.getElementById(id);
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (el && el.options.length >= min) return el;
      await sleep(250);
    }
    return el;
  };

  const missing = [];
  const choose = async (id, label, { required = false, special = [], name = id, waitMin = 2 } = {}) => {
    if (label === undefined || label === null || label === "") {
      if (required) missing.push(name);
      return;
    }
    const el = await waitOptions(id, waitMin);
    if (!el) { if (required) missing.push(name); return; }
    const hit = bestOption(el, String(label), special);
    if (!hit) {
      step(`⚠️ ${name}: không thấy "${label}" trên Bonbanh`);
      if (required) missing.push(`${name} "${label}"`);
      return;
    }
    el.value = hit.value;
    fire(el);
    await sleep(600);
    refreshShow(el);
    step(`${name}: ${hit.text}`);
  };

  const type = (id, value) => {
    const el = document.getElementById(id);
    if (!el || value === undefined || value === null || value === "") return;
    el.focus();
    el.value = String(value);
    fire(el);
    el.blur();
  };

  // ---------- 1. Thông số ----------
  const fillFields = async () => {
    await choose("make_id", data.brand || "Toyota", { required: true, name: "Hãng" });
    // Dòng xe tải lại sau khi chọn hãng → chờ danh sách mới
    await sleep(1200);
    await choose("model_id", data.model, {
      required: true,
      name: "Tên xe",
      waitMin: 5,
      special: [
        [/prado/, "prado"],
        [/land cruiser|landcruiser/, "land cruiser"],
        [/yaris cross/, "yaris cross"],
        [/corolla cross|^cross$/, "corolla cross"],
        [/altis/, "corolla altis"],
      ],
    });
    await sleep(800);
    const year = Number(data.year) < 1990 ? "Trước 1990" : String(data.year || "");
    await choose("car_year", year, { required: true, name: "Năm SX" });
    type("submodel", data.version);
    await choose("body_style_id", data.body, { required: true, name: "Kiểu dáng" });
    await choose("from_type", data.origin, { required: true, name: "Xuất xứ" });
    await choose("car_status", "Xe đã dùng", { name: "Tình trạng", waitMin: 1 });
    type("mileage", data.km);
    await choose("transmission_id", data.gearbox, { name: "Hộp số" });
    await choose("fueltype_id", data.fuel, { name: "Nhiên liệu" });
    type("price", data.price);
    await choose("exterior_color_id", data.color, { name: "Màu ngoại thất" });
    await choose("interior_color_id", data.interiorColor, { name: "Màu nội thất" });
    type("num_seats", data.seats);
    await choose("drivetrain", data.drive, { name: "Dẫn động" });
    type("descriptions", data.description);
    step("Đã điền thông số + mô tả");
  };
  try {
    await fillFields();
    // Hộp "Hoàn thiện tin đăng trước đó" có thể hiện muộn (sau khi trang chạy xong)
    // → bấm "Tạo tin mới" (web xoá các ô) rồi điền lại từ đầu
    if (await clickNewDraft()) {
      missing.length = 0;
      await fillFields();
    }
  } catch (error) {
    return done(false, "fill", "Lỗi khi điền form: " + error.message);
  }

  if (!data.price) missing.push("Giá");
  if (missing.length) return done(false, "missing", "Thiếu/không khớp ô bắt buộc: " + missing.join(", "));

  // ---------- 2. Ảnh ----------
  if (await clickNewDraft()) {
    missing.length = 0;
    await fillFields();
  }
  try {
    const inputs = [...document.querySelectorAll('input[type=file][id^="html5_"]')];
    const target = inputs.find((i) => i.parentElement && i.parentElement.offsetParent) || inputs[0];
    if (!target) return done(false, "no_upload", "Không thấy ô tải ảnh xe.");

    const toFile = (img, index) =>
      new Promise((resolve, reject) => {
        const bin = atob(img.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: img.type || "image/jpeg" }));
        const pic = new Image();
        pic.onload = () => {
          const k = Math.min(1, 1790 / Math.max(pic.width, pic.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(pic.width * k);
          canvas.height = Math.round(pic.height * k);
          canvas.getContext("2d").drawImage(pic, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => {
            URL.revokeObjectURL(url);
            resolve(new File([blob], `xe-${index + 1}.jpg`, { type: "image/jpeg" }));
          }, "image/jpeg", 0.9);
        };
        pic.onerror = () => reject(new Error(`Ảnh ${index + 1} hỏng`));
        pic.src = url;
      });

    const files = [];
    for (const [i, img] of images.entries()) files.push(await toFile(img, i));
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    target.files = dt.files;
    target.dispatchEvent(new Event("change", { bubbles: true }));
    step(`Đưa ${files.length} ảnh vào ô ảnh xe`);

    // Chờ thanh tải lên báo 100%
    // Ô % đầu tiên trên trang là của ảnh xe (ô thứ 2 là ảnh giấy tờ)
    const percentText = () => {
      const el = [...document.body.querySelectorAll("*")].find((x) => !x.children.length && /^\d{1,3}%$/.test(x.textContent.trim()));
      return el ? Number(el.textContent.trim().replace("%", "")) : null;
    };
    const start = Date.now();
    let ok100 = 0;
    while (Date.now() - start < 4 * 60 * 1000) {
      const p = percentText();
      if (p === 100) { ok100 += 1; if (ok100 >= 3) break; } else ok100 = 0;
      await sleep(1000);
    }
    if (ok100 < 3) return done(false, "upload", "Ảnh tải lên chưa xong sau 4 phút.");
    // Đếm ảnh thật sự hiện trong khung ảnh xe (ô ảnh đầu tiên, trước "Ảnh giấy tờ")
    const area = target.closest("div[id], td, fieldset") || document.body;
    const thumbs = [...(area.parentElement || area).querySelectorAll("img")].filter((im) => im.offsetParent !== null && im.naturalWidth > 40).length;
    step(`Ảnh đã tải lên 100% · đưa vào ${files.length} ảnh, khung ảnh đang hiện ${thumbs} ảnh`);
  } catch (error) {
    return done(false, "upload", "Lỗi tải ảnh: " + error.message);
  }

  // ---------- 3. Đăng ----------
  if (opts.mode !== "auto") {
    document.getElementById("submit")?.scrollIntoView({ block: "center" });
    return done(true, "review", "", { submitted: false });
  }
  await sleep(1500);
  const submit = document.getElementById("submit");
  if (!submit) return done(false, "no_submit", "Không thấy nút Đăng tin.");
  submit.click();
  step('Đã bấm "Đăng tin"');
  return done(true, "submitted", "", { submitted: true });
}

// Đọc kết quả sau khi bấm Đăng tin (trang đã tải lại)
export function readBonbanhResult() {
  const form = document.getElementById("frm_postcar");
  const link = [...document.querySelectorAll("a[href]")]
    .map((a) => a.href)
    .find((h) => /bonbanh\.com\/xe-[^/?#]+-\d{5,}/i.test(h) || /xem-truoc-tin-ban\/id,\d{6,}/i.test(h));
  const alertText = [...document.querySelectorAll(".error, .alert, .msg, .message, font[color=red], span[style*='red']")]
    .map((el) => el.textContent.trim())
    .filter(Boolean)
    .join(" | ")
    .slice(0, 300);
  return { hasForm: Boolean(form), link: link || "", url: location.href, alertText };
}

// ==========================================================
// XE ĐÃ BÁN → bấm "Đã bán / Ẩn tin" trên bonbanh.com/my-bonbanh
// ==========================================================
// Dò ngày 15/12/2026: mỗi tin có nút onclick="confirm_do_inactive(1,<mã tin>)",
// tiêu đề "Toyota Raize G 1.0 CVT - 2024", giá "425 Triệu", "Mã: 7064547".
// Danh sách chia trang: /my-bonbanh/page,2 ...
// Tìm theo mã tin (nếu biết), không thì theo dòng xe + năm + giá; trùng
// nhiều tin thì KHÔNG bấm (tránh ẩn nhầm xe khác) mà báo ông.
// opts.action = "price" → đổi giá (data.oldPrice → data.newPrice) thay vì ẩn tin
export async function markSoldBonbanh(data, opts = {}) {
  const steps = [];
  const step = (m) => steps.push(`${new Date().toLocaleTimeString("vi-VN")} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (ok, reason, extra = {}) => ({ ok, reason: reason || "", steps, ...extra });
  const norm = (t) =>
    String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

  if (typeof window.confirm_do_inactive !== "function") {
    return done(false, "Chrome này chưa đăng nhập Bonbanh (không thấy trang Quản lý tin).");
  }

  const knownId = (String(opts.listingUrl || "").match(/id,(\d{6,})/) || String(opts.listingUrl || "").match(/-(\d{6,})(?:\.html?)?\/?$/) || [])[1] || "";

  // Đọc danh sách tin trong 1 trang
  const readListings = (doc) =>
    [...doc.querySelectorAll('a[onclick*="confirm_do_inactive"]')].map((btn) => {
      const id = (btn.getAttribute("onclick").match(/confirm_do_inactive\(\s*\d+\s*,\s*(\d+)/) || [])[1] || "";
      let block = btn;
      while (block.parentElement && !block.querySelector(`a[href*="id,${id}"]`) ) block = block.parentElement;
      // nới ra 1 tầng nếu khối chưa có giá
      if (block.parentElement && !/triệu/i.test(block.textContent) && block.parentElement.querySelectorAll('a[onclick*="confirm_do_inactive"]').length === 1) block = block.parentElement;
      const title = block.querySelector(`a[href*="id,${id}"]`)?.textContent.trim() || "";
      const priceMatch = block.textContent.match(/([\d.,]+)\s*Triệu/i);
      const price = priceMatch ? Number(priceMatch[1].replace(/[.,]/g, "")) : 0;
      return { id, title, price, text: block.textContent.replace(/\s+/g, " ").slice(0, 300) };
    }).filter((x) => x.id);

  const pages = [document];
  const all = [...readListings(document)];
  const isPrice = opts.action === "price";
  const newPrice = Number(data.newPrice) || 0;
  const want = { model: norm(data.model), year: String(data.year || ""), price: Number(isPrice ? data.oldPrice : data.price) || 0 };
  const priceOk = (x) => !want.price || x.price === want.price || (isPrice && x.price === newPrice);
  const matches = () =>
    all.filter((x) => (knownId ? x.id === knownId : norm(x.title).includes(want.model) && new RegExp(`- ${want.year}$`).test(x.title.trim()) && priceOk(x)));

  for (let page = 2; page <= 10 && !matches().length; page += 1) {
    try {
      const res = await fetch(`/my-bonbanh/page,${page}`, { credentials: "include" });
      if (!res.ok) break;
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const items = readListings(doc);
      if (!items.length) break;
      pages.push(doc);
      all.push(...items);
    } catch {
      break;
    }
  }
  step(`Đã xem ${pages.length} trang, ${all.length} tin`);

  const found = matches();
  if (!found.length) {
    return done(false, knownId ? `Không thấy tin mã ${knownId} trong 10 trang đầu (có thể đã ẩn rồi).` : `Không thấy tin ${data.model} ${data.year} giá ${data.price} triệu trong 10 trang đầu.`);
  }
  if (found.length > 1) {
    return done(false, `Có ${found.length} tin giống nhau (${found.map((x) => `mã ${x.id}`).join(", ")}) — ông tự chọn tin cho chắc.`);
  }

  const target = found[0];
  step(`Tìm thấy: ${target.title} · ${target.price} triệu · mã ${target.id}`);

  // ----- ĐỔI GIÁ -----
  // Dò ngày 16/12/2026: [Sửa giá] = change_price(mã, giá cũ, 1, this) → khung
  // "Điều chỉnh giá bán": ô "Giá mới" (triệu), dòng "Phải điều chỉnh giá nằm
  // trong khoảng X đến Y Triệu VND", nút "Thay đổi giá" / "Dừng"
  if (isPrice) {
    if (!newPrice) return done(false, "Thiếu giá mới.");
    if (target.price === newPrice) return done(true, "", { listingId: target.id, note: "Giá trên Bonbanh đã đúng sẵn" });
    if (typeof window.change_price !== "function") return done(false, "Không thấy chức năng Sửa giá của Bonbanh.");
    const link = document.querySelector(`a[href*="change_price(${target.id},"]`) || document.createElement("a");
    window.change_price(Number(target.id), target.price, 1, link);
    let box = null;
    for (let i = 0; i < 20 && !box; i += 1) {
      await sleep(300);
      box = [...document.querySelectorAll("div")].filter((d) => d.offsetParent !== null && /điều chỉnh giá bán/i.test(d.textContent) && d.querySelector("input[type=text], input:not([type])"))
        .sort((a, b) => a.textContent.length - b.textContent.length)[0] || null;
    }
    if (!box) return done(false, 'Bấm Sửa giá nhưng không hiện khung "Điều chỉnh giá bán".');
    const range = box.textContent.replace(/\./g, "").match(/khoảng\s*(\d+)\s*đến\s*(\d+)/i);
    const stopBtn = [...box.querySelectorAll("button, a, input[type=button], span")].find((b) => /^dừng$/i.test((b.innerText || b.value || "").trim()));
    if (range && (newPrice < Number(range[1]) || newPrice > Number(range[2]))) {
      stopBtn?.click();
      return done(false, `Bonbanh chỉ cho đổi giá trong khoảng ${range[1]}–${range[2]} triệu (giá mới ${newPrice} triệu). Ông đổi tay hoặc đăng lại tin.`);
    }
    const input = [...box.querySelectorAll("input[type=text], input:not([type]), input[type=number]")].find((i) => i.offsetParent !== null) || box.querySelector("input[type=text], input:not([type])");
    step(`Ô giá mới: id=${input.id || "-"} name=${input.name || "-"} (đang ${input.value})`);
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(newPrice));
    if (window.jQuery) window.jQuery(input).val(String(newPrice));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    input.blur();
    const okBtn = [...box.querySelectorAll("button, a, input[type=button], input[type=submit], span")].find((b) => /^thay đổi giá$/i.test((b.innerText || b.value || "").trim()));
    if (!okBtn) return done(false, 'Không thấy nút "Thay đổi giá".');
    const oldAlert = window.alert;
    const oldConfirm = window.confirm;
    window.alert = (m) => step(`Bonbanh báo: ${m}`);
    window.confirm = (m) => { step(`Bonbanh hỏi: ${m} → OK`); return true; };
    // Bấm đúng nút (nếu chữ nằm trong span thì bấm phần tử bao ngoài là nút)
    const clickable = okBtn.closest("button, a, input") || okBtn;
    step(`Nút: <${clickable.tagName.toLowerCase()}> onclick=${(clickable.getAttribute("onclick") || "-").slice(0, 80)}`);
    clickable.click();
    step(`Nhập ${newPrice} triệu → bấm "Thay đổi giá"`);
    await sleep(3000);
    // Khung còn mở → thử thêm: jQuery click, rồi Enter trong ô giá
    const stillOpen = () => [...document.querySelectorAll("div")].some((d) => d.offsetParent !== null && /điều chỉnh giá bán/i.test(d.textContent) && d.contains(input));
    if (stillOpen() && window.jQuery) {
      window.jQuery(clickable).trigger("click");
      step("Khung còn mở → bấm lại bằng jQuery");
      await sleep(2500);
    }
    if (stillOpen()) {
      input.focus();
      for (const type of ["keydown", "keypress", "keyup"]) input.dispatchEvent(new KeyboardEvent(type, { key: "Enter", keyCode: 13, which: 13, bubbles: true }));
      step("Khung còn mở → nhấn Enter");
      await sleep(2500);
    }
    window.alert = oldAlert;
    window.confirm = oldConfirm;
    const leftText = [...document.querySelectorAll("div")].filter((d) => d.offsetParent !== null && /điều chỉnh giá bán/i.test(d.textContent)).map((d) => d.innerText).sort((a, b) => a.length - b.length)[0];
    if (leftText) step(`Khung vẫn mở: ${leftText.replace(/\s+/g, " ").slice(0, 200)}`);
    // Kiểm tra lại giá trên trang
    try {
      const pageIndex = pages.findIndex((doc) => readListings(doc).some((x) => x.id === target.id));
      const url = pageIndex <= 0 ? "/my-bonbanh" : `/my-bonbanh/page,${pageIndex + 1}`;
      const doc = new DOMParser().parseFromString(await (await fetch(url + "?t=" + Date.now(), { credentials: "include", cache: "no-store" })).text(), "text/html");
      const again = readListings(doc).find((x) => x.id === target.id);
      if (again && again.price !== newPrice) return done(false, `Đã bấm "Thay đổi giá" nhưng Bonbanh vẫn hiện ${again.price} triệu.`);
    } catch { /* không kiểm lại được thì coi như xong */ }
    return done(true, "", { listingId: target.id });
  }

  // Hộp xác nhận của trình duyệt → tự trả lời "OK"
  const oldConfirm = window.confirm;
  const oldAlert = window.alert;
  window.confirm = () => true;
  window.alert = () => {};
  try {
    window.confirm_do_inactive(1, Number(target.id));
    await sleep(1500);
    // Nếu web dùng hộp xác nhận tự vẽ → bấm nút đồng ý
    const ok = [...document.querySelectorAll("button, a, input[type=button]")]
      .filter((b) => b.offsetParent !== null)
      .find((b) => /^(đồng ý|ok|có|xác nhận|đã bán|ẩn tin)$/i.test((b.innerText || b.value || "").trim()));
    if (ok) { ok.click(); step(`Bấm "${(ok.innerText || ok.value).trim()}"`); }
    await sleep(2500);
  } finally {
    window.confirm = oldConfirm;
    window.alert = oldAlert;
  }

  // Kiểm tra lại: tin không còn nút "Đã bán / Ẩn tin" (hoặc không còn "Đang bán")
  let stillActive = true;
  try {
    const pageIndex = pages.findIndex((doc) => readListings(doc).some((x) => x.id === target.id));
    const url = pageIndex <= 0 ? "/my-bonbanh" : `/my-bonbanh/page,${pageIndex + 1}`;
    const doc = new DOMParser().parseFromString(await (await fetch(url, { credentials: "include" })).text(), "text/html");
    const again = readListings(doc).find((x) => x.id === target.id);
    stillActive = Boolean(again && /đang bán/i.test(again.text));
  } catch {
    stillActive = false;
  }
  if (stillActive) return done(false, `Đã bấm "Đã bán / Ẩn tin" cho mã ${target.id} nhưng tin vẫn hiện "Đang bán".`);
  return done(true, "", { listingId: target.id });
}
