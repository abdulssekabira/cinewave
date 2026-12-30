import { notFound } from 'next/navigation';
import type { Plan } from '@cinewave/shared';
import { fmtDateTime, requireAdmin } from '@/lib/admin';
import { ensureServerSecret } from '@/lib/server-secret';
import { pesapalSandbox } from '@/lib/pesapal';
import { formatPrice } from '@cinewave/shared';
import { PlanForm } from '@/components/admin/PlanForm';
import { AppLinkForm } from '@/components/admin/AppLinkForm';
import { ReferralForm } from '@/components/admin/ReferralForm';
import { OpenAccessForm } from '@/components/admin/OpenAccessForm';
import { PromoForm } from '@/components/admin/PromoForm';
import { ContactForm } from '@/components/admin/ContactForm';
import { MomoForm } from '@/components/admin/MomoForm';
import { serverSecret } from '@/lib/server-secret';

function plans_for_promo(p: unknown) {
  return ((p ?? []) as { id: string; name: string }[]).map((x) => ({ id: x.id, name: x.name }));
}

// Saving the app link copies the APK into storage, which can take a minute.
export const maxDuration = 300;

export default async function AdminPlans() {
  const { sb, isAdmin } = await requireAdmin();
  if (!isAdmin) notFound();
  const [{ data: p }, { data: subs }, { data: pays }, ready, { data: settings }] = await Promise.all([
    sb.from('plans').select('*').order('rank'),
    sb.from('subscriptions').select('plan_id').eq('status', 'active'),
    sb.from('payments').select('merchant_ref, plan_id, period, amount, currency, status, method, sandbox, created_at')
      .order('created_at', { ascending: false }).limit(25),
    ensureServerSecret(sb),
    sb.from('site_settings').select('key, value'),
  ]);
  const setting = (k: string) => (settings ?? []).find((r) => r.key === k)?.value ?? '';
  const [{ count: refJoined }, { count: refRewarded }] = await Promise.all([
    sb.from('profiles').select('id', { count: 'exact', head: true }).not('referred_by', 'is', null),
    sb.from('profiles').select('id', { count: 'exact', head: true }).gt('referrals_rewarded', 0),
  ]);
  const { count: promoGiven } = await sb.from('subscriptions').select('id', { count: 'exact', head: true }).like('provider_ref', 'promo-signup-%');
  const promoPlans = plans_for_promo(p);
  const sandbox = pesapalSandbox();
  const secret = serverSecret();
  const alertEmail = ready && secret ? String((await sb.rpc('server_kv_get', { s: secret, k: 'momo_alert_email' })).data ?? '') : '';
  const net = (n: 'airtel' | 'mtn') => ({
    on: setting(`momo_${n}_on`) === 'true', code: setting(`momo_${n}_code`), name: setting(`momo_${n}_name`),
    steps: setting(`momo_${n}_steps`), hasQr: Boolean(setting(`momo_${n}_qr_key`)),
  });
  const plans = (p ?? []) as Plan[];
  const count = (id: string) => (subs ?? []).filter((s) => s.plan_id === id).length;

  return (
    <>
      <div className="a-head">
        <div>
          <h1>Plans &amp; prices</h1>
          <p className="a-muted" style={{ margin: '4px 0 0' }}>
            Changes show on the website straight away. People who already paid keep what they paid for until their period ends.
          </p>
        </div>
      </div>
      <div className="a-plan-grid">
        {plans.map((plan) => <PlanForm key={plan.id} plan={plan} subscribers={count(plan.id)} />)}
      </div>
      <section className="a-card" style={{ marginTop: 24 }} id="contact">
        <h2>Contact details</h2>
        <p className="a-muted" style={{ marginTop: -4 }}>
          Shown on the Terms, Privacy, Refunds, Copyright and Contact pages (Pesapal and Google Play check these).
        </p>
        <ContactForm email={setting('contact_email')} phone={setting('contact_phone')} whatsapp={setting('contact_whatsapp')} />
      </section>
      <section className="a-card" style={{ marginTop: 24 }} id="open">
        <h2>Free until payments start</h2>
        <OpenAccessForm on={Boolean(setting('open_access_plan'))} />
      </section>
      <section className="a-card" style={{ marginTop: 24 }} id="welcome">
        <h2>Welcome offer for new accounts</h2>
        <PromoForm
          on={setting('signup_promo_on') === '1'}
          plan={setting('signup_promo_plan') || 'premium'}
          days={setting('signup_promo_days') || '30'}
          devices={setting('signup_promo_devices') || '2'}
          plans={(promoPlans ?? []) as { id: string; name: string }[]}
          given={promoGiven ?? 0}
        />
      </section>
      <section className="a-card" style={{ marginTop: 24 }} id="invites">
        <h2>Invite friends reward</h2>
        <p className="a-muted" style={{ marginTop: -4 }}>
          Each viewer has an invite link and QR code (Account → Invite friends). A friend counts when they create an account.
        </p>
        <ReferralForm
          needed={setting('referral_needed') || '2'}
          days={setting('referral_days') || '30'}
          times={setting('referral_max_rewards') || '1'}
          stats={{ joined: refJoined ?? 0, rewarded: refRewarded ?? 0 }}
        />
      </section>
      <section className="a-card" style={{ marginTop: 24 }} id="momo">
        <h2>Mobile money (merchant code)</h2>
        <p className="a-muted" style={{ marginTop: -4 }}>
          People pay your merchant code, send a screenshot and the transaction ID, and their plan starts straight away. You check the SMS on the merchant SIM in <a href="/admin/payments">Payments</a>: Confirm sends their receipt, Reject takes the time back.
        </p>
        <MomoForm airtel={net('airtel')} mtn={net('mtn')} instant={setting('momo_instant') !== 'false'} alertEmail={alertEmail} />
      </section>
      <section className="a-card" style={{ marginTop: 24 }} id="app">
        <h2>Android app download</h2>
        <p className="a-muted" style={{ marginTop: -4 }}>
          Share <b>glemovies.com/app</b>. It gives people this file and shows how to install it.
        </p>
        <AppLinkForm url={setting('android_apk_url')} version={setting('android_version')} note={setting('android_note')} />
      </section>
      <section className="a-card" style={{ marginTop: 24 }}>
        <div className="a-row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Payments</h2>
          <span className={`a-badge ${!ready ? 'warn' : sandbox ? 'muted' : 'ok'}`}>
            {!ready ? 'Not ready' : sandbox ? 'Test mode (no real money)' : 'Live'}
          </span>
        </div>
        {!ready && <p className="a-muted">Payments need the server keys in Vercel. Ask for help setting this up.</p>}
        {(pays ?? []).length === 0 ? (
          <p className="a-muted">No payments yet.</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Reference</th><th>Plan</th><th>Amount</th><th>Status</th><th>When</th></tr></thead>
              <tbody>
                {(pays ?? []).map((x) => (
                  <tr key={x.merchant_ref}>
                    <td><b>{x.merchant_ref}</b>{x.sandbox && <small>test</small>}</td>
                    <td>{x.plan_id} · 1 {x.period}</td>
                    <td>{formatPrice(x.amount, x.currency)}<small>{x.method ?? ''}</small></td>
                    <td><span className={`a-badge ${x.status === 'completed' ? 'ok' : x.status === 'pending' ? 'muted' : 'warn'}`}>{x.status}</span></td>
                    <td className="a-muted">{fmtDateTime(x.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="a-muted" style={{ marginTop: 16 }}>
        Which films each plan unlocks is set per film (Films → “Who can watch”). A higher plan always includes everything below it.
      </p>
    </>
  );
}
