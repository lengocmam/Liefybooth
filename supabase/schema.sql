-- ==============================================================================
-- LEAFYBOOTH v4 PRODUCTION SUPABASE DATABASE SCHEMA
-- Hỗ trợ: Profiles, Moments (Photobooth Strip + Patterns + Stickers), Friendships,
-- Reactions, Co-op Photobooth 2+2 Rooms, Community Frames, Push Tokens & Realtime
-- Chạy script này tại: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ==============================================================================

-- 1. BẢNG HỒ SƠ NGƯỜI DÙNG (PROFILES)
create table if not exists public.profiles (
  id text primary key,
  phone text unique not null,
  name text not null,
  username text unique not null,
  avatar_letter text default 'L',
  avatar_color text default '#C8F135',
  role_description text default 'Thành viên LeafyBooth 🌱',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_profiles_username on public.profiles(lower(username));
create index if not exists idx_profiles_phone on public.profiles(phone);

alter table public.profiles enable row level security;

drop policy if exists "Cho phép mọi người đọc hồ sơ profiles" on public.profiles;
drop policy if exists "Cho phép người dùng tạo hoặc cập nhật hồ sơ" on public.profiles;

-- Người dùng đã đăng nhập có thể tìm kiếm & xem hồ sơ cơ bản để kết bạn
create policy "profiles_select_authenticated"
  on public.profiles for select
  using (auth.role() = 'authenticated' or auth.uid()::text = id);

-- Chỉ chính chủ mới được tạo / cập nhật hồ sơ của mình
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid()::text = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid()::text = id)
  with check (auth.uid()::text = id);

-- ==============================================================================
-- 2. BẢNG BẠN BÈ & LỜI MỜI KẾT BẠN (FRIENDSHIPS)
-- ==============================================================================
create table if not exists public.friendships (
  id uuid default gen_random_uuid() primary key,
  requester_id text not null references public.profiles(id) on delete cascade,
  addressee_id text not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

create index if not exists idx_friendships_requester on public.friendships(requester_id, status);
create index if not exists idx_friendships_addressee on public.friendships(addressee_id, status);

alter table public.friendships enable row level security;

-- Helper kiểm tra quan hệ bạn bè đã chấp nhận giữa 2 user
create or replace function public.are_friends(user_a text, user_b text)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and (
        (f.requester_id = user_a and f.addressee_id = user_b)
        or (f.requester_id = user_b and f.addressee_id = user_a)
      )
  );
$$;

drop policy if exists "friendships_select_own" on public.friendships;
drop policy if exists "friendships_insert_requester" on public.friendships;
drop policy if exists "friendships_update_participant" on public.friendships;
drop policy if exists "friendships_delete_participant" on public.friendships;

create policy "friendships_select_own"
  on public.friendships for select
  using (auth.uid()::text = requester_id or auth.uid()::text = addressee_id);

create policy "friendships_insert_requester"
  on public.friendships for insert
  with check (auth.uid()::text = requester_id);

create policy "friendships_update_participant"
  on public.friendships for update
  using (auth.uid()::text = requester_id or auth.uid()::text = addressee_id);

create policy "friendships_delete_participant"
  on public.friendships for delete
  using (auth.uid()::text = requester_id or auth.uid()::text = addressee_id);

