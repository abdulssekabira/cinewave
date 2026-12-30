import 'server-only';
import { resolve4, resolveMx } from 'node:dns/promises';
import { emailProblem } from '@cinewave/shared';

const missing = (e: unknown) => ['ENOTFOUND', 'ENODATA'].includes((e as { code?: string })?.code ?? '');

/** Checks a sign-up email: spelling first, then that its domain can receive mail. A slow or failed lookup never blocks anyone. */
export async function checkSignupEmail(raw: string): Promise<string | null> {
  const problem = emailProblem(raw);
  if (problem) return problem;
  const domain = raw.trim().toLowerCase().split('@').pop()!;
  const lookup = (async () => {
    try {
      const mx = await resolveMx(domain);
      // A single empty record means "this domain takes no mail".
      return mx.some((r) => r.exchange && r.exchange !== '.');
    } catch (e) {
      if (!missing(e)) return true;
      try { return (await resolve4(domain)).length > 0; } catch (e2) { return !missing(e2); }
    }
  })();
  const ok = await Promise.race([lookup, new Promise<boolean>((r) => setTimeout(() => r(true), 2500))]);
  return ok ? null : `“${domain}” can’t receive email. Check the part after the @.`;
}
