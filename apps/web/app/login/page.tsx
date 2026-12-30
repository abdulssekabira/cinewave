import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getOpenPlan, getSignupPromo } from '@cinewave/shared';
import { AuthForm } from '@/components/AuthForm';
import { VerifyEmailForm } from '@/components/VerifyEmailForm';
import { getPendingSignup } from '@/lib/pending-signup';
import { createClient, getUser } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Sign in' };

type Props = { searchParams: Promise<{ mode?: string; next?: string; error?: string; ref?: string; edit?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const sp = await searchParams;
  const mode = sp.mode === 'signup' || sp.mode === 'reset' ? sp.mode : 'signin';
  const next = sp.next?.startsWith('/') && !sp.next.startsWith('//') ? sp.next : '/';
  if (sp.mode === 'verify') {
    // Already confirmed (for example by tapping the button in the email): carry on.
    if ((await getUser()).user) redirect(next);
    const pending = await getPendingSignup();
    if (!pending) redirect('/login');
    return (
      <div className="auth-wrap">
        <VerifyEmailForm email={pending.email} next={next} />
      </div>
    );
  }
  // "Wrong email? Change it": keep what they already typed.
  const edit = mode === 'signup' && sp.edit ? await getPendingSignup() : null;
  const refCode = (sp.ref ?? (await cookies()).get('gle_ref')?.value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || undefined;
  const promo = mode === 'signup' ? await getSignupPromo(await createClient()).catch(() => null) : null;
  const open = mode === 'signup' && !promo ? await getOpenPlan(await createClient()).catch(() => null) : null;
  return (
    <div className="auth-wrap">
      <div>
        {open && (
          <div className="promo-banner" role="note">
            <b>🎬 Free to watch for now</b>
            <span>Create your account and start watching straight away. No payment needed.</span>
          </div>
        )}
        {promo && (
          <div className="promo-banner" role="note">
            <b>🎉 Welcome offer</b>
            <span>Sign up today and get <strong>{promo.days} days of {promo.planName}</strong> free on up to {promo.devices} devices. No payment needed.</span>
          </div>
        )}
        {sp.error && (
          <div className="form-msg error" style={{ maxWidth: 400 }}>
            If you just confirmed your email, you&apos;re all set: sign in below. If you were resetting your password, request a new link.
          </div>
        )}
        <AuthForm mode={mode} next={next} refCode={refCode} name={edit?.name} username={edit?.username} />
      </div>
    </div>
  );
}
