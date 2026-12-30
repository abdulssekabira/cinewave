/** Common slips when typing the big email providers. People sign up without a confirmation email, so catch these early. */
const TYPOS: Record<string, string> = {
  'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com', 'gmail.comm': 'gmail.com',
  'gmail.vom': 'gmail.com', 'gmail.cim': 'gmail.com', 'gmai.com': 'gmail.com', 'gmial.com': 'gmail.com', 'gmal.com': 'gmail.com',
  'gmil.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.ug': 'gmail.com',
  'gemail.com': 'gmail.com', 'yahoo.con': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com',
  'hotmail.con': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmal.com': 'hotmail.com',
  'outlook.con': 'outlook.com', 'outlok.com': 'outlook.com', 'icloud.con': 'icloud.com',
};

/** What's wrong with a typed email, in plain words, or null when it looks fine. */
export function emailProblem(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!/^[a-z0-9_%+'-]+(\.[a-z0-9_%+'-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(email)) {
    return 'That email doesn’t look right. Check it and try again.';
  }
  const at = email.lastIndexOf('@');
  const name = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (TYPOS[domain]) return `Did you mean ${name}@${TYPOS[domain]}? Check your email and try again.`;
  if (domain === 'gmail.com') {
    const box = name.split('+')[0]!.replace(/\./g, '');
    // Gmail's own rules: 6 to 30 letters and numbers.
    if (!/^[a-z0-9]{6,30}$/.test(box)) return 'That Gmail address doesn’t exist. Check the part before @gmail.com.';
  }
  return null;
}
