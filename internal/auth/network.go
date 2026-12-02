package auth

import (
	"net"
	"net/http"
	"net/url"
	"strings"

	"orbit/internal/config"
)

const (
	ZoneLAN       = "lan"
	ZoneTailscale = "tailscale"
	ZoneWAN       = "wan"
)

var (
	_, tailscaleCIDR, _ = net.ParseCIDR("100.64.0.0/10")
	_, cgnat6CIDR, _    = net.ParseCIDR("fd7a:115c:a1e0::/48")
)

var nonPublicHostSuffixes = []string{
	".ts.net",
	".tailscale.net",
	".local",
	".lan",
	".home",
	".home.arpa",
	".arpa",
	".internal",
	".intranet",
	".localdomain",
	".localhost",
	".private",
	".corp",
	".localnet",
	".box",
}

// DetectZone classifies the request into "lan", "tailscale", or "wan",
// and returns the effective client IP string.
func DetectZone(r *http.Request, cfg *config.Config) (string, string) {
	reqHost := extractHostName(r.Host)
	fwdHost := extractHostName(r.Header.Get("X-Forwarded-Host"))
	browserHost := extractBrowserSameOriginHost(r)

	remoteIP := parseIP(r.RemoteAddr)
	trustProxy := cfg != nil && cfg.TrustProxy
	fwdIP, hasProxyHeaders := extractForwardedInfo(r)

	// 1. Explicit WAN host override always forces WAN.
	if cfg != nil && len(cfg.WANHosts) > 0 {
		if hostMatchesSet(reqHost, cfg.WANHosts) ||
			hostMatchesSet(fwdHost, cfg.WANHosts) ||
			hostMatchesSet(browserHost, cfg.WANHosts) {
			return ZoneWAN, pickClientIP(remoteIP, fwdIP, trustProxy, r.RemoteAddr)
		}
	}

	if remoteIP == nil {
		return ZoneWAN, ""
	}

	remoteZone := classifyIP(remoteIP)
	// Direct public connections never trust forwarded headers.
	if remoteZone == ZoneWAN {
		return ZoneWAN, remoteIP.String()
	}

	// 2. Tailscale Funnel explicitly marks public internet traffic.
	if strings.TrimSpace(r.Header.Get("Tailscale-Funnel-Request")) != "" {
		return ZoneWAN, pickClientIP(remoteIP, fwdIP, trustProxy, r.RemoteAddr)
	}

	// 3. Evaluate forwarded client IP from local/Tailscale proxy hops.
	// Downgrading trust (LAN -> Tailscale/WAN, Tailscale -> WAN) cannot escalate privileges,
	// so a forwarded public/less-trusted IP is always honored even when ORBIT_TRUST_PROXY=false.
	if fwdIP != nil {
		fwdZone := classifyIP(fwdIP)
		if fwdZone == ZoneWAN {
			return ZoneWAN, fwdIP.String()
		}
		if remoteZone == ZoneLAN && fwdZone == ZoneTailscale {
			return ZoneTailscale, fwdIP.String()
		}
		if remoteZone == ZoneLAN && fwdZone == ZoneLAN {
			if trustProxy {
				return ZoneLAN, fwdIP.String()
			}
			return ZoneLAN, remoteIP.String()
		}
		// Note: when remoteZone == ZoneTailscale, we NEVER upgrade to ZoneLAN, and we still
		// check relay/public-host signals below in case a VPS Nginx forwarded a local/TS IP.
	}

	// 4. Tailscale relay detection (e.g. Orbit -- Tailscale -- VPS -- Nginx -- User).
	// When traffic enters over a Tailscale IP, detect external relay even if:
	//   - ORBIT_TRUST_PROXY=false
	//   - Nginx omitted X-Forwarded-For / X-Real-IP
	//   - Nginx used minimal proxy_pass or stream TCP forwarding
	if remoteZone == ZoneTailscale {
		explicitTSHost := cfg != nil && len(cfg.TSHosts) > 0 &&
			(hostMatchesSet(reqHost, cfg.TSHosts) ||
				hostMatchesSet(fwdHost, cfg.TSHosts) ||
				hostMatchesSet(browserHost, cfg.TSHosts))

		if !explicitTSHost {
			if anyPublicHost(reqHost, fwdHost, browserHost) {
				return ZoneWAN, pickClientIP(remoteIP, fwdIP, trustProxy, r.RemoteAddr)
			}
			if hasProxyHeaders && fwdIP == nil {
				return ZoneWAN, remoteIP.String()
			}
		}

		if trustProxy && fwdIP != nil && classifyIP(fwdIP) == ZoneTailscale {
			return ZoneTailscale, fwdIP.String()
		}
		return ZoneTailscale, remoteIP.String()
	}

	return remoteZone, remoteIP.String()
}