-- ==============================================================================
-- 3. BẢNG KHOẢNH KHẮC & DẢI PHOTOBOOTH (USER_MOMENTS)
-- ==============================================================================
create table if not exists public.user_moments (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  image_url text not null,
  type text default 'strip', -- 'strip' | 'locket' | 'video' | 'coop'
  caption text default '',
  strip_photos jsonb default '[]'::jsonb,
  frame_color text,
  frame_name text,
  layout text,
  filter text default 'original',
  pattern text,
  edge_style text,
  seal_stamp text,
  washi_tape_style text,
  gradient_theme text,
  custom_text text,
  stickers jsonb default '[]'::jsonb,
  text_items jsonb default '[]'::jsonb,
  recipient_ids text[] default '{}',
  is_mirrored boolean default false,
  likes integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Bổ sung cột an toàn nếu bảng user_moments đã tồn tại từ bản v1-v3
alter table public.user_moments add column if not exists strip_photos jsonb default '[]'::jsonb;
alter table public.user_moments add column if not exists frame_color text;
alter table public.user_moments add column if not exists frame_name text;
alter table public.user_moments add column if not exists layout text;
alter table public.user_moments add column if not exists filter text default 'original';
alter table public.user_moments add column if not exists pattern text;
alter table public.user_moments add column if not exists edge_style text;
alter table public.user_moments add column if not exists seal_stamp text;
alter table public.user_moments add column if not exists washi_tape_style text;
alter table public.user_moments add column if not exists gradient_theme text;
alter table public.user_moments add column if not exists custom_text text;
alter table public.user_moments add column if not exists stickers jsonb default '[]'::jsonb;
alter table public.user_moments add column if not exists text_items jsonb default '[]'::jsonb;
alter table public.user_moments add column if not exists recipient_ids text[] default '{}';
alter table public.user_moments add column if not exists is_mirrored boolean default false;

create index if not exists idx_user_moments_user_id on public.user_moments(user_id);
create index if not exists idx_user_moments_created_at on public.user_moments(created_at desc);

alter table public.user_moments enable row level security;

drop policy if exists "Cho phép mọi người đọc user_moments" on public.user_moments;
drop policy if exists "Cho phép tạo mới user_moments" on public.user_moments;
drop policy if exists "Cho phép xóa user_moments" on public.user_moments;
drop policy if exists "moments_select_friends_only" on public.user_moments;
drop policy if exists "moments_insert_own" on public.user_moments;
drop policy if exists "moments_delete_own" on public.user_moments;

-- Chỉ chính chủ hoặc bạn bè đã kết bạn (và nằm trong danh sách người nhận nếu có chỉ định) mới xem được
create policy "moments_select_friends_only"
  on public.user_moments for select
  using (
    auth.uid()::text = user_id
    or (
      public.are_friends(auth.uid()::text, user_id)
      and (
        coalesce(array_length(recipient_ids, 1), 0) = 0
        or auth.uid()::text = any(recipient_ids)
      )
    )
  );

create policy "moments_insert_own"
  on public.user_moments for insert
  with check (auth.uid()::text = user_id);

create policy "moments_delete_own"
  on public.user_moments for delete
  using (auth.uid()::text = user_id);

-- ==============================================================================
-- 4. BẢNG PHẢN ỨNG EMOJI THỜI GIAN THỰC (MOMENT_REACTIONS)
-- ==============================================================================
create table if not exists public.moment_reactions (
  moment_id text not null references public.user_moments(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  emoji text not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (moment_id, user_id)
);

alter table public.moment_reactions enable row level security;

drop policy if exists "reactions_select_visible" on public.moment_reactions;
drop policy if exists "reactions_upsert_own" on public.moment_reactions;
drop policy if exists "reactions_delete_own" on public.moment_reactions;

create policy "reactions_select_visible"
  on public.moment_reactions for select
  using (
    exists (
      select 1 from public.user_moments m
      where m.id = moment_id
        and (m.user_id = auth.uid()::text or public.are_friends(auth.uid()::text, m.user_id))
    )
  );

create policy "reactions_upsert_own"
  on public.moment_reactions for all
  using (auth.uid()::text = user_id)
  with check (auth.uid()::text = user_id);

-- ==============================================================================
-- 5. BẢNG PHÒNG CHỤP CO-OP 2+2 TỪ XA & ALBUM CHUNG (COOP_ROOMS)
-- ==============================================================================
create table if not exists public.coop_rooms (
  id text primary key,
  join_code text unique not null,
  name text not null,
  mode text not null default 'shared' check (mode in ('shared', 'album')),
  backdrop_color text default '#FFD93D',
  pattern text,
  creator_id text not null references public.profiles(id) on delete cascade,
  max_members integer default 4,
  members jsonb default '[]'::jsonb,
  sheet_slots jsonb default '[]'::jsonb,
  strips jsonb default '[]'::jsonb,
  status text default 'active' check (status in ('active', 'archived')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_coop_rooms_join_code on public.coop_rooms(upper(join_code));

alter table public.coop_rooms enable row level security;

drop policy if exists "coop_rooms_select_authenticated" on public.coop_rooms;
drop policy if exists "coop_rooms_insert_authenticated" on public.coop_rooms;
drop policy if exists "coop_rooms_update_authenticated" on public.coop_rooms;

create policy "coop_rooms_select_authenticated"
  on public.coop_rooms for select
  using (auth.role() = 'authenticated');

create policy "coop_rooms_insert_authenticated"
  on public.coop_rooms for insert
  with check (auth.uid()::text = creator_id);

create policy "coop_rooms_update_authenticated"
  on public.coop_rooms for update
  using (auth.role() = 'authenticated');

-- ==============================================================================
-- 6. BẢNG CHỢ KHUNG CỘNG ĐỒNG (COMMUNITY_FRAMES) & PUSH TOKENS
-- ==============================================================================
create table if not exists public.community_frames (
  id text primary key,
  author_id text not null references public.profiles(id) on delete cascade,
  author_name text not null,
  name text not null,
  category text default 'life4cuts',
  background_color text not null,
  pattern text,
  config jsonb default '{}'::jsonb,
  uses_count integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.community_frames enable row level security;

drop policy if exists "community_frames_select_all" on public.community_frames;
drop policy if exists "community_frames_insert_own" on public.community_frames;

create policy "community_frames_select_all"
  on public.community_frames for select
  using (true);

create policy "community_frames_insert_own"
  on public.community_frames for insert
  with check (auth.uid()::text = author_id);

create table if not exists public.push_tokens (
  user_id text not null references public.profiles(id) on delete cascade,
  expo_push_token text primary key,
  platform text default 'ios',
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.push_tokens enable row level security;

drop policy if exists "push_tokens_manage_own" on public.push_tokens;

create policy "push_tokens_manage_own"
  on public.push_tokens for all
  using (auth.uid()::text = user_id)
  with check (auth.uid()::text = user_id);

-- ==============================================================================
-- 7. BẬT SUPABASE REALTIME CHO CÁC BẢNG XÃ HỘI & CO-OP
-- ==============================================================================
do $$
begin
  alter publication supabase_realtime add table public.user_moments;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.moment_reactions;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.friendships;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.coop_rooms;
exception when duplicate_object then null;
end $$;

-- ==============================================================================
-- 8. STORAGE BUCKET LƯU TRỮ ẢNH & VIDEO (BOOTH-ASSETS) + GIỚI HẠN FILE
-- ==============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'booth-assets',
  'booth-assets',
  true,
  36700160, -- Tối đa 35MB trên bucket (ảnh giới hạn 3MB ở client, video 15s tối đa 35MB)
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
)
on conflict (id) do update
set file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Cho phép tải lên booth-assets" on storage.objects;
drop policy if exists "Cho phép xem công khai booth-assets" on storage.objects;
drop policy if exists "storage_upload_authenticated" on storage.objects;
drop policy if exists "storage_read_public" on storage.objects;

create policy "storage_upload_authenticated"
  on storage.objects for insert
  with check (bucket_id = 'booth-assets' and auth.role() = 'authenticated');

create policy "storage_read_public"
  on storage.objects for select
  using (bucket_id = 'booth-assets');

-- ==============================================================================
-- 9. BẢNG CẤU HÌNH TỪ XA (APP_CONFIG) & POSTGRESQL TRIGGERS CHỐNG SPAM PRODUCTION
-- Cho phép điều chỉnh giới hạn, bật chế độ Beta/Bảo trì ngay trên Supabase Dashboard
-- mà không cần build lại ứng dụng.
-- ==============================================================================
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.app_config enable row level security;

drop policy if exists "app_config_select_public" on public.app_config;
create policy "app_config_select_public"
  on public.app_config for select
  using (true);

insert into public.app_config (key, value)
values (
  'production_limits',
  '{
    "max_friends": 20,
    "daily_moment_limit": 30,
    "post_cooldown_seconds": 10,
    "max_active_coop_rooms": 3,
    "max_image_upload_bytes": 3145728,
    "invite_only_mode": false,
    "maintenance_mode": false,
    "maintenance_message": "LeafyBooth đang bảo trì nâng cấp máy chủ, bạn vui lòng quay lại sau ít phút nhé 🌿"
  }'::jsonb
)
on conflict (key) do nothing;

-- Helper đọc 1 khóa số nguyên từ app_config với giá trị mặc định an toàn
create or replace function public.get_limit_int(limit_key text, fallback_val integer)
returns integer
language sql
stable
security definer
as $$
  select coalesce(
    (select (value ->> limit_key)::integer from public.app_config where key = 'production_limits'),
    fallback_val
  );
$$;

-- Trigger 1: Chống spam đăng ảnh liên tục (Cooldown 10s + Tối đa 30 bài / 24h)
create or replace function public.enforce_moment_rate_limits()
returns trigger
language plpgsql
security definer
as $$
declare
  v_cooldown integer := public.get_limit_int('post_cooldown_seconds', 10);
  v_daily_limit integer := public.get_limit_int('daily_moment_limit', 30);
  v_recent_count integer;
  v_daily_count integer;
begin
  -- Kiểm tra cooldown giữa 2 lần đăng
  select count(*) into v_recent_count
  from public.user_moments
  where user_id = new.user_id
    and created_at > now() - make_interval(secs => v_cooldown);

  if v_recent_count > 0 then
    raise exception 'RATE_LIMIT_COOLDOWN: Vui lòng chờ % giây trước khi đăng khoảnh khắc tiếp theo.', v_cooldown;
  end if;

  -- Kiểm tra hạn mức trong 24 giờ gần nhất
  select count(*) into v_daily_count
  from public.user_moments
  where user_id = new.user_id
    and created_at > now() - interval '24 hours';

  if v_daily_count >= v_daily_limit then
    raise exception 'RATE_LIMIT_DAILY: Bạn đã đạt hạn mức % khoảnh khắc trong 24 giờ.', v_daily_limit;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_moment_rate_limits on public.user_moments;
create trigger trg_enforce_moment_rate_limits
  before insert on public.user_moments
  for each row execute function public.enforce_moment_rate_limits();

-- Trigger 2: Giới hạn cứng số bạn thân (mặc định tối đa 20 bạn)
create or replace function public.enforce_friendship_max_limit()
returns trigger
language plpgsql
security definer
as $$
declare
  v_max_friends integer := public.get_limit_int('max_friends', 20);
  v_req_count integer;
  v_addr_count integer;
begin
  if new.status = 'accepted' and (tg_op = 'INSERT' or old.status <> 'accepted') then
    select count(*) into v_req_count
    from public.friendships
    where status = 'accepted'
      and (requester_id = new.requester_id or addressee_id = new.requester_id);

    select count(*) into v_addr_count
    from public.friendships
    where status = 'accepted'
      and (requester_id = new.addressee_id or addressee_id = new.addressee_id);

    if v_req_count >= v_max_friends or v_addr_count >= v_max_friends then
      raise exception 'FRIEND_LIMIT_REACHED: Mỗi tài khoản chỉ kết nối tối đa % bạn thân.', v_max_friends;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_friendship_max_limit on public.friendships;
create trigger trg_enforce_friendship_max_limit
  before insert or update on public.friendships
  for each row execute function public.enforce_friendship_max_limit();

-- Trigger 3: Giới hạn số phòng Co-op đang mở trong 24h (mặc định tối đa 3 phòng/user)
create or replace function public.enforce_coop_room_limit()
returns trigger
language plpgsql
security definer
as $$
declare
  v_max_rooms integer := public.get_limit_int('max_active_coop_rooms', 3);
  v_active_count integer;
begin
  select count(*) into v_active_count
  from public.coop_rooms
  where creator_id = new.creator_id
    and status = 'active'
    and created_at > now() - interval '24 hours';

  if v_active_count >= v_max_rooms then
    raise exception 'COOP_ROOM_LIMIT: Bạn chỉ có thể mở tối đa % phòng Co-op cùng lúc trong 24 giờ.', v_max_rooms;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_coop_room_limit on public.coop_rooms;
create trigger trg_enforce_coop_room_limit
  before insert on public.coop_rooms
  for each row execute function public.enforce_coop_room_limit();
