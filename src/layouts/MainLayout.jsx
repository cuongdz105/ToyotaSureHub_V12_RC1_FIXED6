import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import { runAutoDelete } from "../services/soldCarCleanupService";

function MainLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Tự xoá xe đã bán quá 30 ngày: lúc mở app và mỗi 6 giờ nếu để app mở
  useEffect(() => {
    void runAutoDelete();
    const timer = setInterval(runAutoDelete, 6 * 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="app-layout">
      <button
        type="button"
        className="hamburger-btn"
        onClick={() => setSidebarOpen(true)}
      >
        ☰
      </button>

      <div
        className={`sidebar-overlay${sidebarOpen ? " open" : ""}`}
        onClick={() => setSidebarOpen(false)}
      />

      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}

export default MainLayout;