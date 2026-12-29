/** Before signing up: tells people a confirmation email is coming, with a small copy of how it looks. */
export function ConfirmEmailNote() {
  return (
    <div className="mailnote" role="note">
      <b>📧 After signing up, check your email</b>
      <p>
        We’ll send you an email from <strong>GLE Movies</strong>. Type the <strong>code</strong> from it on the next screen and you’re in.
        Can’t find it? Contact GLE Movies on the help line <a href="tel:+256752084812"><strong>+256 752 084 812</strong></a>.
      </p>
      <div className="mailnote-mail" aria-hidden="true">
        <div className="mailnote-subject">Confirm your GLE Movies account</div>
        <div className="mailnote-from"><span className="mailnote-dot" /> GLE Movies <small>to me</small></div>
        <div className="mailnote-card">
          <div className="mailnote-logo"><span>GLE</span> MOVIES</div>
          <div className="mailnote-inner">
            <div className="mailnote-h">Welcome to GLE Movies 🎬</div>
            <div className="mailnote-t">Thanks for signing up. Your code is:</div>
            <div className="mailnote-btnwrap">
              <span className="mailnote-code">123456</span>
              <span className="mailnote-tap">👈 Type this</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
