// ==========================================================
// HÀNG CHỜ CHUNG — gom 2 bảng vào 1 danh sách
//   facebook_queue : nhóm, tường cá nhân, fanpage
//   site_listings  : Bonbanh, oto.com.vn, FB Marketplace
// ==========================================================

import { supabase } from "../lib/supabase";
import { getStoreState, mapQueue, setStoreData } from "./appDataStore";
import {
  confirmManualPosted,
  getJobTargetUrl,
  publishPageJob,
  reloadQueueJob,
  removeQueueJob,
  updateQueueJob,
} from "./facebookPostingQueueService";
import { getQueueFixAction } from "./facebookQueueErrorService";
import { loadGroups, updateGroup } from "./facebookGroupService";
import { updateListingStatus } from "./siteListingService";

export const STATES = {
  failed: "Lỗi",
  action: "Chờ ông xử lý",
  running: "Đang làm",
  waiting: "Chờ",
  scheduled: "Hẹn giờ",
  done: "Xong",
  skipped: "Bỏ qua",
};

export const PLACES = {
  group: "Nhóm Facebook",
  profile: "Tường cá nhân",
  page: "Fanpage",
  fb_marketplace: "Marketplace",
  bonbanh: "Bonbanh",
  otocomvn: "Oto.com.vn",
};

const DB_STATE = {
  pending: "waiting",
  waiting: "waiting",
  processing: "running",
  running: "running",
  review: "action",
  manual_ready: "action",
  success: "done",
  failed: "failed",
  cancelled: "skipped",
};

const time = (value) => (value ? new Date(value).getTime() || 0 : 0);

function facebookState(job, now) {
  // Tiện ích bỏ qua vì hôm nay xe đã có trong nhóm → không phải lỗi
  if (job.status === "failed" && /^bỏ qua/i.test(job.errorReason || "")) return "skipped";
  if (job.status === "pending" && time(job.scheduledAt) > now) return "scheduled";
  return DB_STATE[job.status] || "waiting";
}

export function countFailedJobs({ queue = [], siteListings = [] }) {
  return (
    queue.filter((job) => facebookState(job, 0) === "failed").length +
    siteListings.filter((row) => row.status === "failed").length
  );
}

function carName(car, fallback = {}) {
  const source = car || fallback;
  const name = [source.model, source.version, source.year].filter(Boolean).join(" ");
  return name || "Xe đã xoá";
}

function fromFacebook(job, cars, now) {
  const state = facebookState(job, now);
  const error = job.errorReason || job.error?.reason || (typeof job.error === "string" ? job.error : "");
  const finishedAt = job.result?.completedAt || job.updatedAt || job.createdAt;
  return {
    key: `fb-${job.id}`,
    source: "facebook",
    raw: job,
    place: PLACES[job.targetType] ? job.targetType : "group",
    state,
    carId: job.carId,
    car: carName(cars.get(String(job.carId))),
    account: job.account?.name || "",
    accountId: job.accountId,
    target: job.targetType === "group" ? job.group?.name || "Không rõ nhóm" : job.result?.pageName || "",
    note: state === "scheduled" && error ? "Sẽ tự thử lại" : "",
    reason: ["failed", "action", "scheduled", "skipped"].includes(state) ? error : "",
    at: time(state === "scheduled" ? job.scheduledAt : state === "waiting" ? job.createdAt : finishedAt),
    shared: job.result?.sharedGroups || [],
    url: state === "done" ? job.result?.permalink || "" : "",
    openUrl: getJobTargetUrl(job),
    logs: (job.logs || []).map((log) =>
      typeof log === "string" ? { text: log, at: 0 } : { text: log.message || "", at: time(log.timestamp) }
    ),
    mergeKey: job.targetType === "group" && job.campaignId && ["waiting", "done", "skipped"].includes(state)
      ? `${job.campaignId}|${job.accountId}|${state}`
      : null,
  };
}

