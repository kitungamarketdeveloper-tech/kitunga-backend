> Mise à jour alpha.5 : [parcours Market et récupération du PIN](market-auth.md). La connexion PIN est désormais réservée aux acheteurs ; les autres parcours sont en cours de refonte.

# Auth v0.2.0-alpha.1

All routes under `/api/v1/auth`. Request OTP with `phone`, verify with `phone, otp`, enroll with `phone, pin, ticket`. Login with `phone, pin`; refresh with `refreshToken`; logout and me require Bearer access token. OTP and enrollment ticket expire after 5 minutes, access JWT after 15 minutes, session after 30 days (absolute). Five failed OTP/PIN attempts lock for 15 minutes. New enrollments default to CUSTOMER; farmer/rider/admin provisioning and granular permissions are next steps. No self-assigned privileged roles. Refresh reuse revokes the session; clients must serialize refresh calls.

Set two distinct cryptographically random secrets (openssl rand -hex 32 twice). Never commit them. SMS disabled by default; mock discards messages and is forbidden in production. Integration tests should override SmsSender with an in-memory capturing test double, never expose OTP via HTTP. Real SMS, account recovery, cleanup of expired credentials/sessions, and administrator MFA remain to implement.

Rate limits and `req.ip` use the direct socket address unless `TRUST_PROXY_HOPS` is set (integer 0–5, default 0). When the value is greater than 0, Express `trust proxy` is enabled for that many hops so `X-Forwarded-For` from the controlled reverse proxy is honoured. A typical Dokploy deployment has one hop (the platform proxy): set `TRUST_PROXY_HOPS=1`. Do not raise the hop count above the proxies you operate; extra hops would let clients spoof their IP. No forwarded headers are trusted automatically at hop count 0.

Integration validation required: OTP expiry, five failures, repeat issuance, concurrent enroll, refresh replay/concurrent refresh, logout, disabled user, Redis outage, and database migration. Not production-ready until tested with PostgreSQL and Redis.

Mise à jour alpha.10 : l'adaptateur commun SMS Twilio est désormais disponible. Voir [configuration Twilio](financial-pin.md). Les mentions antérieures de fournisseur SMS non intégré décrivent les versions précédentes.
