-- GLE Chat, Telegram style: replies, pinned message, reactions, edits, voice notes for
-- everyone, and for GLE Movies (admin) albums of photos, any video or file, long posts
-- and link previews.

alter table public.chat_messages
  add column if not exists reply_to      bigint references public.chat_messages on delete set null,
  add column if not exists reply_preview jsonb,
  add column if not exists edited_at     timestamptz,
  add column if not exists pinned_at     timestamptz,
  add column if not exists reactions     jsonb not null default '{}'::jsonb,
  add column if not exists media         jsonb,          -- [{key,type,w,h,size,name,duration}]
  add column if not exists link_preview  jsonb;          -- {url,title,description,image,site}

create index if not exists chat_messages_pinned on public.chat_messages (pinned_at desc) where pinned_at is not null;

do $$ begin
  execute 'alter table public.chat_messages drop constraint if exists chat_messages_media_type_check';
  execute $c$alter table public.chat_messages add constraint chat_messages_media_type_check
    check (media_type is null or media_type in ('image', 'video', 'audio', 'file'))$c$;
  execute 'alter table public.chat_messages drop constraint if exists chat_body_len';
  execute $c$alter table public.chat_messages add constraint chat_body_len check (
    deleted_at is not null
    or ((media_key is not null or media is not null) and char_length(body) <= 4000)
    or char_length(body) between 1 and 4000)$c$;
end $$;

-- Reactions: one per person per message; counts are copied onto the message so
-- everyone sees them change live.
create table if not exists public.chat_reactions (
  message_id bigint not null references public.chat_messages on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.chat_reactions enable row level security;
drop policy if exists chat_reactions_own on public.chat_reactions;
create policy chat_reactions_own on public.chat_reactions for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------- sending
create or replace function public.chat_clean(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(replace(coalesce(t, ''), E'\r', ''), '[ \t]+', ' ', 'g'), E'\n{3,}', E'\n\n', 'g'))
$$;

create or replace function public.send_chat2(
  p_body text default '', p_spoiler boolean default false, p_reply_to bigint default null,
  p_media jsonb default null, p_link jsonb default null)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare
  uid   uuid := auth.uid();
  b     text := public.chat_clean(p_body);
  admin boolean := public.has_role('admin');
  name  text;
  bdg   text;
  item  jsonb;
  n     int := coalesce(jsonb_array_length(case when jsonb_typeof(p_media) = 'array' then p_media end), 0);
  rep   public.chat_messages;
  rp    jsonb;
  first jsonb;
  row   public.chat_messages;
begin
  if uid is null then raise exception 'Sign in to chat.'; end if;
  if exists (select 1 from public.chat_bans where user_id = uid and (until is null or until > now())) then
    raise exception 'You can’t send messages in the chat right now.';
  end if;
  if b = '' and n = 0 then raise exception 'Type a message first.'; end if;
  if char_length(b) > (case when admin then 4000 else 500 end) then
    raise exception 'Messages can be up to % characters.', case when admin then 4000 else 500 end;
  end if;

  -- attachments
  if n > 0 then
    if n > 10 then raise exception 'Up to 10 files at a time.'; end if;
    for item in select * from jsonb_array_elements(p_media) loop
      if coalesce(item->>'type', '') not in ('image', 'video', 'audio', 'file') then raise exception 'bad file'; end if;
      if admin then
        if coalesce(item->>'key', '') !~ '^chat/[A-Za-z0-9._/-]+$' then raise exception 'bad file'; end if;
      else
        -- viewers: one voice note of theirs, nothing else
        if n <> 1 or item->>'type' <> 'audio'
           or coalesce(item->>'key', '') !~ ('^chat/voice/' || uid::text || '/[A-Za-z0-9._-]+$') then
          raise exception 'Only GLE Movies can post pictures, videos and files.';
        end if;
        if coalesce((item->>'duration')::int, 0) > 300 then raise exception 'Voice messages can be up to 5 minutes.'; end if;
      end if;
    end loop;
  end if;

  if not admin then
    if exists (select 1 from public.chat_messages where user_id = uid and created_at > now() - interval '3 seconds') then
      raise exception 'Slow down a little – wait a few seconds.';
    end if;
    if b ~* '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|ug|io|me|co|xyz|info|link|app)\M)' then
      raise exception 'Links aren’t allowed in the chat.';
    end if;
    if b ~ '\+?\d[\d \-]{7,}\d' then raise exception 'Phone numbers aren’t allowed in the chat.'; end if;
  end if;

  -- reply: keep a short quote so it shows even if the original scrolls away
  if p_reply_to is not null then
    select * into rep from public.chat_messages where id = p_reply_to and deleted_at is null;
    if found then
      rp := jsonb_build_object('author', rep.author, 'text',
        case when rep.body <> '' then left(rep.body, 120)
             when coalesce(rep.media->0->>'type', rep.media_type) = 'audio' then '🎤 Voice message'
             when coalesce(rep.media->0->>'type', rep.media_type) = 'video' then '🎬 Video'
             when coalesce(rep.media->0->>'type', rep.media_type) = 'file' then '📎 File'
             else '🖼 Photo' end);
    else
      p_reply_to := null;
    end if;
  end if;

  select coalesce(nullif(p.username, ''), nullif(p.display_name, ''), 'viewer') into name from public.profiles p where p.id = uid;
  bdg := case when admin then 'admin' else nullif(public.current_plan(), 'free') end;
  first := case when n > 0 then p_media->0 end;

  insert into public.chat_messages (user_id, author, badge, body, spoiler, reply_to, reply_preview, media, link_preview,
                                    media_key, media_type, media_w, media_h, media_size)
  values (uid, coalesce(name, 'viewer'), bdg, b, coalesce(p_spoiler, false), p_reply_to, rp,
          case when n > 0 then p_media end,
          case when admin and jsonb_typeof(p_link) = 'object' then p_link end,
          -- older app versions only know one picture/video per message
          case when first->>'type' in ('image', 'video') then first->>'key' end,
          case when first->>'type' in ('image', 'video') then first->>'type' end,
          nullif((first->>'w')::int, 0), nullif((first->>'h')::int, 0), (first->>'size')::bigint)
  returning * into row;
  return row;
