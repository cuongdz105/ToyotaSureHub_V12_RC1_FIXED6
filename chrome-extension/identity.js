// ==========================================================
// NHẬN DIỆN FACEBOOK ĐANG ĐỨNG TÊN TRONG CHROME NÀY
// ==========================================================
// Cookie c_user = nick cá nhân đang đăng nhập.
// Cookie i_user = chỉ có khi đã CHUYỂN sang fanpage (ID của fanpage).
// Facebook đăng bài bằng i_user nếu có → phải ưu tiên i_user.

async function readCookie(name) {
  for (const url of ["https://www.facebook.com", "https://web.facebook.com"]) {
    try {
      const cookie = await chrome.cookies.get({ url, name });
      if (cookie?.value) return cookie.value;
    } catch { /* bỏ qua */ }
  }
  return "";
}

export async function getFbIdentity() {
  const userUid = await readCookie("c_user");
  if (!userUid) return { uid: "", isPage: false };
  const pageUid = await readCookie("i_user");
  const isPage = Boolean(pageUid) && pageUid !== userUid;
  return { uid: isPage ? pageUid : userUid, isPage };
}
