import { useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { getStoreSnapshot, subscribe } from "../services/appDataStore";

// "also": những trang con không có trong menu nhưng thuộc về mục này.
const MENU = [
  {
    items: [
      { to: "/", label: "Dashboard", icon: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z" },
    ],
  },
  {
    title: "Xe",
    items: [
      { to: "/cars", also: ["/edit"], label: "Quản lý xe", icon: "M4 16v-4l2-6h12l2 6v4zM4 12h16M7 16v2M17 16v2" },
      { to: "/purchase-leads", label: "Thu mua xe", icon: "M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM16 16l5 5" },
      { to: "/customers", label: "Khách hàng", icon: "M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM4 20c1-4 4-5 8-5s7 1 8 5" },
    ],
  },
  {
    title: "Đăng bài",
    items: [
      { to: "/facebook/queue", label: "Hàng chờ", showFailed: true, icon: "M4 6h11M4 12h11M4 18h7M18 9v6l4-3z" },
      { to: "/campaign", also: ["/facebook/post"], label: "Chiến dịch", icon: "M4 10v4h4l9 5V5l-9 5zM20 10v4" },
      { to: "/content-library", label: "Thư viện bài mẫu", icon: "M5 4h5v16H5zM10 4h5v16h-5zM16 5h3l2 15h-3z" },
      { to: "/facebook/groups", label: "Nhóm Facebook", icon: "M9 5a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM3 19c0-4 3-5 6-5s6 1 6 5M16 6a3 3 0 0 1 0 5M18 14c2 1 3 2 3 5" },
      { to: "/facebook/accounts", label: "Tài khoản đăng", icon: "M4 5h16v14H4zM9 9a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM6 16h6M15 10h3M15 14h3" },
    ],
  },
  {
    title: "Theo dõi",
    items: [
      { to: "/report", label: "Báo cáo", icon: "M5 20v-9M12 20V4M19 20v-6" },
      { to: "/settings", label: "Cài đặt", icon: "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4" },
    ],
  },
];

function isActive({ to, also = [] }, pathname) {
  if (to === "/") return pathname === "/";
  return [to, ...also].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  );
}

function Sidebar({ isOpen, onClose }) {
  const { pathname } = useLocation();
  const { queue } = useSyncExternalStore(subscribe, getStoreSnapshot, getStoreSnapshot);
  const failedCount = queue.filter((job) => job.status === "failed").length;

  return (
    <aside className={`sidebar${isOpen ? " open" : ""}`}>
      <h2>ToyotaSureHub</h2>

      <nav aria-label="Menu chính">
        {MENU.map((group) => (
          <div className="sidebar-group" key={group.title || "main"}>
            {group.title && <div className="sidebar-group-title">{group.title}</div>}

            {group.items.map((item) => {
              const active = isActive(item, pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onClose}
                  className={`sidebar-link${active ? " active" : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={item.icon} />
                  </svg>
                  <span>{item.label}</span>
                  {item.showFailed && failedCount > 0 && (
                    <span className="sidebar-badge" aria-label={`${failedCount} việc lỗi`}>
                      {failedCount > 99 ? "99+" : failedCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

export default Sidebar;