end $$;

-- ---------------------------------------------------------------- reactions
create or replace function public.react_chat(p_id bigint, p_emoji text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cur text; counts jsonb;
begin
  if uid is null then raise exception 'Sign in to react.'; end if;
  if p_emoji is not null and p_emoji not in ('👍', '❤️', '😂', '🔥', '😮', '😢', '🙏', '👏') then raise exception 'bad reaction'; end if;
  select emoji into cur from public.chat_reactions where message_id = p_id and user_id = uid;
  if p_emoji is null or cur = p_emoji then
    delete from public.chat_reactions where message_id = p_id and user_id = uid;
  else
    insert into public.chat_reactions (message_id, user_id, emoji) values (p_id, uid, p_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
  select coalesce(jsonb_object_agg(emoji, n), '{}'::jsonb) into counts
    from (select emoji, count(*) n from public.chat_reactions where message_id = p_id group by emoji) x;
  update public.chat_messages set reactions = counts where id = p_id;
  return counts;
end $$;

-- ---------------------------------------------------------------- pin / edit / delete own
create or replace function public.admin_chat_pin(p_id bigint, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'admin only' using errcode = '42501'; end if;
  if p_on then
    update public.chat_messages set pinned_at = null where pinned_at is not null and id <> p_id;
    update public.chat_messages set pinned_at = now() where id = p_id and deleted_at is null;
  else
    update public.chat_messages set pinned_at = null where id = p_id;
  end if;
end $$;

create or replace function public.edit_chat(p_id bigint, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare b text := public.chat_clean(p_body); m public.chat_messages;
begin
  if not public.has_role('admin') then raise exception 'Only GLE Movies can edit messages.' using errcode = '42501'; end if;
  select * into m from public.chat_messages where id = p_id and deleted_at is null;
  if not found then raise exception 'Message not found.'; end if;
  if b = '' and m.media is null and m.media_key is null then raise exception 'Type a message first.'; end if;
  update public.chat_messages set body = left(b, 4000), edited_at = now() where id = p_id;
end $$;

-- Anyone can delete their own message.
create or replace function public.delete_own_chat(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  update public.chat_messages set deleted_at = now(), body = '', pinned_at = null
   where id = p_id and user_id = auth.uid() and deleted_at is null;
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function public.send_chat2(text, boolean, bigint, jsonb, jsonb), public.react_chat(bigint, text),
  public.admin_chat_pin(bigint, boolean), public.edit_chat(bigint, text), public.delete_own_chat(bigint) from public, anon;
grant execute on function public.send_chat2(text, boolean, bigint, jsonb, jsonb), public.react_chat(bigint, text),
  public.admin_chat_pin(bigint, boolean), public.edit_chat(bigint, text), public.delete_own_chat(bigint) to authenticated;
