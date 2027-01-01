import { supabase } from "../lib/supabase";
import { SOLD_STATUS, SOLD_RETENTION_DAYS } from "./carSupabaseService";
import { deleteCar } from "./carService";

// Tự xoá hẳn xe "Đã bán" quá hạn lưu (ảnh + thông tin xe).
// Chỉ chạy sau khi người dùng duyệt lần đầu. Cờ bật lưu theo tài khoản
// (Supabase Auth user_metadata) nên duyệt 1 lần dùng cho mọi máy.

const FLAG = "autoDeleteSoldCars";
let running = false;

function cutoffIso() {
  return new Date(Date.now() - SOLD_RETENTION_DAYS * 86400000).toISOString();
}

export async function isAutoDeleteEnabled() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data?.user?.user_metadata?.[FLAG] === true;
}

export async function enableAutoDelete() {
  const { error } = await supabase.auth.updateUser({ data: { [FLAG]: true } });
  if (error) throw error;
}

// Hỏi thẳng Supabase, không dùng dữ liệu đang mở trên màn hình (có thể đã cũ).
// Xe không rõ ngày bán (sold_at trống) không bao giờ bị tự xoá.
async function fetchExpiredIds(onlyId = null) {
  let query = supabase
    .from("cars")
    .select("id")
    .eq("status", SOLD_STATUS)
    .not("sold_at", "is", null)
    .lt("sold_at", cutoffIso());
  if (onlyId) query = query.eq("id", onlyId);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((row) => row.id);
}

// Xoá các xe quá hạn. Truyền ids để chỉ xoá trong danh sách đã duyệt.
export async function deleteExpiredSoldCars(ids = null) {
  const result = { deleted: 0, failed: 0 };
  if (running) return result;
  running = true;
  try {
    const allowed = ids && new Set(ids.map(String));
    const expired = (await fetchExpiredIds()).filter((id) => !allowed || allowed.has(String(id)));
    for (const id of expired) {
      try {
        // Kiểm tra lại ngay trước khi xoá, phòng khi xe vừa được sửa ở máy khác
        if (!(await fetchExpiredIds(id)).length) continue;
        // Queue trước, Campaign sau (khoá ngoại)
        for (const table of ["facebook_queue", "facebook_campaigns"]) {
          const { error } = await supabase.from(table).delete().eq("car_id", id);
          if (error) throw error;
        }
        await deleteCar(id);
        result.deleted += 1;
      } catch (error) {
        result.failed += 1;
        console.error("Tự xoá xe đã bán lỗi:", id, error);
      }
    }
    return result;
  } finally {
    running = false;
  }
}

export async function runAutoDelete() {
  try {
    if (await isAutoDeleteEnabled()) await deleteExpiredSoldCars();
  } catch (error) {
    console.error("Tự xoá xe đã bán lỗi:", error);
  }
}
