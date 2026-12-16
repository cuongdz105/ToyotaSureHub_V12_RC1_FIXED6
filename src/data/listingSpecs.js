// ==========================================================
// THÔNG SỐ MẶC ĐỊNH ĐỂ ĐĂNG WEB RAO VẶT (Bonbanh, oto.com.vn...)
// ==========================================================
// Bảng `cars` chỉ có hãng/dòng/phiên bản/năm/màu/odo/giá.
// Các web rao vặt bắt buộc thêm kiểu dáng, xuất xứ, hộp số,
// nhiên liệu, số chỗ, dẫn động → đoán theo dòng xe + phiên bản.
// Ông luôn sửa lại được trước khi gửi cho tiện ích.
// ==========================================================

// Danh sách chữ đúng như trên form Bonbanh (tiện ích dò ô theo chữ)
export const BONBANH_OPTIONS = {
  body: ["Sedan", "SUV", "Coupe", "Crossover", "Hatchback", "Convertible/Cabriolet", "Truck/Pickup", "Van/Minivan", "Wagon"],
  origin: ["Nhập khẩu", "Lắp ráp trong nước"],
  gearbox: ["Số tay", "Số tự động"],
  fuel: ["Xăng", "Dầu Diesel", "Hybrid", "Điện", "Loại khác"],
  color: ["Bạc", "Cát", "Ghi", "Hồng", "Kem", "Nâu", "Tím", "Trắng", "Vàng", "Cam", "Xanh", "Xám", "Đỏ", "Đồng", "Đen", "Nhiều màu", "Màu khác"],
  drive: ["FWD - Dẫn động cầu trước", "RWD - Dẫn động cầu sau", "4WD - Dẫn động 4 bánh", "AWD - 4 bánh toàn thời gian"],
};

const norm = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

// Thứ tự quan trọng: tên dài / đặc biệt kiểm trước
// originFrom: từ năm này trở đi là lắp ráp trong nước (null = luôn nhập khẩu)
const MODEL_SPECS = [
  { match: "yaris cross", body: "Crossover", seats: 5, drive: "FWD", originFrom: null },
  { match: "corolla cross", body: "Crossover", seats: 5, drive: "FWD", originFrom: null },
  { match: "innova cross", body: "Van/Minivan", seats: 7, drive: "FWD", originFrom: null },
  { match: "veloz", body: "Van/Minivan", seats: 7, drive: "FWD", originFrom: 2023 },
  { match: "innova", body: "Van/Minivan", seats: 8, drive: "RWD", originFrom: 1990 },
  { match: "avanza", body: "Van/Minivan", seats: 7, drive: "FWD", originFrom: null },
  { match: "altis", body: "Sedan", seats: 5, drive: "FWD", originFrom: 1990, importFrom: 2022 },
  { match: "camry", body: "Sedan", seats: 5, drive: "FWD", originFrom: 1990, importFrom: 2019 },
  { match: "vios", body: "Sedan", seats: 5, drive: "FWD", originFrom: 1990 },
  { match: "raize", body: "SUV", seats: 5, drive: "FWD", originFrom: null },
  { match: "yaris", body: "Hatchback", seats: 5, drive: "FWD", originFrom: null },
  { match: "wigo", body: "Hatchback", seats: 5, drive: "FWD", originFrom: null },
  { match: "fortuner", body: "SUV", seats: 7, drive: "RWD", originFrom: 2020, fuel: "Dầu Diesel" },
  { match: "hilux", body: "Truck/Pickup", seats: 5, drive: "RWD", originFrom: null, fuel: "Dầu Diesel" },
  { match: "prado", body: "SUV", seats: 7, drive: "4WD", originFrom: null },
  { match: "land", body: "SUV", seats: 8, drive: "4WD", originFrom: null },
  { match: "alphard", body: "Van/Minivan", seats: 7, drive: "FWD", originFrom: null },
  { match: "rush", body: "SUV", seats: 7, drive: "RWD", originFrom: null },
  { match: "hiace", body: "Van/Minivan", seats: 16, drive: "RWD", originFrom: null, fuel: "Dầu Diesel" },
];

const DRIVE_LABEL = {
  FWD: "FWD - Dẫn động cầu trước",
  RWD: "RWD - Dẫn động cầu sau",
  "4WD": "4WD - Dẫn động 4 bánh",
  AWD: "AWD - 4 bánh toàn thời gian",
};

function findSpec(model) {
  const m = norm(model);
  return MODEL_SPECS.find((spec) => m.includes(spec.match)) || null;
}

// Màu trong app (Trắng ngọc trai, Đỏ đô, Vàng cát...) → màu Bonbanh
export function toBonbanhColor(color) {
  const c = norm(color);
  if (!c) return "";
  const rules = [
    [/trang/, "Trắng"],
    [/den/, "Đen"],
    [/bac/, "Bạc"],
    [/xam|titan/, "Xám"],
    [/ghi/, "Ghi"],
    [/do/, "Đỏ"],
    [/nau/, "Nâu"],
    [/vang cat|cat/, "Cát"],
    [/vang/, "Vàng"],
    [/xanh/, "Xanh"],
    [/cam/, "Cam"],
    [/\bbe\b|kem/, "Kem"],
    [/hong/, "Hồng"],
    [/tim/, "Tím"],
    [/dong/, "Đồng"],
  ];
  for (const [re, label] of rules) if (re.test(c)) return label;
  return "Màu khác";
}

