-- ==========================================================
-- ĐĂNG TIN LÊN WEB RAO VẶT (Bonbanh, oto.com.vn, FB Marketplace) — 15/12/2026
-- ==========================================================
-- Chạy 1 lần trong Supabase → SQL Editor TRƯỚC KHI deploy code mới.
-- Chạy lại nhiều lần cũng không sao (dùng IF NOT EXISTS).
--
-- Mỗi dòng = 1 lần đăng 1 xe lên 1 trang. Webapp tạo job (status pending),
-- tiện ích Chrome nhận job → mở trang → điền form + tải ảnh →
--   mode 'review': dừng lại cho ông xem và tự bấm Đăng (status review)
--   mode 'auto'  : tự bấm Đăng
-- → báo kết quả + link tin về đây.
-- ==========================================================

create table if not exists public.site_listings (
  id uuid primary key default gen_random_uuid(),

  car_id text not null,                          -- id xe trong bảng cars
  site text not null,                            -- bonbanh | otocomvn | fb_marketplace
  mode text not null default 'review',           -- review | auto
  status text not null default 'pending',

  -- Dữ liệu điền form (nhãn chữ, tiện ích tự dò đúng ô trên trang)
  payload jsonb not null default '{}'::jsonb,

  listing_url text,                              -- link tin sau khi đăng
  error_reason text,
  attempts int not null default 0,
  logs jsonb not null default '[]'::jsonb,       -- [{at, message}]

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  posted_at timestamptz
);

-- post = đăng tin mới; mark_sold = chuyển tin đã đăng về "Đã bán"; update_price = đổi giá
alter table public.site_listings
  add column if not exists action text not null default 'post';
alter table public.site_listings drop constraint if exists site_listings_action_check;
alter table public.site_listings
  add constraint site_listings_action_check
  check (action in ('post', 'mark_sold', 'update_price'));

alter table public.site_listings drop constraint if exists site_listings_site_check;
alter table public.site_listings
  add constraint site_listings_site_check
  check (site in ('bonbanh', 'otocomvn', 'fb_marketplace'));

alter table public.site_listings drop constraint if exists site_listings_status_check;
alter table public.site_listings
  add constraint site_listings_status_check
  check (status in ('pending', 'processing', 'review', 'success', 'failed', 'manual_ready', 'cancelled'));

alter table public.site_listings drop constraint if exists site_listings_mode_check;
alter table public.site_listings
  add constraint site_listings_mode_check
  check (mode in ('review', 'auto'));

create index if not exists site_listings_pick_idx
  on public.site_listings (site, status, created_at);
create index if not exists site_listings_car_idx
  on public.site_listings (car_id, created_at desc);

create or replace function public.site_listings_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists site_listings_touch on public.site_listings;
create trigger site_listings_touch
  before update on public.site_listings
  for each row execute function public.site_listings_touch();

alter table public.site_listings enable row level security;

drop policy if exists site_listings_auth_all on public.site_listings;
create policy site_listings_auth_all on public.site_listings
  for all to authenticated using (true) with check (true);
