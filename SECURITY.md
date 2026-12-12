# Security

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](../../security/advisories/new) rather than
in a public issue.

## Deployment notes

- wenfree has no accounts or login. Anyone who can reach it can create
  events, and anyone with an event's link can see it and edit any
  participant's availability. Put authentication (for example basic auth at
  your ingress or reverse proxy) in front of any deployment reachable from the
  internet.
- Both images run as non-root users and work with a read-only root
  filesystem; see `k8s/wenfree.yaml` for the expected writable mounts.
- CI scans dependencies, built images, Dockerfiles, Kubernetes manifests and
  git history (Trivy, gitleaks) on every push and weekly.
