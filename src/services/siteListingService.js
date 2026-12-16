// ==========================================================
// ĐĂNG TIN WEB RAO VẶT — tạo job cho tiện ích Chrome
// ==========================================================
// Bảng: site_listings (xem supabase/migrations/20261215_site_listings.sql)
// ==========================================================

import { supabase } from "../lib/supabase";
import { runAI } from "../ai/engine/aiEngine";
import { getAITaskConfig } from "../ai/engine/taskConfig";
import { odoToKm, sanitizeListingDescription, guessListingSpecs, buildListingDescription } from "../data/listingSpecs";

export const SITE_LABELS = {
  bonbanh: "Bonbanh",
  otocomvn: "oto.com.vn",
  fb_marketplace: "FB Marketplace",
};

export const LISTING_STATUS = {
  pending: { label: "⏳ Chờ tiện ích", color: "#64748b" },
  processing: { label: "🤖 Đang điền form", color: "#2563eb" },
  review: { label: "👀 Đã điền xong – chờ ông bấm Đăng", color: "#d97706" },
  success: { label: "✅ Đã đăng", color: "#16a34a" },
  failed: { label: "❌ Lỗi", color: "#dc2626" },
  manual_ready: { label: "🟠 Ông kiểm tra giúp", color: "#ea580c" },
  cancelled: { label: "⛔ Đã huỷ", color: "#94a3b8" },
};

export async function getListingsForCar(carId) {
  const { data, error } = await supabase
    .from("site_listings")
    .select("*")
    .eq("car_id", String(carId))
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
}

