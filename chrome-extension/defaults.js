// Cài đặt mặc định — dùng chung cho nền và popup
export const DEFAULT_SETTINGS = {
  supabaseUrl: "https://vetuvraxaiycgjetelyg.supabase.co",
  supabaseKey: "",
  accountId: "",
  accountName: "",
  boundFbUid: "",          // UID Facebook (cookie c_user) đã gắn với tài khoản trên
  enabled: false,          // công tắc tổng
  activeFrom: 8,
  activeTo: 21,
  closeWindowOnSuccess: true,

  // 🧱 Tường cá nhân
  wallEnabled: true,
  dailyLimit: 3,
  gapMinMinutes: 60,
  gapMaxMinutes: 120,

  // 👥 Nhóm (1 lần đăng = nhóm chính + chia sẻ thêm N nhóm)
  groupEnabled: false,
  groupDailyLimit: 3,
  groupExtraCount: 10,
  groupGapMinMinutes: 40,
  groupGapMaxMinutes: 70,
  groupFallbackKeywords: "toyota",

  // 🌐 Web rao vặt (Bonbanh...) — công tắc riêng, không phụ thuộc công tắc Facebook
  siteEnabled: false,
  site_bonbanh: true,
  site_otocomvn: true,
  site_fb_marketplace: true,
};
