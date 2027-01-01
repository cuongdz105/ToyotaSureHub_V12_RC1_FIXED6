// ==========================================================
// ĐIỀN FORM OTO.COM.VN — chạy BÊN TRONG tab oto.com.vn/dang-tin-ban-xe
// ==========================================================
// Bơm bằng chrome.scripting.executeScript (world MAIN) → PHẢI tự chứa mọi thứ.
//
// Cấu trúc đã dò ngày 15/12/2026:
//   - Các ô txtMake / txtModel / txtYear / txtModelDetail / txtExteriorColor /
//     txtTransmission / txtBodyType / txtSeat là ô chữ, bấm vào bật khung
//     (#popup-make, #popup-model, ...) có danh sách .item để bấm chọn
//   - Hộp số + nhiên liệu chung 1 khung (#popup-gear-box), là radio
//     name=transmission (gear1 sàn, gear2 tự động) và name=fuelType
//   - Xe cũ/mới: radio name=secondHand; Trong nước/Nhập khẩu: name=madeIn
//   - Ảnh: input.fileupload (ẩn) trong ul#uploadimage, tối đa 25 ảnh
//   - Nút "Tiếp tục" (#btnNext) → khung "Chọn loại tin đăng"
//     (Tin thường / Tin VIP... mỗi thẻ ghi "Còn N tin") → "Thanh toán"
//   - Mặc định chọn VIP, hết VIP thì Thường, hết cả 2 → báo hết tin
// ==========================================================

