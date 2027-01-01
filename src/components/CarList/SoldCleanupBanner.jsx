import { useEffect, useState } from "react";
import Button from "../UI/Button";
import { getSoldDaysRemaining } from "../../services/carService";
import {
  deleteExpiredSoldCars,
  enableAutoDelete,
  isAutoDeleteEnabled,
} from "../../services/soldCarCleanupService";

const box = { background: "#fff", borderRadius: 15, padding: 20, marginBottom: 20 };

export default function SoldCleanupBanner({ soldCars }) {
  const [enabled, setEnabled] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    isAutoDeleteEnabled()
      .then(setEnabled)
      .catch((error) => console.error("Không đọc được cài đặt tự xoá:", error));
  }, []);

  if (enabled === null) return null;
  if (enabled) {
    return <div style={box}>🧹 Tự xoá đang bật: xe đã bán quá 30 ngày sẽ bị xoá hẳn.</div>;
  }

  const expired = soldCars.filter((car) => getSoldDaysRemaining(car) === 0);

  async function handleApprove() {
    const ok = window.confirm(
      `⚠️ XOÁ VĨNH VIỄN ${expired.length} XE HẾT HẠN VÀ BẬT TỰ XOÁ?\n\n` +
        `Ảnh và thông tin xe sẽ mất hẳn, không lấy lại được.\n` +
        `Từ nay xe đã bán quá 30 ngày sẽ tự xoá, không hỏi lại.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      const { deleted, failed } = await deleteExpiredSoldCars(expired.map((car) => car.id));
      await enableAutoDelete();
      setEnabled(true);
      alert(`✅ Đã xoá ${deleted} xe và bật tự xoá.` + (failed ? `\n⚠️ ${failed} xe chưa xoá được, app sẽ thử lại.` : ""));
    } catch (error) {
      alert(`❌ Chưa bật được tự xoá.\n\n${error?.message || error}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ ...box, border: "2px solid #d71920" }}>
      <strong>🧹 Tự xoá xe đã bán sau 30 ngày: chưa bật</strong>
      <p style={{ margin: "10px 0" }}>
        {expired.length
          ? `${expired.length} xe dưới đây đã hết hạn và sẽ bị xoá khi ông duyệt. Xe nào muốn giữ thì bấm "Nhập lại" trước.`
          : "Hiện không có xe nào hết hạn."}
      </p>
      {expired.length > 0 && (
        <ul style={{ maxHeight: 240, overflowY: "auto", margin: "0 0 15px", paddingLeft: 20 }}>
          {expired.map((car) => (
            <li key={car.id}>
              {[car.brand, car.model, car.version, car.year, car.color].filter(Boolean).join(" ")}
              {" – bán "}
              {new Date(car.soldAt).toLocaleDateString("vi-VN")}
            </li>
          ))}
        </ul>
      )}
      <Button variant="danger" disabled={busy} onClick={handleApprove}>
        {busy ? "⏳ Đang xoá..." : expired.length ? `🗑️ Xoá ${expired.length} xe và bật tự xoá` : "Bật tự xoá"}
      </Button>
    </div>
  );
}