// Đoán thông số đăng tin từ dữ liệu xe
export function guessListingSpecs(car = {}) {
  const spec = findSpec(car.model) || {};
  const version = norm(car.version);
  const year = Number(car.year) || 0;

  let origin = "Nhập khẩu";
  if (spec.originFrom && year >= spec.originFrom) origin = "Lắp ráp trong nước";
  if (spec.importFrom && year >= spec.importFrom) origin = "Nhập khẩu";
  // Bản Mỹ (Camry LE/SE/XLE/XSE...) luôn là xe nhập
  if (/\b(le|se|xle|xse|us|my)\b/.test(version)) origin = "Nhập khẩu";

  let fuel = spec.fuel || "Xăng";
  if (/hev|hybrid/.test(version)) fuel = "Hybrid";
  // "2.7V", "2.7 AT" là máy xăng; "2.4", "2.8" (Fortuner/Hilux/Hiace) là máy dầu.
  // Không dùng \b sau số vì "2.7V" dính chữ ngay sau.
  else if (/xang|(^|[^\d.])2\.7/.test(version)) fuel = "Xăng";
  else if (/dau|diesel/.test(version) || (/(^|[^\d.])(2\.4|2\.5|2\.8|3\.0)/.test(version) && /fortuner|hilux|hiace/.test(norm(car.model)))) fuel = "Dầu Diesel";

  const gearbox = /\bmt\b|so san|so tay|\bm\/t\b/.test(version) ? "Số tay" : "Số tự động";

  let drive = spec.drive || "FWD";
  if (/4x4|4wd/.test(version)) drive = "4WD";
  else if (/awd/.test(version)) drive = "AWD";

  return {
    body: spec.body || "",
    origin,
    gearbox,
    fuel,
    seats: spec.seats || 5,
    drive: DRIVE_LABEL[drive],
    color: toBonbanhColor(car.color),
    interiorColor: "Đen",
  };
}

// odo trong app lưu theo VẠN km (2.5 = 25.000 km)
export function odoToKm(odo) {
  const value = Number(odo) || 0;
  return value > 0 && value < 1000 ? Math.round(value * 10000) : Math.round(value);
}

// Mô tả mẫu (không có SĐT, không có giá — Bonbanh cấm)
export function buildListingDescription(car = {}, specs = {}) {
  const km = odoToKm(car.odo);
  const name = [car.brand || "Toyota", car.model, car.version].filter(Boolean).join(" ");
  const meta = car.metadata || {};
  const lines = [
    `${name} sản xuất ${car.year || ""}, màu ${String(car.color || "").toLowerCase()}${specs.interiorColor ? ` nội thất ${specs.interiorColor.toLowerCase()}` : ""}${km ? `, đã đi ${km.toLocaleString("vi-VN")} km` : ""}.`,
    `${specs.gearbox || ""}${specs.fuel ? `, động cơ ${specs.fuel.toLowerCase()}` : ""}${specs.seats ? `, ${specs.seats} chỗ ngồi` : ""}.`,
    "Xe thuộc chương trình Toyota Sure – xe đã qua sử dụng chính hãng Toyota:",
    "- Kiểm định chất lượng 176 hạng mục theo tiêu chuẩn Toyota",
    meta.accidentFree !== false ? "- Cam kết không tai nạn, không ngập nước" : "",
    meta.engineOriginal !== false ? "- Cam kết động cơ, hộp số nguyên bản" : "",
    car.warranty ? `- Bảo hành: ${car.warranty}` : "- Bảo hành chính hãng Toyota",
    "- Hỗ trợ trả góp ngân hàng, thủ tục nhanh gọn",
    "- Hỗ trợ rút hồ sơ, sang tên đổi chủ",
    "- Có thu cũ đổi mới, định giá xe cũ tận nơi",
    "Mời quý khách qua showroom Toyota Sure xem xe và lái thử.",
  ];
  return lines.filter((line) => line && line.trim() !== ".").join("\n");
}

// Gỡ số điện thoại / giá / link khỏi mô tả (Bonbanh không duyệt tin có các thứ này)
export function sanitizeListingDescription(text) {
  return String(text || "")
    // Không ghi tên đại lý cụ thể (Bonbanh không cho) → chỉ để "Toyota Sure"
    .replace(/toyota\s+(sure\s+)?mỹ\s*đình/gi, "Toyota Sure")
    .replace(/\s*(tại|ở)?\s*mỹ\s*đình/gi, "")
    // Không nhắc cam kết odo (cả "odo chuẩn" lẫn "không cam kết số km")
    .replace(/,?\s*(cam kết\s*)?odo\s*(chuẩn|zin|nguyên bản)/gi, "")
    .replace(/(?:^|\n)[^\n]*(cam kết|đảm bảo)[^\n]*(odo|số km|công tơ|đồng hồ km)[^\n]*/gi, "")
    .replace(/(\+?84|0)[\s.\-]?\d{2,3}[\s.\-]?\d{3}[\s.\-]?\d{3,4}/g, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b\d{2,4}(?:[.,]\d{3})*\s*(?:triệu|tr|tỷ|vnđ|vnd)\b/gi, "")
    .replace(/(?:^|\n)[^\n]*(?:giá|liên hệ|hotline|zalo)\s*[:\-][^\n]*/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