export async function fillOto(data, images, opts = {}) {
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
  const vis = (el) => el && el.offsetParent !== null;
  const textOf = (el) => (el?.getAttribute?.("data-makename") || el?.getAttribute?.("data-modelname") || el?.getAttribute?.("data-modeldetailname") || el?.getAttribute?.("data-text") || el?.innerText || el?.textContent || "").trim();

  if (!document.getElementById("txtMake")) {
    if (/dang-nhap|login/i.test(location.href) || document.querySelector("input[type=password]")) {
      return done(false, "login", "Chrome này chưa đăng nhập oto.com.vn.");
    }
    if (/het (luot|so luong )?tin|khong con tin|vuot qua so tin|nap them/.test(norm(document.body.innerText))) {
      return done(false, "quota", "Không đăng được do tài khoản oto.com.vn đã hết tin đăng.");
    }
    return done(false, "no_form", "Không thấy form đăng tin oto.com.vn.");
  }

  // Đóng mọi khung bật lên (kể cả khung "1/11 Đăng ảnh & video xe" tự mở khi vào trang)
  const closePopups = async () => {
    for (let round = 0; round < 3; round += 1) {
      const btns = [...document.querySelectorAll(".popup-form .btn-close, .modal .btn-close, .modal [class*='close'], [class*='popup'] .btn-close")].filter(vis);
      if (!btns.length) break;
      btns.forEach((b) => b.click());
      await sleep(400);
    }
  };

  const visiblePopup = () => [...document.querySelectorAll(".popup-form")].find((p) => p.style.display !== "none" && vis(p.querySelector(".modal-dialog") || p));

  // Chọn mục khớp chữ nhất trong danh sách
  const bestItem = (items, label, special = []) => {
    const want = norm(label);
    for (const [re, target] of special) {
      if (re.test(want)) {
        const hit = items.find((el) => norm(textOf(el)) === target);
        if (hit) return hit;
      }
    }
    let best = null;
    let score = 0;
    for (const el of items) {
      const t = norm(textOf(el));
      if (!t) continue;
      let s = 0;
      // So theo TỪ: "LE" không được khớp nhầm "XLE"
      const tw = t.split(/[\s\/-]+/);
      const ww = want.split(/[\s\/-]+/);
      if (t === want) s = 1000;
      else if (ww.every((w) => tw.includes(w))) s = 200 - tw.length;
      else if (tw.every((w) => ww.includes(w))) s = 100 + t.length;
      else if (want.length >= 4 && (want.includes(t) || t.includes(want))) s = 10;
      if (s > score) { score = s; best = el; }
    }
    return best;
  };

  const missing = [];

  // Mở khung của 1 ô, bấm mục khớp, rồi đóng khung (nếu nó tự nhảy sang bước kế tiếp thì cũng đóng)
  // Ô chữ → khung danh sách tương ứng (dò ngày 15/12/2026)
  const POPUP_OF = {
    txtMake: "popup-make",
    txtModel: "popup-model",
    txtYear: "popup-year",
    txtModelDetail: "popup-model-details",
    txtExteriorColor: "popup-exterior-color",
    txtTransmission: "popup-gear-box",
    txtBodyType: "popup-body-type",
  };

  // Khung không có trong bảng trên (vd "Chọn số chỗ") → tìm theo tiêu đề khung
  const TITLE_OF = { txtSeat: /số chỗ/i, txtFuelType: /nhiên liệu/i };
  for (const [inputId, re] of Object.entries(TITLE_OF)) {
    if (POPUP_OF[inputId]) continue;
    const pop = [...document.querySelectorAll(".popup-form")].find((p) => re.test(p.querySelector(".title")?.textContent || ""));
    if (pop?.id) POPUP_OF[inputId] = pop.id;
  }

  const openPopup = (inputId) => {
    const popupId = POPUP_OF[inputId];
    const pl = window.PostListing;
    if (popupId && pl && typeof pl.open_popup_form === "function") {
      try { pl.open_popup_form(popupId); return "PostListing"; } catch { /* thử bấm ô */ }
    }
    const input = document.getElementById(inputId);
    input?.click();
    input?.dispatchEvent(new Event("focus"));
    return "click";
  };

  const pick = async (inputId, label, { name, selector, special = [], required = true, waitItems = 1 } = {}) => {
    if (label === undefined || label === null || label === "") {
      if (required) missing.push(name);
      return false;
    }
    if (!document.getElementById(inputId)) { if (required) missing.push(name); return false; }
    await closePopups();
    const how = openPopup(inputId);
    let items = [];
    let where = "";
    for (let i = 0; i < 40; i += 1) {
      await sleep(250);
      const byId = POPUP_OF[inputId] ? document.getElementById(POPUP_OF[inputId]) : null;
      const pop = (byId && byId.style.display !== "none" ? byId : null) || visiblePopup();
      where = pop?.id || "(không có khung)";
      items = pop ? [...pop.querySelectorAll(selector)] : [];
      const shown = items.filter(vis);
      if (shown.length) items = shown;
      if (items.length >= waitItems) break;
    }
    const hit = bestItem(items, String(label), special);
    if (!hit) {
      step(`⚠️ ${name}: không thấy "${label}" (mở bằng ${how}, khung ${where}, ${items.length} mục: ${items.slice(0, 6).map(textOf).join(", ")})`);
      if (required) missing.push(`${name} "${label}"`);
      await closePopups();
      return false;
    }
    (hit.querySelector(".item") || hit).click();
    await sleep(900);
    step(`${name}: ${textOf(hit)}`);
    await closePopups();
    return true;
  };

  const clickRadio = (name, id) => {
    const radio = document.querySelector(`input[type=radio][name="${name}"][id="${id}"]`);
    if (!radio) return false;
    const lab = radio.id ? radio.parentElement?.querySelector(`label[for="${radio.id}"]`) : null;
    (lab || radio).click();
    radio.checked = true;
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };

  const type = (id, value) => {
    const el = document.getElementById(id);
    if (!el || value === undefined || value === null || value === "") return false;
    el.focus();
    el.value = String(value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    el.blur();
    return true;
  };

  // ---------- Đổi chữ (theo Bonbanh) sang chữ của oto.com.vn ----------
  const bodyMap = { crossover: "CUV", "van/minivan": "MPV", "truck/pickup": "Pick-up Truck/ Xe bán tải", wagon: "Kiểu dáng khác", "convertible/cabriolet": "Convertible" };
  const body = bodyMap[norm(data.body)] || data.body;
  const gearId = norm(data.gearbox).includes("tay") || norm(data.gearbox).includes("san") ? "gear1" : "gear2";
  const fuelN = norm(data.fuel);
  const fuelId = fuelN.includes("dau") || fuelN.includes("diesel") ? "fuel2" : fuelN.includes("dien") ? "fuel3" : fuelN.includes("hybrid") ? "fuel4" : fuelN.includes("khac") ? "fuel5" : "fuel1";
  const colorMap = { xanh: "Xanh", "mau khac": "Khác", "nhieu mau": "Khác" };
  const color = colorMap[norm(data.color)] || data.color;

  // Thông báo bật lên khi mở trang (có nút #closepopup) → tắt đi
  const notice = document.getElementById("closepopup");
  if (vis(notice)) {
    const never = document.getElementById("closesession");
    if (never && !never.checked) never.click();
    notice.click();
    step("Tắt thông báo đầu trang");
    await sleep(600);
  }

  // Trang mở sẵn khung bước 1/11 → đóng lại trước khi chọn từng ô
  await sleep(1500);
  await closePopups();
  step("Đóng các khung bật lên khi mở trang");

  // ---------- 1. Thông số ----------
  try {
    await pick("txtMake", data.brand || "Toyota", { name: "Hãng", selector: "[data-makename]", waitItems: 3 });
    await pick("txtModel", data.model, {
      name: "Dòng xe",
      selector: "[data-modelname]",
      waitItems: 3,
      special: [[/prado/, "land cruiser prado"], [/yaris cross/, "yaris cross"], [/corolla cross|^cross$/, "corolla cross"], [/altis/, "corolla altis"]],
    });
    await pick("txtYear", String(data.year || ""), { name: "Năm SX", selector: "#list-years .item", waitItems: 3 });
    // Phiên bản: khớp thì chọn, không khớp thì "Phiên bản khác"
    const okVersion = data.version
      ? await pick("txtModelDetail", data.version, { name: "Phiên bản", selector: "[data-modeldetailname]", required: false, waitItems: 1 })
      : false;
    if (!okVersion) await pick("txtModelDetail", "Phiên bản khác", { name: "Phiên bản", selector: "[data-modeldetailname]", required: false });

    clickRadio("secondHand", "secondHandold");
    clickRadio("madeIn", /lap rap|trong nuoc/.test(norm(data.origin)) ? "domestic" : "imported");
    type("txtNumOfKm", data.km);

    await pick("txtExteriorColor", color, { name: "Màu xe", selector: "#list-exterior-color .item", waitItems: 3 });

    // Hộp số + nhiên liệu (radio trong khung #popup-gear-box)
    await closePopups();
    document.getElementById("txtTransmission")?.click();
    await sleep(1000);
    const gearOk = clickRadio("transmission", gearId);
    const fuelOk = clickRadio("fuelType", fuelId);
    step(`Hộp số/nhiên liệu: ${gearOk ? gearId : "?"} / ${fuelOk ? fuelId : "?"}`);
    const next = [...(visiblePopup()?.querySelectorAll("button.btn-next") || [])].find(vis);
    if (next) { next.click(); await sleep(900); }
    await closePopups();
    if (!gearOk || !fuelOk) missing.push("Hộp số/nhiên liệu");

    await pick("txtBodyType", body, { name: "Kiểu dáng", selector: "[data-text], [data-modeldetailname]", waitItems: 3 });
    if (data.seats) {
      await pick("txtSeat", `${data.seats} chỗ`, { name: "Số chỗ", selector: "label, .item, li, [data-value], [data-text]", waitItems: 3, required: false });
      // Khung số chỗ là radio + nút "Tiếp tục"
      const seatNext = [...(visiblePopup()?.querySelectorAll("button.btn-next") || [])].find(vis);
      if (seatNext) { seatNext.click(); await sleep(800); await closePopups(); }
    }

    type("txtPrice", data.price);
    type("txtTitle", data.titleSuffix || "Toyota Sure chính hãng");
    type("txtDescription", data.description);
    step("Đã điền giá, tiêu đề, mô tả");
  } catch (error) {
    return done(false, "fill", "Lỗi khi điền form: " + error.message);
  }

  if (!data.price) missing.push("Giá");
  for (const [id, label] of [["txtFullName", "Tên người bán"], ["txtMobile1", "SĐT người bán"]]) {
    if (!String(document.getElementById(id)?.value || "").trim()) missing.push(`${label} (ông điền 1 lần trong tài khoản oto.com.vn)`);
  }
  if (missing.length) return done(false, "missing", "Thiếu/không khớp: " + missing.join(", "));

  // ---------- 2. Ảnh ----------
  try {
    const input = document.querySelector("#uploadimage input[type=file], input.fileupload[type=file]");
    if (!input) return done(false, "no_upload", "Không thấy ô tải ảnh.");
    const before = document.querySelectorAll("#uploadimage li.upload-item").length;
    if (before > 0) step(`⚠️ Trang đã có sẵn ${before} ảnh cũ`);

    const toFile = (img, index) =>
      new Promise((resolve, reject) => {
        const bin = atob(img.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: img.type || "image/jpeg" }));
        const pic = new Image();
        pic.onload = () => {
          const k = Math.min(1, 1920 / Math.max(pic.width, pic.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(pic.width * k);
          canvas.height = Math.round(pic.height * k);
          canvas.getContext("2d").drawImage(pic, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => {
            URL.revokeObjectURL(url);
            resolve(new File([blob], `xe-${index + 1}.jpg`, { type: "image/jpeg" }));
          }, "image/jpeg", 0.88);
        };
        pic.onerror = () => reject(new Error(`Ảnh ${index + 1} hỏng`));
        pic.src = url;
      });

    const files = [];
    for (const [i, img] of images.entries()) files.push(await toFile(img, i));
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    step(`Đưa ${files.length} ảnh vào ô ảnh`);

    // Sau 30 giây chưa thấy ảnh nào → thử kéo-thả ảnh vào khung "Thêm ảnh"
    // (trước đây bắn sự kiện 2 lần nên ảnh bị tải lên gấp đôi)
    await sleep(30000);
    if (document.querySelectorAll("#uploadimage li.upload-item").length <= before) {
      const zone =
        [...document.querySelectorAll("*")].find((el) => el.offsetParent !== null && /^\+?\s*thêm ảnh$/i.test((el.innerText || "").trim())) ||
        document.getElementById("uploadimage");
      const drop = new DataTransfer();
      files.forEach((f) => drop.items.add(f));
      for (const type of ["dragenter", "dragover", "drop"]) {
        const ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: drop });
        (zone || document.body).dispatchEvent(ev);
        document.getElementById("uploadimage")?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: drop }));
      }
      step(`Chưa thấy ảnh → thử kéo-thả vào "${zone?.id || zone?.className || "?"}"`);
      // ghi lại cấu trúc khung ảnh để dò lỗi
      step("Khung ảnh: " + (document.getElementById("uploadimage")?.parentElement?.outerHTML || "").replace(/\s+/g, " ").slice(0, 700));
    }

    // Chờ đủ ảnh hiện ra và có link ảnh thật (rel = đường dẫn trên máy chủ oto)
    const start = Date.now();
    let ready = 0;
    let lastChange = Date.now();
    while (Date.now() - start < 3 * 60 * 1000) {
      const items = [...document.querySelectorAll("#uploadimage li.upload-item")];
      const now = items.filter((li) => li.getAttribute("rel")).length;
      if (now !== ready) { ready = now; lastChange = Date.now(); }
      if (ready >= before + files.length) break;
      // Thiếu 1 ảnh mà 40 giây không nhích nữa → coi như xong (oto.com.vn hay từ chối 1 ảnh lẻ)
      // oto.com.vn hay từ chối vài ảnh lẻ → có từ 2 ảnh trở lên mà 40 giây không nhích nữa thì đăng tiếp
      if (ready - before >= 2 && Date.now() - lastChange > 40000) break;
      await sleep(1500);
    }
    const got = ready - before;
    if (got < 2) return done(false, "upload", `Ảnh mới tải được ${got}/${files.length} sau 3 phút.`);
    step(got < files.length ? `⚠️ Ảnh tải được ${got}/${files.length} (oto.com.vn bỏ ${files.length - got} ảnh, vẫn đăng tiếp)` : "Ảnh đã tải lên xong");
  } catch (error) {
    return done(false, "upload", "Lỗi tải ảnh: " + error.message);
  }

  // ---------- 3. Chọn loại tin + đăng ----------
  // Ông dặn: mặc định TIN VIP, hết VIP thì TIN THƯỜNG, hết cả 2 thì báo hết tin.
  const nextBtn = document.getElementById("btnNext");
  if (!nextBtn) return done(false, "no_submit", 'Không thấy nút "Tiếp tục".');
  const summary = ["txtMake", "txtModel", "txtYear", "txtModelDetail", "txtNumOfKm", "txtExteriorColor", "txtTransmission", "txtBodyType", "txtSeat", "txtPrice"]
    .map((id) => `${id.replace("txt", "")}=${(document.getElementById(id)?.value || "").trim() || "TRỐNG"}`).join(", ");
  step(`Trước khi bấm Tiếp tục: ${summary} · ảnh=${document.querySelectorAll("#uploadimage li.upload-item").length}`);
  nextBtn.click();
  step('Bấm "Tiếp tục"');
  await sleep(2500);
  // oto.com.vn có thể bật khung từng bước (x/11) thay vì khung "Chọn loại tin".
  // Các ô trong khung đã có sẵn dữ liệu vừa điền → bấm "Tiếp tục" lần lượt từng bước
  // cho tới khi hiện khung "Chọn loại tin đăng". Bước nào bấm 2 lần không qua → báo.
  const wizardNow = () =>
    [...document.querySelectorAll(".popup-form")].find((p) => p.style.display !== "none" && vis(p.querySelector(".modal-dialog") || p) && /\d+\/1\d/.test(p.querySelector(".step")?.textContent || ""));
  const typeModalOpen = () => [...document.querySelectorAll("body *")].some((el) => !el.children.length && vis(el) && /^tin thường$/i.test(el.textContent.trim()));
  let lastStep = "";
  let sameCount = 0;
  for (let i = 0; i < 14 && !typeModalOpen(); i += 1) {
    const w = wizardNow();
    if (!w) { await sleep(700); continue; }
    const stepNo = (w.querySelector(".step")?.textContent || "").trim();
    const title = (w.querySelector(".title")?.textContent || "").trim();
    if (stepNo === lastStep) sameCount += 1; else { sameCount = 0; lastStep = stepNo; step(`Khung từng bước ${stepNo} "${title}" → bấm Tiếp tục`); }
    if (sameCount >= 2) {
      const warn = [...w.querySelectorAll("*")].filter((e) => vis(e) && !e.children.length && /vui lòng|bắt buộc|chưa|tối thiểu|ít nhất/i.test(e.textContent)).map((e) => e.textContent.trim()).slice(0, 3).join(" | ");
      await closePopups();
      return done(false, "missing", `oto.com.vn không cho qua bước ${stepNo} "${title}"${warn ? ` (${warn})` : ""} — ông xem cửa sổ oto.com.vn.`);
    }
    const btn = [...w.querySelectorAll("button, a")].filter(vis).find((b) => /^tiếp tục$/i.test((b.innerText || "").trim()) || b.classList.contains("btn-next"));
    if (!btn) { await closePopups(); return done(false, "missing", `Khung bước ${stepNo} "${title}" không có nút Tiếp tục.`); }
    btn.click();
    await sleep(1500);
  }

  const TITLES = ["tin thuong", "tin vip", "tin vip dac biet", "tin uu tien"];
  const titleLeaves = () =>
    [...document.querySelectorAll("body *")].filter((el) => !el.children.length && vis(el) && TITLES.includes(norm(el.textContent)));
  const cardOf = (title) => {
    const leaves = titleLeaves();
    const leaf = leaves.find((el) => norm(el.textContent) === title);
    if (!leaf) return null;
    let card = leaf;
    while (card.parentElement && leaves.filter((l) => card.parentElement.contains(l)).length === 1) card = card.parentElement;
    const m = norm(card.innerText || card.textContent).match(/con\s*(\d+)\s*tin/);
    return { el: card, left: m ? Number(m[1]) : 0 };
  };

  let vip = null;
  let normal = null;
  for (let i = 0; i < 20 && !(vip || normal); i += 1) {
    await sleep(500);
    vip = cardOf("tin vip");
    normal = cardOf("tin thuong");
  }
  if (!vip && !normal) {
    return done(false, "listing_type", 'Bấm "Tiếp tục" nhưng không hiện khung "Chọn loại tin đăng" — form có thể còn thiếu ô, ông xem cửa sổ oto.com.vn.');
  }
  step(`Còn: VIP ${vip ? vip.left : "?"} tin, Thường ${normal ? normal.left : "?"} tin`);

  const wantNormalOnly = data.otoListingType === "thuong";
  let chosen = null;
  let chosenName = "";
  if (!wantNormalOnly && vip && vip.left > 0) { chosen = vip; chosenName = "Tin VIP"; }
  else if (normal && normal.left > 0) { chosen = normal; chosenName = "Tin thường"; }
  if (!chosen) {
    return done(false, "quota", "Không đăng được do tài khoản oto.com.vn đã hết tin đăng (hết cả Tin VIP và Tin thường).");
  }
  if (!wantNormalOnly && chosenName === "Tin thường") step("Hết Tin VIP → chuyển sang Tin thường");
  chosen.el.click();
  await sleep(1200);
  step(`Chọn ${chosenName} (còn ${chosen.left} tin)`);

  // CHỈ tìm nút trong khung "Chọn loại tin đăng" — trước đây bấm nhầm nút "ĐĂNG TIN"
  // ở đầu trang web (mở ra trang đăng tin mới, trống trơn)
  const typeModal = [...document.querySelectorAll("div")]
    .filter((d) => vis(d) && /chọn loại tin đăng/i.test(d.textContent) && /quay lại/i.test(d.textContent))
    .sort((a, b) => a.textContent.length - b.textContent.length)[0];
  const pay = typeModal
    ? [...typeModal.querySelectorAll("button, a, input[type=button], input[type=submit]")]
        .filter(vis)
        .find((b) => /^(thanh toán|đăng tin|hoàn tất|xác nhận)$/i.test((b.innerText || b.value || "").trim()))
    : null;
  if (!pay) return done(false, "no_submit", typeModal ? 'Không thấy nút "Thanh toán" trong khung chọn loại tin.' : 'Không thấy khung "Chọn loại tin đăng".');

  // Chờ khung tính xong ("Hệ thống sẽ trừ 1 tin...") rồi mới cho bấm Thanh toán
  for (let i = 0; i < 12 && !/tru \d+ tin/.test(norm(typeModal.innerText)); i += 1) await sleep(500);

  // Từ cuối 12/2026: bấm Thanh toán xong web hiện "Giao dịch thành công" + mã tin,
  // nhưng tin còn nằm ở mục "Thiếu phí". Thấy khung đó → nhớ mã tin rồi sang trang
  // Quản lý tin rao; sites.js canh tab sẽ thanh toán nốt (payOtoUnpaid).
  sessionStorage.removeItem("tshOtoId");
  const watcher = setInterval(() => {
    const text = norm(document.body.innerText);
    if (!text.includes("giao dich thanh cong")) return;
    const id = (text.match(/ma (?:dang )?tin\D{0,10}(\d{6,})/) || [])[1];
    if (!id) return;
    clearInterval(watcher);
    sessionStorage.setItem("tshOtoId", id);
    setTimeout(() => { location.href = "https://oto.com.vn/member/quan-ly-tin-rao"; }, 1500);
  }, 500);

  if (opts.mode !== "auto") {
    pay.scrollIntoView({ block: "center" });
    return done(true, "review", "", { submitted: false, note: `Đã chọn ${chosenName}` });
  }
  pay.click();
  step(`Bấm "${pay.innerText.trim()}"`);
  return done(true, "submitted", "", { submitted: true, note: `Đã đăng ${chosenName}` });
}