export async function createSiteListing({ car, site, mode, form }) {
  // Không cho tạo trùng khi job cũ của cùng xe + cùng trang còn đang chạy
  const { data: running, error: runningError } = await supabase
    .from("site_listings")
    .select("id,status")
    .eq("car_id", String(car.id))
    .eq("site", site)
    .eq("action", "post")
    .in("status", ["pending", "processing", "review"]);
  if (runningError) throw runningError;
  if (running?.length) {
    throw new Error(`Xe này đang có 1 tin ${SITE_LABELS[site]} chưa xong. Ông xử lý (hoặc huỷ) tin đó trước.`);
  }

  const description = sanitizeListingDescription(form.description);
  if (description.length < 60) throw new Error("Mô tả phải dài ít nhất 60 ký tự.");
  if (description.length > 1600) throw new Error(`Mô tả dài ${description.length} ký tự, tối đa 1600.`);

  const payload = {
    brand: car.brand || "Toyota",
    model: car.model || "",
    version: car.version || "",
    year: Number(car.year) || null,
    km: odoToKm(car.odo),
    price: Number(car.price) || 0,           // triệu
    body: form.body,
    origin: form.origin,
    gearbox: form.gearbox,
    fuel: form.fuel,
    seats: Number(form.seats) || null,
    drive: form.drive,
    color: form.color,
    interiorColor: form.interiorColor,
    description,
    titleSuffix: String(form.titleSuffix || "").trim().slice(0, 60),
    otoListingType: form.otoListingType === "thuong" ? "thuong" : "vip_first",
    imageUrls: (car.images || []).map((img) => img.url || img.preview).filter((u) => /^https?:\/\//.test(u || "")),
  };

  if (!payload.imageUrls.length) throw new Error("Xe chưa có ảnh trên ToyotaSureHub.");
  if (!payload.price) throw new Error("Xe chưa có giá.");

  const { data, error } = await supabase
    .from("site_listings")
    .insert({
      car_id: String(car.id),
      site,
      action: "post",
      mode,
      status: "pending",
      payload,
      logs: [{ at: new Date().toISOString(), message: `📝 Tạo tin ${SITE_LABELS[site]} (${mode === "auto" ? "tự đăng" : "điền xong chờ ông bấm Đăng"})` }],
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateListingStatus(listing, status, message) {
  const logs = [...(listing.logs || []), { at: new Date().toISOString(), message }];
  const patch = { status, logs };
  if (status === "success") patch.posted_at = new Date().toISOString();
  const { error } = await supabase.from("site_listings").update(patch).eq("id", listing.id);
  if (error) throw error;
}

// AI viết mô tả cho web rao vặt (model rẻ, output ngắn)
export async function generateListingDescription(car, specs) {
  const km = odoToKm(car.odo);
  const meta = car.metadata || {};
  const prompt = `Viết phần MÔ TẢ cho tin rao bán ô tô cũ trên trang Bonbanh.com.

Thông tin xe:
- Xe: ${car.brand || "Toyota"} ${car.model} ${car.version || ""}, sản xuất ${car.year}
- Màu ngoại thất: ${car.color || "?"}; nội thất: ${specs.interiorColor || "?"}
- Đã đi: ${km ? km.toLocaleString("vi-VN") + " km" : "?"}
- ${specs.gearbox}, ${specs.fuel}, ${specs.seats} chỗ, ${specs.origin}
- Bảo hành: ${car.warranty || "Toyota Sure"}; pháp lý: ${car.legal || "?"}
- Cam kết: ${meta.accidentFree !== false ? "không tai nạn, " : ""}${meta.floodFree !== false ? "không ngập nước, " : ""}${meta.engineOriginal !== false ? "động cơ hộp số nguyên bản" : ""}
- Ghi chú của người bán: ${car.notes || "(không có)"}
- Người bán: Toyota Sure (xe đã qua sử dụng chính hãng Toyota, kiểm định 176 hạng mục)

QUY ĐỊNH BẮT BUỘC (vi phạm là tin bị từ chối):
- Tiếng Việt CÓ DẤU, giọng tư vấn chuyên nghiệp, chân thật
- Dài 400–900 ký tự, chia dòng ngắn, có thể dùng gạch đầu dòng "-"
- TUYỆT ĐỐI KHÔNG ghi số điện thoại, Zalo, email, link, địa chỉ web
- TUYỆT ĐỐI KHÔNG ghi giá xe hay con số tiền
- KHÔNG ghi tên đại lý, showroom hay địa chỉ cụ thể (không ghi "Mỹ Đình"); chỉ nói chung là "Toyota Sure"
- KHÔNG nhắc gì đến odo / số km trên đồng hồ ngoài con số km đã đi (không viết "odo chuẩn", không viết "không cam kết odo")
- Không viết hoa toàn bộ, không dùng biểu tượng cảm xúc, không câu quảng cáo lố
- Chỉ trả về nội dung mô tả, không tiêu đề, không giải thích`;

  const config = getAITaskConfig("listing-description");
  const result = await runAI(prompt, car, config);
  return sanitizeListingDescription(result);
}


// Xe chuyển "Đã bán" → tạo job cho tiện ích chuyển tin trên các trang về Đã bán.
// Chỉ tạo cho trang nào xe đã từng đăng thành công. Lỗi thì bỏ qua (không chặn việc bán xe).
export async function queueMarkSold(carId) {
  try {
    const { data, error } = await supabase
      .from("site_listings")
      .select("*")
      .eq("car_id", String(carId))
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = data || [];
    const created = [];
    const { data: carRow } = await supabase.from("cars").select("brand,model,version,year,price").eq("id", carId).maybeSingle();
    for (const site of Object.keys(SITE_LABELS)) {
      let posted = rows.find((r) => r.site === site && (r.action || "post") === "post" && r.status === "success");
      // Bonbanh / oto.com.vn tìm được tin theo dòng xe + năm + giá → xe đăng tay từ trước cũng chuyển được
      if (!posted && (site === "bonbanh" || site === "otocomvn") && carRow) {
        posted = { id: null, listing_url: null, payload: { ...carRow, searchOnly: true } };
      }
      if (!posted) continue;
      const already = rows.find((r) => r.site === site && r.action === "mark_sold" && ["pending", "processing", "review", "success"].includes(r.status));
      if (already) continue;
      // Tin đăng còn đang chờ ở trang khác thì huỷ luôn
      const { error: insertError } = await supabase.from("site_listings").insert({
        car_id: String(carId),
        site,
        action: "mark_sold",
        mode: "auto",
        status: "pending",
        listing_url: posted.listing_url || null,
        payload: { ...posted.payload, ...(carRow ? { price: carRow.price } : {}), imageUrls: [], description: "", postedListingId: posted.id, listingUrl: posted.listing_url || "" },
        logs: [{ at: new Date().toISOString(), message: `🔴 Xe đã bán → chuyển tin ${SITE_LABELS[site]} về Đã bán` }],
      });
      if (!insertError) created.push(site);
    }
    // Tin chưa đăng xong thì huỷ, khỏi đăng xe đã bán
    await supabase
      .from("site_listings")
      .update({ status: "cancelled", error_reason: "Xe đã bán" })
      .eq("car_id", String(carId))
      .eq("action", "post")
      .in("status", ["pending"]);
    return created;
  } catch (error) {
    console.warn("queueMarkSold:", error.message);
    return [];
  }
}

// Thêm xe mới có tick "Đăng lên ..." → tự tạo tin cho tiện ích
// Thông số đoán theo dòng xe, mô tả nhờ AI viết (lỗi thì dùng mô tả mẫu).
export async function autoListNewCar(car, sites = [], mode = "review") {
  if (!sites.length) return [];
  const specs = guessListingSpecs(car);
  let description = "";
  try {
    description = await generateListingDescription(car, specs);
  } catch (error) {
    console.warn("AI mô tả lỗi, dùng mô tả mẫu:", error.message);
  }
  if (!description || description.length < 60) description = buildListingDescription(car, specs);

  const form = { ...specs, description, titleSuffix: "Toyota Sure chính hãng, bảo hành", otoListingType: "vip_first" };
  const results = [];
  for (const site of sites) {
    try {
      await createSiteListing({ car, site, mode, form });
      results.push(`✅ ${SITE_LABELS[site]}: đã gửi cho tiện ích`);
    } catch (error) {
      results.push(`❌ ${SITE_LABELS[site]}: ${error.message}`);
    }
  }
  return results;
}


// Đổi giá xe trên ToyotaSureHub → tạo job cho tiện ích đổi giá trên Bonbanh / oto.com.vn
// (Marketplace chỉ ghi số đầu tiên của giá nên không cần đổi). Lỗi thì bỏ qua.
export async function queuePriceUpdate(carId, oldPrice, newPrice) {
  oldPrice = Number(oldPrice) || 0;
  newPrice = Number(newPrice) || 0;
  if (!newPrice || oldPrice === newPrice) return [];
  try {
    const { data, error } = await supabase
      .from("site_listings")
      .select("*")
      .eq("car_id", String(carId))
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = data || [];
    const { data: carRow } = await supabase.from("cars").select("brand,model,version,year,price,status").eq("id", carId).maybeSingle();
    if (!carRow) return [];
    const created = [];
    for (const site of ["bonbanh", "otocomvn"]) {
      const posted = rows.find((r) => r.site === site && (r.action || "post") === "post" && r.status === "success");
      // Đổi giá liên tiếp: gộp vào job đang chờ (giữ giá cũ ban đầu, lấy giá mới nhất)
      const waiting = rows.find((r) => r.site === site && r.action === "update_price" && r.status === "pending");
      if (waiting) {
        await supabase.from("site_listings").update({ payload: { ...waiting.payload, newPrice } }).eq("id", waiting.id);
        created.push(site);
        continue;
      }
      const { error: insertError } = await supabase.from("site_listings").insert({
        car_id: String(carId),
        site,
        action: "update_price",
        mode: "auto",
        status: "pending",
        listing_url: posted?.listing_url || null,
        payload: {
          ...carRow,
          oldPrice,
          newPrice,
          searchOnly: !posted,
          imageUrls: [],
          description: "",
          listingUrl: posted?.listing_url || "",
        },
        logs: [{ at: new Date().toISOString(), message: `💰 Đổi giá ${oldPrice} → ${newPrice} triệu → cập nhật ${SITE_LABELS[site]}` }],
      });
      if (!insertError) created.push(site);
    }
    return created;
  } catch (error) {
    console.warn("queuePriceUpdate:", error.message);
    return [];
  }
}
