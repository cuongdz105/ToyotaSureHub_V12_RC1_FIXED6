// ==========================================================
// 🌐 ĐĂNG WEB RAO VẶT — Bonbanh, oto.com.vn, Facebook Marketplace
// ==========================================================
// Ông chọn/sửa thông số + mô tả → bấm "Gửi cho tiện ích".
// Tiện ích Chrome ở máy nhà tự mở trang, điền form, tải ảnh.
// ==========================================================

import { useEffect, useMemo, useState } from "react";
import {
  BONBANH_OPTIONS,
  guessListingSpecs,
  buildListingDescription,
  odoToKm,
} from "../../data/listingSpecs";
import {
  SITE_LABELS,
  LISTING_STATUS,
  getListingsForCar,
  createSiteListing,
  updateListingStatus,
  generateListingDescription,
} from "../../services/siteListingService";

const SITES = [
  { key: "bonbanh", ready: true },
  { key: "otocomvn", ready: true },
  { key: "fb_marketplace", ready: true },
];

const box = { display: "grid", gap: 10 };
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 };
const labelStyle = { display: "grid", gap: 4, fontSize: 13, fontWeight: 600 };
const inputStyle = { padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14, background: "#fff" };
const btn = (bg, color = "#fff") => ({ padding: "10px 14px", borderRadius: 10, border: "none", background: bg, color, fontWeight: 700, cursor: "pointer", fontSize: 14 });

