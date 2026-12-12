# Security

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](../../security/advisories/new) rather than
in a public issue.

## Access model: capability links

wenfree has no accounts. Access to an event comes from links that carry a
random key in the URL fragment (the part after `#`):

| Link | Looks like | Grants |
| --- | --- | --- |
| Invite (share) | `/wenfree/e/<id>#s=<key>` | See the event and add a name to it |
| Personal | `/wenfree/e/<id>#p=<key>` | Mark days as one person (and see the event) |
| Admin | `/wenfree/e/<id>#o=<key>` | Everything, plus rename, close joining, link expiry, replace links, remove people, delete |

- Keys are 128 to 256 bits from a CSPRNG. The server stores only their
  SHA-256 hashes; the invite key is derived from the admin key (HMAC), so it
  can be shown to the organizer without being stored.
- Browsers never send the fragment to a server, so keys don't appear in
  access logs, `Referer` headers or link previews. The app keeps them in
  `localStorage` and sends them as `Authorization: Bearer` and
  `X-Wenfree-Participant` headers, never in paths or query strings. Admin
  and personal links are removed from the address bar once read.
- A participant key only ever writes its own days; no request takes another
  participant's id for writing.
- Any authorization failure is a `404` identical to an unknown event.
- Anyone holding the invite link can view the event, join it, and pass the
  link on. If it leaks, the organizer can replace it (people who joined keep
  access through their personal links), make it expire after 7/30/90 days,
  close joining, or remove people. Replacing the admin link also replaces the
  invite link.
- Live updates re-check keys on every change and at least once a minute;
  replaced or removed keys close open streams.
- No cookies are used, so CSRF doesn't apply. CORS is off unless
  `CORS_ORIGINS` is set.
- Abuse limits: per-client rate limits on creating, joining, saving and
  failed lookups (429 with `Retry-After`), caps on events, people per event,
  days per person and open streams, and cleanup of idle events.
- By default anyone who can reach the app can create calendars. Setting
  `CREATE_PASSCODES` restricts creating to people with a passcode (compared
  in constant time; wrong guesses count toward the failed-lookup limit, on
  top of the creation limit). Joining and using a calendar never need it.

What it doesn't protect against: someone you forward a link to (that's how
sharing works), links kept in browser history or chat logs, and anyone who
can run script in the page (keep the strict CSP; don't add third-party
scripts).

## Deployment notes

- Serve it over HTTPS only, with HSTS: the keys are bearer tokens.
- The backend reads the client address from `X-Real-IP`, set by the
  frontend's nginx. Make sure only the frontend can reach the backend (see
  the NetworkPolicy in `k8s/wenfree.yaml`), and set `TRUSTED_PROXY_CIDRS` on
  the frontend to the addresses your ingress connects from.
- If your ingress or proxy logs request headers, drop `Authorization` and
  `X-Wenfree-Participant`.
- Both images run as non-root users and work with a read-only root
  filesystem; see `k8s/wenfree.yaml` for the expected writable mounts.
- CI scans dependencies, built images, Dockerfiles, Kubernetes manifests and
  git history (Trivy, gitleaks) on every push and weekly.