function fromSite(row, cars) {
  const state = DB_STATE[row.status] || "waiting";
  const payload = row.payload || {};
  const action = row.action || "post";
  return {
    key: `site-${row.id}`,
    source: "site",
    raw: row,
    place: row.site,
    state,
    carId: row.car_id,
    car: carName(cars.get(String(row.car_id)), payload),
    account: "",
    accountId: null,
    target: "",
    note: action === "mark_sold" ? "Chuyển Đã bán" : action === "update_price" ? `Đổi giá ${payload.oldPrice} → ${payload.newPrice} triệu` : "Đăng tin",
    reason: ["failed", "action", "skipped"].includes(state) ? row.error_reason || "" : "",
    at: time(state === "waiting" ? row.created_at : state === "done" ? row.posted_at || row.updated_at : row.updated_at),
    shared: [],
    url: row.listing_url || "",
    openUrl: row.listing_url || "",
    logs: (row.logs || []).map((log) => ({ text: log.message || "", at: time(log.at) })),
    steps: payload.lastSteps || [],
    mergeKey: null,
  };
}

const ORDER = Object.keys(STATES);

// 1 việc = 1 job. Các job nhóm cùng chiến dịch + cùng trạng thái hiện chung 1 dòng.
export function buildQueueRows({ queue = [], siteListings = [], cars = [] }, now = Date.now()) {
  const carMap = new Map(cars.map((car) => [String(car.id), car]));
  const jobs = [
    ...queue.map((job) => fromFacebook(job, carMap, now)),
    ...siteListings.map((row) => fromSite(row, carMap)),
  ];

  const campaigns = new Map();
  for (const job of jobs) {
    if (job.place !== "group" || !job.raw.campaignId) continue;
    const key = `${job.raw.campaignId}|${job.accountId}`;
    const sum = campaigns.get(key) || { total: 0, done: 0 };
    sum.total += 1;
    if (job.state === "done") sum.done += 1;
    campaigns.set(key, sum);
  }

  const rows = new Map();
  for (const job of jobs) {
    const key = job.mergeKey || job.key;
    const row = rows.get(key);
    if (row) {
      row.jobs.push(job);
      row.at = job.state === "waiting" ? Math.min(row.at, job.at) : Math.max(row.at, job.at);
    } else {
      rows.set(key, {
        ...job,
        key,
        jobs: [job],
        progress: job.place === "group" ? campaigns.get(`${job.raw.campaignId}|${job.accountId}`) || null : null,
      });
    }
  }

  return [...rows.values()].sort((a, b) => {
    if (a.state !== b.state) return ORDER.indexOf(a.state) - ORDER.indexOf(b.state);
    // Việc sắp tới: cũ trước (đúng thứ tự tiện ích lấy). Việc đã qua: mới trước.
    return ["waiting", "scheduled"].includes(a.state) ? a.at - b.at : b.at - a.at;
  });
}

// ---------------- Lấy phần mới từ máy chủ ----------------

const newest = (rows, updated, created) =>
  rows.reduce((max, row) => Math.max(max, time(row[updated]), time(row[created])), 0);

function merge(current, fresh) {
  if (!fresh.length) return current;
  const byId = new Map(fresh.map((row) => [String(row.id), row]));
  const kept = current.map((row) => {
    const next = byId.get(String(row.id));
    byId.delete(String(row.id));
    return next || row;
  });
  return [...byId.values(), ...kept];
}

let syncing = null;

export function syncQueues() {
  if (!syncing) {
    syncing = doSync().finally(() => {
      syncing = null;
    });
  }
  return syncing;
}

async function doSync() {
  const state = getStoreState();
  if (!state.initialized) return { ok: true };

  const since = (rows, updated, created) =>
    new Date(newest(rows, updated, created) - 5000).toISOString();
  const changedAfter = (from) => `updated_at.gt.${from},created_at.gt.${from}`;
  const active = (rows, statuses) => rows.filter((row) => statuses.includes(row.status)).slice(0, 150).map((row) => row.id);

  const fbSince = since(state.queue, "updatedAt", "createdAt");
  const siteSince = since(state.siteListings, "updated_at", "created_at");
  // Hỏi thêm các việc đang chờ / đang làm, phòng khi nơi ghi không cập nhật updated_at
  const fbActive = active(state.queue, ["pending", "processing", "manual_ready"]);

  const [fb, fbLive, site] = await Promise.all([
    supabase.from("facebook_queue").select("*").or(changedAfter(fbSince)).limit(500),
    fbActive.length ? supabase.from("facebook_queue").select("*").in("id", fbActive) : { data: [], error: null },
    supabase.from("site_listings").select("*").or(changedAfter(siteSince)).limit(500),
  ]);

  const fbRows = [...(fb.data || []), ...(fbLive.data || [])].map(mapQueue);
  const changed = (rows, current, stamp) => {
    const known = new Map(current.map((row) => [String(row.id), row]));
    return rows.filter((row) => {
      const old = known.get(String(row.id));
      return !old || old.status !== row.status || old[stamp] !== row[stamp];
    });
  };

  const fbChanged = changed(fbRows, getStoreState().queue, "updatedAt");
  if (fbChanged.length) setStoreData("queue", merge(getStoreState().queue, fbChanged));
  const siteChanged = changed(site.data || [], getStoreState().siteListings, "updated_at");
  if (siteChanged.length) setStoreData("siteListings", merge(getStoreState().siteListings, siteChanged));

  const error = fb.error || fbLive.error || site.error;
  if (error) console.error("Đồng bộ Hàng chờ:", error);
  return { ok: !error };
}

