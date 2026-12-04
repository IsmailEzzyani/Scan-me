-- Background job queue. Slow jobs (emails, photo resizing, message dispatch, retention) -> worker. Idempotent. (queue + horizontal scaling)
-- Independent of scheduled_messages (customer messaging); this is a generic worker queue. FOR UPDATE SKIP LOCKED for multi-worker.

create table public.job_queue (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  type text not null,                 -- email | photo-resize | dispatch-message | custom...
  payload jsonb not null default '{}'::jsonb,  -- no PII in logs; payload may carry what worker needs (not logged)
  status text not null default 'queued' check (status in ('queued','processing','done','failed','dead')),
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  max_attempts int not null default 5,
  idempotency_key text,               -- unique when present; prevents duplicate enqueue
  last_error text,
  locked_at timestamptz,
  locked_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index job_queue_idempotency_idx on public.job_queue(idempotency_key) where idempotency_key is not null;
create index job_queue_due_idx on public.job_queue(status, run_at);
create index job_queue_type_idx on public.job_queue(type, status);

alter table public.job_queue enable row level security; -- service_role only; no anon/auth policy
drop trigger if exists set_updated_at on public.job_queue;
create trigger set_updated_at before update on public.job_queue for each row execute function public.set_updated_at();

-- atomic claim for multi-worker horizontal scaling
create or replace function public.claim_jobs(p_type text, p_limit int, p_worker text)
returns setof public.job_queue language plpgsql as $$
begin
  return query
  with picked as (
    select id from public.job_queue
    where status = 'queued' and run_at <= now() and (p_type is null or type = p_type)
    order by run_at
    for update skip locked
    limit p_limit
  )
  update public.job_queue q
    set status='processing', locked_at=now(), locked_by=p_worker, attempts=q.attempts+1, updated_at=now()
  from picked where q.id = picked.id
  returning q.*;
end; $$;

-- separate database + read replicas + shards are documented in docs/SCALING.md (no code change needed; env-driven DSNs).
