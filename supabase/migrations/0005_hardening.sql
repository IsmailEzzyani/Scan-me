-- Hardening migration: wallet token revocation, atomic OTP attempt increment, and message_log idempotency guard.

alter table public.customers
  add column if not exists wallet_token_version int not null default 1;

create or replace function public.increment_otp_attempts(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare next_attempts int;
begin
  update public.otp_requests
     set attempts = attempts + 1
   where id = p_id
   returning attempts into next_attempts;
  return next_attempts;
end; $$;

revoke all on function public.increment_otp_attempts(uuid) from public, anon, authenticated;
grant execute on function public.increment_otp_attempts(uuid) to service_role;

create unique index if not exists message_log_sent_idempotency_idx
  on public.message_log(idempotency_key)
  where idempotency_key is not null and status in ('sent', 'delivered', 'read');
