import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getStoreSnapshot, subscribe } from "../services/appDataStore";
import { getPostingReports } from "../services/reportService";
import {
  PLACES,
  STATES,
  buildQueueRows,
  confirmJob,
  dropJobs,
  retryJob,
  syncQueues,
} from "../services/queueCenterService";
import "./QueueCenter.css";

const PAGE_SIZE = 50;
const WIDE = "(min-width: 1100px)";

const startOfToday = () => new Date().setHours(0, 0, 0, 0);

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const clock = date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return value >= startOfToday() && value < startOfToday() + 86400000
    ? clock
    : `${clock} ${date.getDate()}/${date.getMonth() + 1}`;
}

function useWide() {
  const query = useMemo(() => window.matchMedia(WIDE), []);
  return useSyncExternalStore(
    (notify) => {
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => query.matches
  );
}

function Progress({ row }) {
  if (row.progress?.total > 1) return <>{row.progress.done}/{row.progress.total} bài xong</>;
  return row.source === "site" ? <>{row.note}</> : <>1 bài</>;
}

function Status({ state, note }) {
  return <span className={`qc-status qc-${state}`}>{note || STATES[state]}</span>;
}

function Detail({ row, busy, onRun }) {
  const job = row.jobs[0];
  const many = row.jobs.length > 1;
  const isSite = row.source === "site";
  const canRetry = !many && ["failed", "action", "skipped"].includes(row.state);
  const canPublishPage = !many && row.place === "page" && row.raw.status === "pending";
  const canConfirm = !many && row.state === "action";
  const isSitePost = isSite && (row.raw.action || "post") === "post";
  const canDrop = isSite
    ? isSitePost && ["waiting", "action", "failed"].includes(row.state)
    : row.state !== "running" && row.state !== "done";

  const retry = () => {
    const warnings = [];
    if (row.place === "page") warnings.push("Bài sẽ được đăng lên Fanpage ngay bây giờ.");
    else if (row.state === "action") warnings.push("Ông đã kiểm tra là bài CHƯA lên chưa? Nếu bài đã lên rồi, làm lại sẽ bị đăng trùng.");
    if (warnings.length && !window.confirm(warnings.join("\n"))) return;
    onRun(() => retryJob(job));
  };

  const drop = () => {
    const text = isSite
      ? "Huỷ việc này?"
      : many
        ? `Xoá cả ${row.jobs.length} bài này khỏi hàng chờ?`
        : "Xoá bài này khỏi hàng chờ?";
    if (window.confirm(text)) onRun(() => dropJobs(row.jobs));
  };

  return (
    <div className="qc-detail-body">
      <div>
        <h2>{row.car}</h2>
        <p className="qc-muted">
          {[PLACES[row.place], row.account, !many && row.target].filter(Boolean).join(" · ")}
        </p>
        <Status state={row.state} note={row.note === "Sẽ tự thử lại" ? row.note : ""} />
      </div>

      {row.reason && <p className={`qc-reason qc-reason-${row.state}`}>{row.reason}</p>}

      {row.state === "action" && !row.reason && (
        <p className="qc-reason qc-reason-action">
          {isSite
            ? "Tin đã điền xong. Ông mở cửa sổ Chrome đang để sẵn, kiểm tra rồi bấm Đăng."
            : "Bài này đang chờ ông đăng tay trên Facebook."}
        </p>
      )}

      {(row.url || (row.state === "action" && row.openUrl)) && (
        <a className="qc-link" href={row.url || row.openUrl} target="_blank" rel="noreferrer">
          {row.url ? "Mở bài đã đăng" : "Mở Facebook để kiểm tra"}
        </a>
      )}

      {many ? (
        <div>
          <h3>{row.jobs.length} bài</h3>
          <ul className="qc-groups">
            {row.jobs.map((item) => (
              <li key={item.key}>
                {item.openUrl ? (
                  <a href={item.openUrl} target="_blank" rel="noreferrer">{item.target}</a>
                ) : (
                  item.target
                )}
                {item.shared.length > 0 && <span className="qc-muted"> + chia sẻ thêm {item.shared.length} nhóm</span>}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        row.logs.length > 0 && (
          <div>
            <h3>Nhật ký</h3>
            <ul className="qc-log">
              {row.logs.slice(-12).map((log, index) => (
                <li key={index}>
                  <time>{formatTime(log.at)}</time>
                  <span>{log.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      {row.steps?.length > 0 && (
        <details>
          <summary>Chi tiết các bước</summary>
          <pre>{row.steps.join("\n")}</pre>
        </details>
      )}

      <div className="qc-actions">
        {canConfirm && (
          <button type="button" className="qc-btn qc-primary" disabled={busy} onClick={() => onRun(() => confirmJob(job))}>
            {row.raw.action === "mark_sold" ? "Đã chuyển Đã bán rồi" : row.raw.action === "update_price" ? "Đã đổi giá rồi" : "Bài đã lên rồi"}
          </button>
        )}
        {(canRetry || canPublishPage) && (
          <button type="button" className={`qc-btn${canConfirm ? "" : " qc-primary"}`} disabled={busy} onClick={retry}>
            {canPublishPage ? "Đăng ngay" : "Làm lại"}
          </button>
        )}
        {canDrop && (
          <button type="button" className="qc-btn qc-danger" disabled={busy} onClick={drop}>
            {isSite ? "Huỷ việc" : "Xoá việc"}
          </button>
        )}
      </div>
    </div>
  );
}

function QueueCenter() {
  const snapshot = useSyncExternalStore(subscribe, getStoreSnapshot, getStoreSnapshot);
  const [params] = useSearchParams();
  const wide = useWide();

  const [state, setState] = useState("all");
  const [place, setPlace] = useState("all");
  const [showOld, setShowOld] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const focusId = params.get("focusJobId");
  const [selected, setSelected] = useState(focusId ? `fb-${focusId}` : null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [today, setToday] = useState([]);
  const [now, setNow] = useState(() => Date.now());

  const refresh = async () => {
    const result = await syncQueues();
    setNow(Date.now());
    return result;
  };

  useEffect(() => {
    void syncQueues();
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const { queue, siteListings, cars, accounts } = snapshot;
  const rows = useMemo(
    () => buildQueueRows({ queue, siteListings, cars }, now),
    [queue, siteListings, cars, now]
  );

  // Việc đã xong / bỏ qua từ hôm trước thì ẩn cho gọn
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const visible = rows.filter(
    (row) =>
      (place === "all" || row.place === place) &&
      (showOld || !["done", "skipped"].includes(row.state) || row.at >= midnight)
  );
  const count = (key) =>
    visible.reduce((sum, row) => sum + (key === "all" || row.state === key ? row.jobs.length : 0), 0);
  const filtered = state === "all" ? visible : visible.filter((row) => row.state === state);
  const shown = filtered.slice(0, limit);

  const current =
    filtered.find((row) => row.key === selected || row.jobs.some((job) => job.key === selected)) ||
    (wide ? filtered[0] : null);

  // Số nhóm đã lên hôm nay theo nick: lấy từ Báo cáo (xoá việc ở đây không làm mất số)
  const doneCount = queue.filter((job) => job.status === "success").length;
  useEffect(() => {
    let stopped = false;
    getPostingReports(new Date(midnight).toISOString()).then((data) => {
      if (!stopped) setToday(data);
    });
    return () => {
      stopped = true;
    };
  }, [doneCount, midnight]);

  const nicks = accounts
    .filter((account) => account.status === "active")
    .map((account) => {
      const own = (job) => String(job.accountId) === String(account.id);
      const reports = today.filter((row) => String(row.account_id) === String(account.id));
      return {
        id: account.id,
        name: account.name,
        groups: reports.filter((row) => (row.target_type || "group") === "group").length,
        others: reports.filter((row) => row.target_type && row.target_type !== "group").length,
        failed: rows.filter((row) => row.state === "failed" && own(row)).length,
        running: rows.some((row) => row.state === "running" && own(row)),
        waiting: rows.filter((row) => row.state === "waiting" && own(row)).reduce((sum, row) => sum + row.jobs.length, 0),
      };
    });

  const run = async (action) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await action() });
    } catch (error) {
      setMessage({ ok: false, text: error?.message || "Không làm được, ông thử lại nhé." });
    } finally {
      setBusy(false);
      setNow(Date.now());
    }
  };

  const handleRefresh = () =>
    run(async () => {
      const result = await refresh();
      if (!result.ok) throw new Error("Chưa lấy được dữ liệu mới. Ông kiểm tra mạng rồi thử lại.");
      return "Đã cập nhật.";
    });

  return (
    <div className="content qc">
      <header className="qc-head">
        <div>
          <h1>Hàng chờ</h1>
          <p className="qc-muted">Tự cập nhật mỗi 30 giây</p>
        </div>
        <div className="qc-head-actions">
          <button type="button" className="qc-btn" disabled={busy} onClick={handleRefresh}>Cập nhật ngay</button>
          <Link className="qc-btn" to="/facebook/queue/dang-tay">Đăng tay Facebook</Link>
          <Link className="qc-btn qc-primary" to="/cars">Chọn xe để đăng</Link>
        </div>
      </header>

      {nicks.length > 0 && (
        <section className="qc-nicks" aria-label="Các nick đăng bài">
          {nicks.map((nick) => (
            <div className="qc-nick" key={nick.id}>
              <div className="qc-nick-top">
                <strong>{nick.name}</strong>
                <span className={nick.failed ? "qc-text-failed" : nick.running ? "qc-text-running" : "qc-muted"}>
                  {nick.running ? "Đang đăng" : nick.failed ? `${nick.failed} lỗi` : nick.waiting ? `${nick.waiting} bài chờ` : "Không có việc"}
                </span>
              </div>
              <span className="qc-muted">
                Hôm nay lên {nick.groups} nhóm{nick.others > 0 && `, ${nick.others} bài tường/trang`}
              </span>
            </div>
          ))}
        </section>
      )}

      <div className="qc-filters">
        {["all", ...Object.keys(STATES)].map((key) => {
          const total = count(key);
          if (key === "skipped" && !total && state !== key) return null;
          return (
            <button
              type="button"
              key={key}
              className={`qc-chip${state === key ? " on" : ""}`}
              aria-pressed={state === key}
              onClick={() => {
                setState(key);
                setLimit(PAGE_SIZE);
              }}
            >
              {key === "all" ? "Tất cả" : STATES[key]} <strong>{total}</strong>
            </button>
          );
        })}
      </div>

      <div className="qc-tools">
        <label>
          Nơi đăng
          <select value={place} onChange={(event) => setPlace(event.target.value)}>
            <option value="all">Tất cả</option>
            {Object.entries(PLACES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="qc-check">
          <input type="checkbox" checked={showOld} onChange={(event) => setShowOld(event.target.checked)} />
          Hiện cả việc xong hôm trước
        </label>
      </div>

      <p className={`qc-message${message ? (message.ok ? " ok" : " bad") : ""}`} aria-live="polite">{message?.text}</p>

      <div className="qc-main">
        <div className="qc-list">
          {shown.length === 0 && (
            <p className="qc-empty">
              {state === "failed" ? "Không có việc nào lỗi." : "Không có việc nào ở đây. Ông bấm Chọn xe để đăng để thêm việc mới."}
            </p>
          )}
          {shown.map((row) => {
            const active = current?.key === row.key;
            return (
              <div key={row.key} className={`qc-item${active ? " on" : ""}`}>
                <button
                  type="button"
                  className="qc-row"
                  aria-expanded={wide ? undefined : active}
                  aria-pressed={wide ? active : undefined}
                  onClick={() => setSelected(active && !wide ? null : row.key)}
                >
                  <span className="qc-time">{formatTime(row.at)}</span>
                  <span className="qc-car">{row.car}</span>
                  <span className="qc-place">
                    {PLACES[row.place]}
                    <small>{[row.account, row.place === "group" && row.jobs.length === 1 && row.target].filter(Boolean).join(" · ")}</small>
                  </span>
                  <span className="qc-progress"><Progress row={row} /></span>
                  <Status state={row.state} note={row.note === "Sẽ tự thử lại" ? row.note : ""} />
                  {!wide && row.reason && !active && <span className={`qc-row-reason${["skipped", "scheduled"].includes(row.state) ? " muted" : ""}`}>{row.reason}</span>}
                </button>
                {!wide && active && <Detail row={row} busy={busy} onRun={run} />}
              </div>
            );
          })}
          {filtered.length > limit && (
            <button type="button" className="qc-btn qc-more" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Xem thêm {Math.min(PAGE_SIZE, filtered.length - limit)} dòng
            </button>
          )}
        </div>

        {wide && current && (
          <aside className="qc-detail" aria-label="Chi tiết việc">
            <Detail key={current.key} row={current} busy={busy} onRun={run} />
          </aside>
        )}
      </div>
    </div>
  );
}

export default QueueCenter;