// MaxUploadBytes returns the maximum allowed file upload size in bytes for a zone.
// A return value of 0 means unlimited.
func MaxUploadBytes(zone string, cfg *config.Config) int64 {
	if cfg == nil {
		return 100 << 20
	}
	var mb int64
	switch zone {
	case ZoneLAN:
		mb = cfg.LANMaxMB
	case ZoneTailscale:
		mb = cfg.TSMaxMB
	default:
		mb = cfg.WANMaxMB
	}
	if mb <= 0 {
		return 0
	}
	return mb << 20
}

func pickClientIP(remoteIP, fwdIP net.IP, trustProxy bool, rawRemote string) string {
	if remoteIP != nil && (isPrivateOrLoopback(remoteIP) || isTailscaleIP(remoteIP)) {
		if fwdIP != nil && (trustProxy || classifyIP(fwdIP) == ZoneWAN) {
			return fwdIP.String()
		}
	}
	if remoteIP != nil {
		return remoteIP.String()
	}
	return rawRemote
}

func extractForwardedInfo(r *http.Request) (net.IP, bool) {
	hasProxyHeaders := false
	for _, hdr := range []string{
		"X-Forwarded-For",
		"X-Original-Forwarded-For",
		"X-Real-IP",
		"Forwarded",
		"CF-Connecting-IP",
		"True-Client-IP",
		"Ali-CDN-Real-IP",
		"EO-Client-IP",
		"X-Forwarded-Proto",
		"X-Forwarded-Host",
		"X-Forwarded-Server",
		"X-Forwarded-Port",
		"X-Scheme",
		"Via",
		"X-Nginx-Proxy",
		"Tailscale-Funnel-Request",
	} {
		if strings.TrimSpace(r.Header.Get(hdr)) != "" {
			hasProxyHeaders = true
			break
		}
	}

	// Edge CDN headers carry the true end-user public IP when behind CDN + VPS Nginx.
	var cdnPublicIP net.IP
	for _, hdr := range []string{"CF-Connecting-IP", "True-Client-IP", "Ali-CDN-Real-IP", "EO-Client-IP"} {
		if ip := parseIP(r.Header.Get(hdr)); ip != nil && classifyIP(ip) == ZoneWAN {
			cdnPublicIP = ip
			break
		}
	}

	// Collect full forwarded IP chain from X-Forwarded-For (all lines), X-Original-Forwarded-For, and RFC 7239 Forwarded.
	var chain []net.IP
	for _, line := range r.Header.Values("X-Forwarded-For") {
		for _, p := range strings.Split(line, ",") {
			if ip := parseIP(p); ip != nil {
				chain = append(chain, ip)
			}
		}
	}
	for _, line := range r.Header.Values("X-Original-Forwarded-For") {
		for _, p := range strings.Split(line, ",") {
			if ip := parseIP(p); ip != nil {
				chain = append(chain, ip)
			}
		}
	}
	for _, line := range r.Header.Values("Forwarded") {
		chain = append(chain, parseForwardedHeaderIPs(line)...)
	}

	xri := parseIP(r.Header.Get("X-Real-IP"))

	// Right-to-left scan for the rightmost public IP (immune to spoofed leftmost private/Tailscale IPs
	// while properly skipping trusted local/Tailscale reverse proxies at the right end of the chain).
	for i := len(chain) - 1; i >= 0; i-- {
		if classifyIP(chain[i]) == ZoneWAN {
			if cdnPublicIP != nil {
				return cdnPublicIP, hasProxyHeaders
			}
			return chain[i], hasProxyHeaders
		}
	}
	if xri != nil && classifyIP(xri) == ZoneWAN {
		if cdnPublicIP != nil {
			return cdnPublicIP, hasProxyHeaders
		}
		return xri, hasProxyHeaders
	}
	if cdnPublicIP != nil {
		return cdnPublicIP, hasProxyHeaders
	}

	// No public IP found: check for Tailscale IP (right-to-left), then fall back to private/loopback IP.
	for i := len(chain) - 1; i >= 0; i-- {
		if classifyIP(chain[i]) == ZoneTailscale {
			return chain[i], hasProxyHeaders
		}
	}
	if xri != nil && classifyIP(xri) == ZoneTailscale {
		return xri, hasProxyHeaders
	}
	if len(chain) > 0 {
		return chain[len(chain)-1], hasProxyHeaders
	}
	if xri != nil {
		return xri, hasProxyHeaders
	}
	return nil, hasProxyHeaders
}