// ---------------- Thao tác ----------------
// Luôn đọc lại việc từ máy chủ trước khi sửa: tiện ích có thể vừa đổi trạng thái.

async function freshJob(job) {
  if (job.source === "facebook") {
    const row = await reloadQueueJob(job.raw.id);
    if (!row) {
      setStoreData("queue", getStoreState().queue.filter((item) => String(item.id) !== String(job.raw.id)));
      throw new Error("Việc này đã bị xoá ở nơi khác.");
    }
    if (row.status !== job.raw.status) throw new Error("Việc này vừa đổi trạng thái. Ông xem lại rồi bấm lần nữa nhé.");
    return row;
  }
  const { data, error } = await supabase.from("site_listings").select("*").eq("id", job.raw.id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Việc này đã bị xoá ở nơi khác.");
  setStoreData("siteListings", merge(getStoreState().siteListings, [data]));
  if (data.status !== job.raw.status) throw new Error("Việc này vừa đổi trạng thái. Ông xem lại rồi bấm lần nữa nhé.");
  return data;
}

export async function retryJob(job) {
  const row = await freshJob(job);

  if (job.source === "site") {
    await updateListingStatus(row, "pending", "🔁 Ông bấm Làm lại ở Hàng chờ");
    await syncQueues();
    return "Đã đưa lại vào hàng chờ.";
  }

  if (job.place === "page") {
    const result = await publishPageJob(row.id);
    if (!result?.ok) throw new Error(result?.reason || "Không đăng được Fanpage.");
    return result.result?.scheduledFor ? "Đã hẹn giờ trên Fanpage." : "Đã đăng lên Fanpage.";
  }

  // Lỗi "chưa vào nhóm" thì tiện ích đã tắt nhóm → ông bấm Làm lại nghĩa là đã vào, bật lại
  if (getQueueFixAction(row).type === "not_member") {
    const group = loadGroups().find((item) => String(item.id) === String(row.groupId));
    if (group && group.status !== "active") await updateGroup(group.id, { status: "active" });
  }

  await updateQueueJob(row.id, {
    status: "pending",
    attempts: 0,
    scheduledAt: null,
    errorReason: "",
    error: null,
    logs: [...(row.logs || []), { message: "🔁 Ông bấm Làm lại ở Hàng chờ", timestamp: new Date().toISOString() }],
  });
  return "Đã đưa lại vào hàng chờ.";
}

export async function confirmJob(job) {
  const row = await freshJob(job);
  if (job.source === "site") {
    await updateListingStatus(row, "success", "✅ Ông xác nhận đã xong");
    await syncQueues();
  } else {
    await confirmManualPosted(row.id);
  }
  return "Đã ghi nhận là xong.";
}

// Facebook: xoá hẳn khỏi hàng chờ. Web rao vặt: chuyển sang Đã huỷ để còn lịch sử trong trang xe.
export async function dropJobs(jobs) {
  for (const job of jobs) {
    const row = await freshJob(job);
    if (job.source === "site") await updateListingStatus(row, "cancelled", "⛔ Ông huỷ ở Hàng chờ");
    else removeQueueJob(row.id);
  }
  if (jobs.some((job) => job.source === "site")) await syncQueues();
  return jobs[0].source === "site" ? "Đã huỷ." : "Đã xoá khỏi hàng chờ.";
}

