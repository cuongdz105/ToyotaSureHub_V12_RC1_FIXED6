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

  const form = document.getElementById("frm_postcar");
  if (!form) {
    if (/dang-nhap|login/i.test(location.href) || document.querySelector("input[type=password]")) {
      return done(false, "login", "Chrome này chưa đăng nhập Bonbanh.");
    }
    if (/het (luot|so luong |so )?tin|vuot qua (so|gioi han)|gioi han (so )?tin|khong the dang them|da dang du/.test(norm(document.body.innerText))) {
      return done(false, "quota", "Không đăng được do tài khoản Bonbanh đã hết tin đăng.");
    }
    return done(false, "no_form", "Không thấy form đăng tin Bonbanh (web đổi giao diện?).");
  }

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
  try {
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
  } catch (error) {
    return done(false, "fill", "Lỗi khi điền form: " + error.message);
  }

  if (!data.price) missing.push("Giá");
  if (missing.length) return done(false, "missing", "Thiếu/không khớp ô bắt buộc: " + missing.join(", "));

  // ---------- 2. Ảnh ----------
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
    step("Ảnh đã tải lên 100%");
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
    .find((h) => /bonbanh\.com\/xe-[^/?#]+-\d{5,}/i.test(h));
  const alertText = [...document.querySelectorAll(".error, .alert, .msg, .message, font[color=red], span[style*='red']")]
    .map((el) => el.textContent.trim())
    .filter(Boolean)
    .join(" | ")
    .slice(0, 300);
  return { hasForm: Boolean(form), link: link || "", url: location.href, alertText };
}