// parseForwardedHeaderIPs parses RFC 7239 Forwarded headers (e.g. `for=203.0.113.88;proto=https, for="[2001:db8::1]:443"`).
func parseForwardedHeaderIPs(raw string) []net.IP {
	var out []net.IP
	for _, elem := range strings.Split(raw, ",") {
		for _, param := range strings.Split(elem, ";") {
			kv := strings.SplitN(strings.TrimSpace(param), "=", 2)
			if len(kv) != 2 || !strings.EqualFold(strings.TrimSpace(kv[0]), "for") {
				continue
			}
			val := strings.Trim(strings.TrimSpace(kv[1]), `"`)
			if ip := parseIP(val); ip != nil {
				out = append(out, ip)
			}
		}
	}
	return out
}

func extractHostName(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if idx := strings.IndexByte(raw, ','); idx >= 0 {
		raw = strings.TrimSpace(raw[:idx])
	}
	raw = strings.ToLower(raw)
	if h, _, err := net.SplitHostPort(raw); err == nil {
		raw = h
	}
	raw = strings.Trim(raw, "[]")
	raw = strings.TrimSuffix(raw, ".")
	return raw
}

func extractBrowserSameOriginHost(r *http.Request) string {
	secFetchSite := strings.TrimSpace(r.Header.Get("Sec-Fetch-Site"))
	isWS := strings.EqualFold(strings.TrimSpace(r.Header.Get("Upgrade")), "websocket")
	if !strings.EqualFold(secFetchSite, "same-origin") && !isWS {
		return ""
	}
	for _, hdr := range []string{"Origin", "Referer"} {
		raw := strings.TrimSpace(r.Header.Get(hdr))
		if raw == "" {
			continue
		}
		u, err := url.Parse(raw)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			continue
		}
		if h := extractHostName(u.Host); h != "" {
			return h
		}
	}
	return ""
}

func hostMatchesSet(host string, set map[string]struct{}) bool {
	if host == "" || len(set) == 0 {
		return false
	}
	if _, ok := set[host]; ok {
		return true
	}
	for pattern := range set {
		if strings.HasPrefix(pattern, "*.") {
			suffix := pattern[1:] // ".example.com"
			if strings.HasSuffix(host, suffix) && len(host) > len(suffix) {
				return true
			}
		} else if strings.HasPrefix(pattern, ".") {
			if strings.HasSuffix(host, pattern) && len(host) > len(pattern) {
				return true
			}
		}
	}
	return false
}

func anyPublicHost(hosts ...string) bool {
	for _, h := range hosts {
		if isPublicHost(h) {
			return true
		}
	}
	return false
}

func isPublicHost(host string) bool {
	if host == "" || host == "localhost" {
		return false
	}
	if ip := parseIP(host); ip != nil {
		return classifyIP(ip) == ZoneWAN
	}
	if !strings.Contains(host, ".") {
		return false
	}
	for _, suffix := range nonPublicHostSuffixes {
		if strings.HasSuffix(host, suffix) {
			return false
		}
	}
	return true
}

func parseIP(raw string) net.IP {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	if host, _, err := net.SplitHostPort(raw); err == nil {
		raw = host
	}
	raw = strings.Trim(raw, "[]")
	return net.ParseIP(raw)
}

func classifyIP(ip net.IP) string {
	if ip == nil {
		return ZoneWAN
	}
	if isTailscaleIP(ip) {
		return ZoneTailscale
	}
	if isPrivateOrLoopback(ip) {
		return ZoneLAN
	}
	return ZoneWAN
}

func isTailscaleIP(ip net.IP) bool {
	if ip4 := ip.To4(); ip4 != nil {
		return tailscaleCIDR != nil && tailscaleCIDR.Contains(ip4)
	}
	return cgnat6CIDR != nil && cgnat6CIDR.Contains(ip)
}

func isPrivateOrLoopback(ip net.IP) bool {
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast()
}