function Select({ label, value, options, onChange }) {
  return (
    <label style={labelStyle}>
      {label}
      <select style={inputStyle} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Chọn —</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function SiteListingPanel({ car }) {
  const [chosen, setChosen] = useState(["bonbanh", "otocomvn"]);
  const guessed = useMemo(() => guessListingSpecs(car), [car]);
  const [form, setForm] = useState(() => ({ ...guessed, description: buildListingDescription(car, guessed), titleSuffix: "Toyota Sure chính hãng, bảo hành", otoListingType: "vip_first" }));
  const [mode, setMode] = useState("review");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [listings, setListings] = useState([]);

  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));

  const reload = async () => {
    try {
      setListings(await getListingsForCar(car.id));
    } catch (error) {
      setMessage("⚠️ Chưa đọc được bảng site_listings: " + error.message + " (ông đã chạy file SQL 20261215_site_listings.sql chưa?)");
    }
  };

  useEffect(() => {
    reload();
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [car.id]);

  const handleAI = async () => {
    setBusy("ai");
    setMessage("");
    try {
      const text = await generateListingDescription(car, form);
      if (text) setForm((prev) => ({ ...prev, description: text }));
    } catch (error) {
      setMessage("❌ AI lỗi: " + error.message);
    } finally {
      setBusy("");
    }
  };

  const handleSend = async () => {
    setBusy("send");
    setMessage("");
    const results = [];
    try {
      if (!chosen.length) throw new Error("Ông chọn ít nhất 1 trang.");
      for (const site of chosen) {
        try {
          await createSiteListing({ car, site, mode, form });
          results.push(`✅ ${SITE_LABELS[site]}: đã gửi`);
        } catch (error) {
          results.push(`❌ ${SITE_LABELS[site]}: ${error.message}`);
        }
      }
      setMessage(results.join("\n") + `\nTiện ích ở máy nhà sẽ ${mode === "auto" ? "tự đăng" : "điền xong rồi chờ ông bấm Đăng"} lần lượt từng trang (khi máy đang bật).`);
      await reload();
    } catch (error) {
      setMessage("❌ " + error.message);
    } finally {
      setBusy("");
    }
  };

  const handleCancel = async (listing) => {
    if (!window.confirm("Huỷ tin này?")) return;
    await updateListingStatus(listing, "cancelled", "⛔ Ông huỷ trên ToyotaSureHub");
    reload();
  };

  const handleRetry = async (listing) => {
    await updateListingStatus(listing, "pending", "🔁 Ông bấm Thử lại");
    reload();
  };

  const handleConfirm = async (listing) => {
    await updateListingStatus(listing, "success", "✅ Ông xác nhận tin đã lên");
    reload();
  };

  const descLength = form.description.length;

  return (
    <div style={box}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {SITES.map(({ key, ready }) => {
          const on = chosen.includes(key);
          return (
            <button
              key={key}
              type="button"
              disabled={!ready}
              onClick={() => setChosen((prev) => (on ? prev.filter((k) => k !== key) : [...prev, key]))}
              style={{
                ...btn(on ? "#e60023" : "#f1f5f9", on ? "#fff" : "#334155"),
                opacity: ready ? 1 : 0.5,
                cursor: ready ? "pointer" : "not-allowed",
              }}
            >
              {on ? "☑" : "☐"} {SITE_LABELS[key]}{ready ? "" : " (sắp có)"}
            </button>
          );
        })}
      </div>

      <div style={{ fontSize: 13, color: "#475569" }}>
        {car.brand} {car.model} {car.version} · {car.year} · {odoToKm(car.odo).toLocaleString("vi-VN")} km · {car.price} triệu · {(car.images || []).length} ảnh (Bonbanh 10 ảnh đầu, oto.com.vn & Marketplace 20 ảnh)
      </div>

      <div style={grid}>
        <Select label="Kiểu dáng" value={form.body} options={BONBANH_OPTIONS.body} onChange={set("body")} />
        <Select label="Xuất xứ" value={form.origin} options={BONBANH_OPTIONS.origin} onChange={set("origin")} />
        <Select label="Hộp số" value={form.gearbox} options={BONBANH_OPTIONS.gearbox} onChange={set("gearbox")} />
        <Select label="Nhiên liệu" value={form.fuel} options={BONBANH_OPTIONS.fuel} onChange={set("fuel")} />
        <Select label="Dẫn động" value={form.drive} options={BONBANH_OPTIONS.drive} onChange={set("drive")} />
        <label style={labelStyle}>
          Số chỗ
          <input style={inputStyle} type="number" min="2" max="50" value={form.seats} onChange={(e) => set("seats")(e.target.value)} />
        </label>
        <Select label="Màu ngoại thất" value={form.color} options={BONBANH_OPTIONS.color} onChange={set("color")} />
        <Select label="Màu nội thất" value={form.interiorColor} options={BONBANH_OPTIONS.color} onChange={set("interiorColor")} />
      </div>

      {chosen.includes("otocomvn") && (
        <div style={grid}>
          <label style={labelStyle}>
            Tiêu đề phụ oto.com.vn (sau "{car.brand} {car.model} … {car.year} -")
            <input style={inputStyle} maxLength={60} value={form.titleSuffix} onChange={(e) => set("titleSuffix")(e.target.value)} />
          </label>
          <label style={labelStyle}>
            Loại tin oto.com.vn
            <select style={inputStyle} value={form.otoListingType} onChange={(e) => set("otoListingType")(e.target.value)}>
              <option value="vip_first">Tin VIP trước, hết VIP thì Tin thường</option>
              <option value="thuong">Chỉ Tin thường</option>
            </select>
          </label>
        </div>
      )}

      <label style={labelStyle}>
        <span>
          Mô tả <span style={{ fontWeight: 400, color: descLength < 60 || descLength > 1600 ? "#dc2626" : "#64748b" }}>({descLength}/1600 ký tự, tối thiểu 60 · không ghi SĐT, không ghi giá)</span>
        </span>
        <textarea style={{ ...inputStyle, minHeight: 180, fontFamily: "inherit" }} value={form.description} onChange={(e) => set("description")(e.target.value)} />
      </label>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" style={btn("#7c3aed")} disabled={busy === "ai"} onClick={handleAI}>
          {busy === "ai" ? "⏳ AI đang viết..." : "🤖 AI viết lại mô tả"}
        </button>
        <button type="button" style={btn("#e2e8f0", "#334155")} onClick={() => setForm((prev) => ({ ...prev, description: buildListingDescription(car, prev) }))}>
          ↺ Mô tả mẫu
        </button>
      </div>

      <div style={{ display: "grid", gap: 6, fontSize: 14 }}>
        <label><input type="radio" checked={mode === "review"} onChange={() => setMode("review")} /> 👀 Điền xong <b>dừng lại</b> cho ông xem rồi tự bấm Đăng tin (nên dùng lúc đầu)</label>
        <label><input type="radio" checked={mode === "auto"} onChange={() => setMode("auto")} /> 🚀 Tự bấm Đăng tin luôn</label>
      </div>

      <button type="button" style={btn("#16a34a")} disabled={busy === "send"} onClick={handleSend}>
        {busy === "send" ? "⏳ Đang gửi..." : `📤 Gửi cho tiện ích đăng ${chosen.map((k) => SITE_LABELS[k]).join(" + ") || "…"}`}
      </button>

      {message && <div style={{ fontSize: 14, padding: 10, borderRadius: 8, background: "#f8fafc", whiteSpace: "pre-line" }}>{message}</div>}

      {listings.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <b style={{ fontSize: 14 }}>Lịch sử đăng web</b>
          {listings.map((listing) => {
            const st = LISTING_STATUS[listing.status] || { label: listing.status, color: "#334155" };
            const last = (listing.logs || []).slice(-1)[0];
            return (
              <div key={listing.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, fontSize: 13, display: "grid", gap: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <b>{listing.action === "mark_sold" ? "🔴 Chuyển Đã bán · " : listing.action === "update_price" ? `💰 Đổi giá ${listing.payload?.oldPrice} → ${listing.payload?.newPrice} tr · ` : ""}{SITE_LABELS[listing.site]}</b>
                  <span style={{ color: st.color, fontWeight: 700 }}>{st.label}</span>
                </div>
                <div style={{ color: "#64748b" }}>{new Date(listing.created_at).toLocaleString("vi-VN")}</div>
                {listing.error_reason && <div style={{ color: "#dc2626" }}>{listing.error_reason}</div>}
                {last && <div style={{ color: "#475569" }}>{last.message}</div>}
                {listing.listing_url && <a href={listing.listing_url} target="_blank" rel="noreferrer">🔗 Xem tin</a>}
                {Array.isArray(listing.payload?.lastSteps) && listing.payload.lastSteps.length > 0 && (
                  <details>
                    <summary style={{ cursor: "pointer", color: "#475569" }}>Chi tiết các bước</summary>
                    <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, margin: 0 }}>{listing.payload.lastSteps.join("\n")}</pre>
                  </details>
                )}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {(["failed", "manual_ready", "cancelled", "review"].includes(listing.status) ||
                    (listing.status === "processing" && Date.now() - new Date(listing.updated_at).getTime() > 5 * 60000)) && (
                    <button type="button" style={btn("#dbeafe", "#1e40af")} onClick={() => handleRetry(listing)}>🔁 Thử lại</button>
                  )}
                  {(listing.action || "post") === "post" && ["pending", "review", "manual_ready"].includes(listing.status) && (
                    <button type="button" style={btn("#f1f5f9", "#334155")} onClick={() => handleCancel(listing)}>Huỷ</button>
                  )}
                  {["review", "manual_ready"].includes(listing.status) && (
                    <button type="button" style={btn("#dcfce7", "#166534")} onClick={() => handleConfirm(listing)}>{listing.action === "mark_sold" ? "Đã chuyển Đã bán rồi" : listing.action === "update_price" ? "Đã đổi giá rồi" : "Tin đã lên rồi"}</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default SiteListingPanel;
