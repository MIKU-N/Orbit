package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"orbit/internal/config"
)

func TestDetectZone(t *testing.T) {
	cfgTrust := &config.Config{
		TrustProxy: true,
		WANHosts: map[string]struct{}{
			"beam.example.com": {},
			"*.wan.example.cn": {},
		},
		TSHosts: map[string]struct{}{
			"ts-direct.myhome.org": {},
		},
		LANMaxMB: 10240,
		TSMaxMB:  2048,
		WANMaxMB: 100,
	}

	cfgNoTrust := &config.Config{
		TrustProxy: false,
		WANHosts:   map[string]struct{}{},
		TSHosts:    map[string]struct{}{},
		LANMaxMB:   10240,
		TSMaxMB:    2048,
		WANMaxMB:   100,
	}

	cases := []struct {
		name       string
		cfg        *config.Config
		host       string
		remoteAddr string
		headers    map[string]string
		wantZone   string
		wantIP     string
	}{
		{
			name:       "Direct LAN IP",
			cfg:        cfgTrust,
			host:       "192.168.1.10:8080",
			remoteAddr: "192.168.1.42:54321",
			wantZone:   ZoneLAN,
			wantIP:     "192.168.1.42",
		},
		{
			name:       "Direct Tailscale IP",
			cfg:        cfgTrust,
			host:       "100.88.12.5:8080",
			remoteAddr: "100.92.1.7:41234",
			wantZone:   ZoneTailscale,
			wantIP:     "100.92.1.7",
		},
		{
			name:       "Direct Tailscale MagicDNS Hostname",
			cfg:        cfgNoTrust,
			host:       "nas.tail1234.ts.net:8080",
			remoteAddr: "100.92.1.7:41234",
			wantZone:   ZoneTailscale,
			wantIP:     "100.92.1.7",
		},
		{
			name:       "Direct Tailscale Single-Label Hostname",
			cfg:        cfgNoTrust,
			host:       "homeserver:8080",
			remoteAddr: "100.92.1.7:41234",
			wantZone:   ZoneTailscale,
			wantIP:     "100.92.1.7",
		},
		{
			name:       "VPS Reverse Proxy via Tailscale with Public XFF (TrustProxy=true)",
			cfg:        cfgTrust,
			host:       "orbit.home.org",
			remoteAddr: "100.101.2.3:50000",
			headers:    map[string]string{"X-Forwarded-For": "203.0.113.88, 100.101.2.3"},
			wantZone:   ZoneWAN,
			wantIP:     "203.0.113.88",
		},
		{
			name:       "VPS Reverse Proxy via Tailscale with Public XFF (TrustProxy=false prod default)",
			cfg:        cfgNoTrust,
			host:       "orbit.home.org",
			remoteAddr: "100.101.2.3:50000",
			headers:    map[string]string{"X-Forwarded-For": "203.0.113.88"},
			wantZone:   ZoneWAN,
			wantIP:     "203.0.113.88",
		},
		{
			name:       "VPS Reverse Proxy via Tailscale without XFF/XRI (Public Domain Host)",
			cfg:        cfgNoTrust,
			host:       "orbit.example.com",
			remoteAddr: "100.101.2.3:50000",
			wantZone:   ZoneWAN,
			wantIP:     "100.101.2.3",
		},
		{
			name:       "VPS Reverse Proxy via Tailscale without XFF/XRI (VPS Public IP Host)",
			cfg:        cfgNoTrust,
			host:       "47.98.12.34:8080",
			remoteAddr: "100.101.2.3:50000",
			wantZone:   ZoneWAN,
			wantIP:     "100.101.2.3",
		},
		{
			name:       "Bare VPS Nginx proxy_pass Without Host or XFF (Same-Origin Referer)",
			cfg:        cfgNoTrust,
			host:       "100.88.12.5:8080",
			remoteAddr: "100.101.2.3:50000",
			headers: map[string]string{
				"Sec-Fetch-Site": "same-origin",
				"Referer":        "https://orbit.example.com/",
			},
			wantZone: ZoneWAN,
			wantIP:   "100.101.2.3",
		},
		{
			name:       "VPS Nginx Only Sending X-Forwarded-Proto Over Tailscale",
			cfg:        cfgNoTrust,
			host:       "100.88.12.5:8080",
			remoteAddr: "100.101.2.3:50000",
			headers:    map[string]string{"X-Forwarded-Proto": "https"},
			wantZone:   ZoneWAN,
			wantIP:     "100.101.2.3",
		},
		{
			name:       "Spoofed Private Leftmost XFF Behind VPS Nginx",
			cfg:        cfgTrust,
			host:       "orbit.home.org",
			remoteAddr: "100.101.2.3:50000",
			headers:    map[string]string{"X-Forwarded-For": "192.168.1.5, 203.0.113.88"},
			wantZone:   ZoneWAN,
			wantIP:     "203.0.113.88",
		},
		{
			name:       "Cloudflare CDN + VPS Nginx Over Tailscale",
			cfg:        cfgNoTrust,
			host:       "orbit.home.org",
			remoteAddr: "100.101.2.3:50000",
			headers: map[string]string{
				"CF-Connecting-IP": "198.51.100.25",
				"X-Forwarded-For":  "198.51.100.25, 172.70.1.2",
			},
			wantZone: ZoneWAN,
			wantIP:   "198.51.100.25",
		},
		{
			name:       "RFC 7239 Forwarded Header Over Tailscale",
			cfg:        cfgNoTrust,
			host:       "100.88.12.5:8080",
			remoteAddr: "100.101.2.3:50000",
			headers:    map[string]string{"Forwarded": `for=203.0.113.77;proto=https`},
			wantZone:   ZoneWAN,
			wantIP:     "203.0.113.77",
		},
		{
			name:       "Tailscale Peer Spoofing LAN XFF Must Never Escalate to LAN",
			cfg:        cfgTrust,
			host:       "100.88.12.5:8080",
			remoteAddr: "100.92.1.7:41234",
			headers:    map[string]string{"X-Forwarded-For": "192.168.1.1"},
			wantZone:   ZoneTailscale,
			wantIP:     "100.92.1.7",
		},
		{
			name:       "Local Nginx on NAS Serving Tailscale User",
			cfg:        cfgNoTrust,
			host:       "orbit.example.com",
			remoteAddr: "127.0.0.1:51234",
			headers:    map[string]string{"X-Forwarded-For": "100.92.1.7"},
			wantZone:   ZoneTailscale,
			wantIP:     "100.92.1.7",
		},
		{
			name:       "Local Nginx on NAS Serving LAN User",
			cfg:        cfgTrust,
			host:       "orbit.example.com",
			remoteAddr: "127.0.0.1:51234",
			headers:    map[string]string{"X-Forwarded-For": "192.168.1.50"},
			wantZone:   ZoneLAN,
			wantIP:     "192.168.1.50",
		},
		{
			name:       "Explicit WAN Host Override",
			cfg:        cfgTrust,
			host:       "beam.example.com:443",
			remoteAddr: "192.168.1.2:443",
			headers:    map[string]string{"X-Forwarded-For": "192.168.1.5"},
			wantZone:   ZoneWAN,
			wantIP:     "192.168.1.5",
		},
		{
			name:       "Explicit Wildcard WAN Host Override",
			cfg:        cfgTrust,
			host:       "home.wan.example.cn",
			remoteAddr: "192.168.1.2:443",
			wantZone:   ZoneWAN,
			wantIP:     "192.168.1.2",
		},
		{
			name:       "Explicit TS Host Whitelist Overrides Public Domain Heuristic",
			cfg:        cfgTrust,
			host:       "ts-direct.myhome.org:8080",
			remoteAddr: "100.92.1.7:41234",
			wantZone:   ZoneTailscale,
			wantIP:     "100.92.1.7",
		},
		{
			name:       "Direct Public IP Spoofing Private XFF Stays WAN",
			cfg:        cfgTrust,
			host:       "192.168.1.10:8080",
			remoteAddr: "203.0.113.50:44444",
			headers:    map[string]string{"X-Forwarded-For": "192.168.1.20"},
			wantZone:   ZoneWAN,
			wantIP:     "203.0.113.50",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "http://"+tc.host+"/", nil)
			req.Host = tc.host
			req.RemoteAddr = tc.remoteAddr
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			gotZone, gotIP := DetectZone(req, tc.cfg)
			if gotZone != tc.wantZone || gotIP != tc.wantIP {
				t.Fatalf("DetectZone() = (%q, %q), want (%q, %q)", gotZone, gotIP, tc.wantZone, tc.wantIP)
			}
		})
	}
}