export function readOtoResult() {
  const form = document.getElementById("txtMake");
  const link = [...document.querySelectorAll("a[href]")]
    .map((a) => a.href)
    .find((h) => /oto\.com\.vn\/mua-ban-xe-[^?#]*-aid[a-z]*\d{6,}/i.test(h));
  const alertText = [...document.querySelectorAll(".error, .alert, .msg-error, .text-danger, .noti-error, .toast")]
    .filter((el) => el.offsetParent !== null)
    .map((el) => el.textContent.trim())
    .filter(Boolean)
    .join(" | ")
    .slice(0, 300);
  return { hasForm: Boolean(form), link: link || "", url: location.href, alertText };
}

// ==========================================================
// TIN "THIẾU PHÍ" → thanh toán nốt bằng lượt tin có sẵn
// ==========================================================
// Theo ảnh ông gửi 31/12/2026: Quản lý tin rao → mục "Thiếu phí (N)" → nút
// "Thanh toán" của tin → khung "Chọn loại tin đăng" → "Thanh toán".

// Mở mục "Thiếu phí" (có thể làm trang tải lại nên bấm trễ, trả kết quả trước)
export function openOtoUnpaidTab() {
  const id = sessionStorage.getItem("tshOtoId") || "";
  const tab = [...document.querySelectorAll("a, button, li, span, div")]
    .filter((el) => el.offsetParent !== null && /^thiếu phí\s*(\(\s*\d+\s*\))?$/i.test((el.innerText || "").trim().normalize("NFC")))
    .pop();
  if (tab) setTimeout(() => tab.click(), 100);
  return { found: Boolean(tab), id };
}

// opts.check = true → chỉ xem tin còn ở mục Thiếu phí không, không bấm gì
export async function payOtoUnpaid(data, opts = {}) {
  const steps = [];
  const step = (m) => steps.push(`${new Date().toLocaleTimeString("vi-VN")} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (ok, code, reason, extra = {}) => ({ ok, code, reason: reason || "", steps, ...extra });
  const norm = (t) =>
    String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
  const vis = (el) => el && el.offsetParent !== null;
  const textOf = (b) => norm(b.innerText || b.value);
  const payButtons = (scope) =>
    [...scope.querySelectorAll("button, a, input[type=button], input[type=submit]")].filter((b) => vis(b) && textOf(b) === "thanh toan");

  // Chỉ tin thiếu phí mới có nút "Thanh toán"
  const priceOf = (text) => {
    const ty = text.match(/(\d+)\s*(?:ti|ty)\b(?:\s*(\d+)\s*trieu)?/);
    if (ty) return Number(ty[1]) * 1000 + Number(ty[2] || 0);
    const tr = text.match(/(\d+)\s*trieu/);
    return tr ? Number(tr[1]) : 0;
  };
  const cards = [...document.querySelectorAll("div.item-news")]
    .map((el) => {
      const text = norm(el.innerText);
      const id = (el.className.match(/item-news-(\d+)/) || text.match(/ma tin:?\s*(\d{6,})/) || [])[1] || "";
      return { el, id, text, price: priceOf(text), pay: payButtons(el)[0] };
    })
    .filter((c) => c.id && c.pay);

  const found = opts.id
    ? cards.filter((c) => c.id === opts.id)
    : cards.filter((c) => c.text.includes(`${norm(data.model)} ${data.year}`) && c.price === Number(data.price));
  if (!found.length) return done(true, "not_unpaid", "", { id: opts.id || "" });
  if (found.length > 1) return done(false, "ambiguous", `Có ${found.length} tin giống nhau ở mục Thiếu phí (${found.map((c) => c.id).join(", ")}).`);
  const target = found[0];
  if (opts.check) return done(false, "still_unpaid", `Tin mã ${target.id} vẫn ở mục Thiếu phí.`, { id: target.id });

  step(`Tin mã ${target.id} ở mục Thiếu phí → bấm Thanh toán`);
  target.pay.click();

  // Mọi thao tác sau đây chỉ làm TRONG khung "Chọn loại tin đăng"
  const findModal = () =>
    [...document.querySelectorAll("div")]
      .filter((d) => vis(d) && /chon loai tin dang/.test(norm(d.innerText)) && /quay lai/.test(norm(d.innerText)) && payButtons(d).length === 1)
      .sort((a, b) => a.innerText.length - b.innerText.length)[0] || null;
  const cardOf = (modal, title) => {
    const leaves = [...modal.querySelectorAll("*")].filter((el) => !el.children.length && vis(el) && ["tin thuong", "tin vip", "tin vip dac biet", "tin uu tien"].includes(norm(el.textContent)));
    const leaf = leaves.find((el) => norm(el.textContent) === title);
    if (!leaf) return null;
    let card = leaf;
    while (card.parentElement && card.parentElement !== modal && leaves.filter((l) => card.parentElement.contains(l)).length === 1) card = card.parentElement;
    const m = norm(card.innerText).match(/con\s*(\d+)\s*tin/);
    return { el: card, left: m ? Number(m[1]) : 0 };
  };
  let modal = null;
  let vip = null;
  let normal = null;
  for (let i = 0; i < 30 && !(vip || normal); i += 1) {
    await sleep(500);
    modal = findModal();
    if (modal) { vip = cardOf(modal, "tin vip"); normal = cardOf(modal, "tin thuong"); }
  }
  if (!vip && !normal) return done(false, "no_modal", 'Bấm Thanh toán nhưng không hiện khung "Chọn loại tin đăng".', { id: target.id });
  await sleep(1000);

  // Chỉ dùng loại "Còn N tin". Loại ghi giá tiền/ngày thì KHÔNG chọn (sẽ trừ tiền thật)
  let chosen = null;
  let name = "";
  if (data.otoListingType !== "thuong" && vip?.left > 0) { chosen = vip; name = "Tin VIP"; }
  else if (normal?.left > 0) { chosen = normal; name = "Tin thường"; }
  if (!chosen) return done(false, "quota", "Tài khoản oto.com.vn đã hết lượt tin (cả VIP và thường).", { id: target.id });
  chosen.el.click();
  step(`Chọn ${name} (còn ${chosen.left} tin)`);

  // Chỉ thanh toán khi web ghi rõ là trừ lượt tin
  const wantText = name === "Tin VIP" ? /tru \d+ tin vip/ : /tru \d+ tin thuong/;
  let clear = false;
  for (let i = 0; i < 20 && !clear; i += 1) {
    await sleep(500);
    modal = findModal() || modal;
    clear = wantText.test(norm(modal.innerText));
  }
  if (!clear) return done(false, "unclear", `Khung thanh toán không ghi "trừ 1 ${name}" nên con không bấm, tránh trừ nhầm tiền.`, { id: target.id });
  await sleep(1000);
  const pay = payButtons(modal)[0];
  if (!pay) return done(false, "no_submit", 'Không thấy nút "Thanh toán" trong khung.', { id: target.id });
  setTimeout(() => pay.click(), 100); // trang có thể tải lại ngay sau khi bấm
  step(`Bấm "Thanh toán" bằng ${name}`);
  return done(true, "paid", "", { id: target.id, name });
}

// ==========================================================
// XE ĐÃ BÁN → "Chuyển về đã bán" trên oto.com.vn/member/quan-ly-tin-rao
// ==========================================================
// Dò ngày 15/12/2026: mỗi tin là div.item-news-<mã tin>; ô chọn .box-check có
// title="Toyota Innova 2.0V 2018" price="480 triệu"; menu "…" có
// onclick="TurnOnSaled(<mã tin>)". Link tin có dạng ...-aidxc23449855.
// opts.action = "price" → đổi giá (data.oldPrice → data.newPrice) thay vì chuyển đã bán
export async function markSoldOto(data, opts = {}) {
  const steps = [];
  const step = (m) => steps.push(`${new Date().toLocaleTimeString("vi-VN")} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (ok, reason, extra = {}) => ({ ok, reason: reason || "", steps, ...extra });
  const norm = (t) =>
    String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

  if (typeof window.TurnOnSaled !== "function") {
    return done(false, "Chrome này chưa đăng nhập oto.com.vn (không thấy trang Quản lý tin rao).");
  }

  const knownId = (String(opts.listingUrl || "").match(/aid[a-z]*(\d{6,})/i) || [])[1] || "";
  const readListings = (doc) =>
    [...doc.querySelectorAll("div.item-news")].map((card) => {
      const id = (card.className.match(/item-news-(\d+)/) || [])[1] || "";
      const box = card.querySelector(".box-check");
      const title = (box?.getAttribute("title") || card.querySelector("h3.title span")?.textContent || "").trim();
      const priceText = box?.getAttribute("price") || card.querySelector("h3.price")?.textContent || "";
      const pm = priceText.match(/([\d.,]+)\s*(triệu|tỷ)/i);
      let price = pm ? Number(pm[1].replace(",", ".").replace(/\.(?=\d{3})/g, "")) : 0;
      if (pm && /tỷ/i.test(pm[2])) price = Math.round(price * 1000);
      const ty = priceText.match(/(\d+)\s*tỷ\s*(\d+)\s*triệu/i); // "1 tỷ 375 triệu"
      if (ty) price = Number(ty[1]) * 1000 + Number(ty[2]);
      return { id, title, price };
    }).filter((x) => x.id);

  const all = readListings(document);
  const isPrice = opts.action === "price";
  const newPrice = Number(data.newPrice) || 0;
  const want = { model: norm(data.model), year: String(data.year || ""), price: Number(isPrice ? data.oldPrice : data.price) || 0 };
  const found = all.filter((x) =>
    knownId ? x.id === knownId : norm(x.title).includes(want.model) && new RegExp(`\\b${want.year}\\s*$`).test(x.title) && (!want.price || x.price === want.price || (isPrice && x.price === newPrice))
  );
  step(`Trang có ${all.length} tin đang bán`);

  if (!found.length) {
    return done(false, knownId ? `Không thấy tin mã ${knownId} trong mục Đang bán (có thể đã chuyển rồi).` : `Không thấy tin ${data.model} ${data.year} giá ${data.price} triệu trong mục Đang bán.`);
  }
  if (found.length > 1) {
    return done(false, `Có ${found.length} tin giống nhau (${found.map((x) => `mã ${x.id}`).join(", ")}) — ông tự chọn tin cho chắc.`);
  }

  const target = found[0];
  step(`Tìm thấy: ${target.title} · ${target.price} triệu · mã ${target.id}`);

  // ----- ĐỔI GIÁ -----
  // Dò ngày 16/12/2026: nút a.btnEditPrice[data-autoid=<mã>] → khung "Sửa giá":
  // "Giá hiện tại" (VNĐ), ô "Giá mới" (VNĐ), nút "Hủy" / "Sửa"
  if (isPrice) {
    if (!newPrice) return done(false, "Thiếu giá mới.");
    if (target.price === newPrice) return done(true, "", { listingId: target.id, note: "Giá trên oto.com.vn đã đúng sẵn" });
    const btn = document.querySelector(`.btnEditPrice[data-autoid="${target.id}"]`);
    if (!btn) return done(false, "Không thấy nút Sửa giá của tin này.");
    btn.click();
    let box = null;
    for (let i = 0; i < 20 && !box; i += 1) {
      await sleep(300);
      box = [...document.querySelectorAll("div")]
        .filter((d) => d.offsetParent !== null && /giá mới/i.test(d.textContent) && /giá hiện tại/i.test(d.textContent) && d.querySelectorAll("input").length >= 1)
        .sort((a, b) => a.textContent.length - b.textContent.length)[0] || null;
    }
    if (!box) return done(false, 'Bấm Sửa giá nhưng không hiện khung "Sửa giá".');
    const inputs = [...box.querySelectorAll("input")].filter((i) => i.offsetParent !== null && !i.readOnly && !i.disabled);
    const input = inputs.find((i) => !i.value) || inputs[inputs.length - 1];
    if (!input) return done(false, 'Không thấy ô "Giá mới".');
    // Ô "Giá mới" tự thêm đuôi ".000" phía sau (ông thấy bị thừa số 0) →
    // đếm số nhóm ".000" của đuôi để biết phải gõ bao nhiêu chữ số
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const setVal = (v) => {
      input.focus();
      setter.call(input, String(v));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    };
    const warned = () =>
      [...box.parentElement.querySelectorAll("*")].some((el) => el.offsetParent !== null && !el.children.length && /vui lòng nhập giá/i.test(el.textContent));
    const vndFull = newPrice * 1000000;
    // Ô "Giá mới" có sẵn đuôi ".000.000" → gõ số TRIỆU (430) là đúng (ông kiểm tra 17/12)
    const candidates = [newPrice, vndFull / 1000, vndFull];
    let vnd = "";
    for (const value of candidates) {
      setVal(value);
      input.blur();
      input.dispatchEvent(new Event("blur", { bubbles: true }));
      await sleep(900);
      const suffix = (((input.parentElement?.parentElement || input.parentElement)?.innerText || "").match(/((?:\.000)+)/) || [])[1] || "";
      const shown = Number(String(input.value).replace(/\D/g, "")) * Math.pow(1000, suffix.length / 4);
      step(`Thử gõ ${value} → ô hiện "${input.value}${suffix}"${warned() ? " (bị báo lỗi)" : ""}`);
      if (!warned() && (!suffix || shown === vndFull)) { vnd = String(value); break; }
    }
    if (!vnd) return done(false, `oto.com.vn không nhận giá ${newPrice} triệu (đã thử 3 cách gõ).`);
    // Nút "Sửa" nằm ở chân khung, ngoài phần chứa ô nhập → nới dần ra ngoài để tìm
    const findOk = (scope) =>
      [...scope.querySelectorAll("button, a, input[type=button], input[type=submit], div, span")]
        .find((b) => b.offsetParent !== null && !b.querySelector("button, a") && /^sửa$/i.test((b.innerText || b.value || "").trim()));
    let scope = box;
    let okBtn = findOk(scope);
    while (!okBtn && scope.parentElement && scope !== document.body) {
      scope = scope.parentElement;
      okBtn = findOk(scope);
    }
    if (!okBtn) return done(false, 'Không thấy nút "Sửa".');
    const oldAlert = window.alert;
    const oldConfirm = window.confirm;
    window.alert = (m) => step(`oto.com.vn báo: ${m}`);
    window.confirm = (m) => { step(`oto.com.vn hỏi: ${m} → OK`); return true; };
    okBtn.click();
    step(`Nhập ${vnd} → bấm "Sửa"`);
    await sleep(5000);
    window.alert = oldAlert;
    window.confirm = oldConfirm;
    try {
      const html = await (await fetch(location.href + (location.href.includes("?") ? "&" : "?") + "t=" + Date.now(), { credentials: "include", cache: "no-store" })).text();
      const again = readListings(new DOMParser().parseFromString(html, "text/html")).find((x) => x.id === target.id);
      if (again && again.price !== newPrice) return done(false, `Đã bấm "Sửa" nhưng oto.com.vn vẫn hiện ${again.price} triệu.`);
    } catch { /* không kiểm lại được thì coi như xong */ }
    return done(true, "", { listingId: target.id });
  }

  const oldConfirm = window.confirm;
  const oldAlert = window.alert;
  window.confirm = () => true;
  window.alert = () => {};
  try {
    window.TurnOnSaled(Number(target.id));
    await sleep(1500);
    const ok = [...document.querySelectorAll("button, a, input[type=button]")]
      .filter((b) => b.offsetParent !== null)
      .find((b) => /^(đồng ý|ok|có|xác nhận|chuyển|chuyển về đã bán)$/i.test((b.innerText || b.value || "").trim()));
    if (ok) { ok.click(); step(`Bấm "${(ok.innerText || ok.value).trim()}"`); }
    await sleep(3000);
  } finally {
    window.confirm = oldConfirm;
    window.alert = oldAlert;
  }

  try {
    const html = await (await fetch(location.href, { credentials: "include" })).text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (readListings(doc).some((x) => x.id === target.id)) {
      return done(false, `Đã bấm "Chuyển về đã bán" cho mã ${target.id} nhưng tin vẫn ở mục Đang bán.`);
    }
  } catch { /* không kiểm lại được thì coi như xong */ }
  return done(true, "", { listingId: target.id });
}
