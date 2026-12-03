package kernel_test

import (
	"archive/zip"
	"bytes"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"orbit/internal/config"
	"orbit/internal/db"
	"orbit/internal/kernel"
	"orbit/internal/plugin"
	"orbit/internal/plugins/bookmarks"
	"orbit/internal/plugins/clipboard"
	"orbit/internal/plugins/monitor"
	"orbit/internal/plugins/search"
	"orbit/internal/plugins/transfer"
)

func newTestKernel(t *testing.T, wanMaxMB int64) (*kernel.Kernel, http.Handler) {
	t.Helper()
	dir := t.TempDir()
	for _, sub := range []string{"uploads", "clips", "wallpapers", "icons", "avatars", "fonts", "plugins", "cache/bing"} {
		if err := os.MkdirAll(filepath.Join(dir, sub), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	conn, err := db.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	cfg := &config.Config{
		Addr:         ":0",
		DataDir:      dir,
		LANMaxMB:     0,
		TSMaxMB:      50,
		WANMaxMB:     wanMaxMB,
		MaxStorageMB: 500,
		TrustProxy:   true,
		WANHosts:     map[string]struct{}{},
		JWTSecret:    []byte("test-secret-0123456789abcdef0123456789"),
	}
	k := kernel.New(conn, cfg)
	for _, p := range []plugin.Plugin{
		search.New(),
		bookmarks.New(),
		monitor.New(),
		clipboard.New(),
		transfer.New(),
	} {
		if err := k.Register(p); err != nil {
			t.Fatalf("register %s: %v", p.Manifest().ID, err)
		}
	}
	_ = k.LoadExternalPlugins()
	return k, k.Routes()
}

func doJSONReq(t *testing.T, h http.Handler, method, path string, body any, cookies []*http.Cookie, bearer string, xff string) *httptest.ResponseRecorder {
	t.Helper()
	var buf io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		buf = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, buf)
	req.RemoteAddr = "192.168.1.50:12345"
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for _, c := range cookies {
		req.AddCookie(c)
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	if xff != "" {
		req.Header.Set("X-Forwarded-For", xff)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	return rr
}

func TestKernelPluginsAndIsolation(t *testing.T) {
	_, h := newTestKernel(t, 1) // 1 MB WAN limit

	// 1. Initial auth status
	rr := doJSONReq(t, h, http.MethodGet, "/api/auth/status", nil, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("status got %d", rr.Code)
	}

	// 2. Setup first admin user
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "rain",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()
	var setupRes struct {
		User struct {
			ID       int64  `json:"id"`
			APIToken string `json:"api_token"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &setupRes)
	if setupRes.User.APIToken == "" {
		t.Fatal("expected api_token on setup")
	}

	// 3. Verify 5 core builtin plugins registered
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("list plugins got %d: %s", rr.Code, rr.Body.String())
	}
	var pluginsRes struct {
		Plugins []plugin.PluginStateRecord `json:"plugins"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &pluginsRes)
	if len(pluginsRes.Plugins) != 5 {
		t.Fatalf("expected 5 builtin core plugins, got %d", len(pluginsRes.Plugins))
	}

	// 4. Push clip via Bearer API token
	rr = doJSONReq(t, h, http.MethodPost, "/api/clips", map[string]string{
		"content": "hello from shortcut",
	}, nil, setupRes.User.APIToken, "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("api token clip create got %d: %s", rr.Code, rr.Body.String())
	}

	// 5. Bookmarks + Sun-Panel + Browser HTML import
	rr = doJSONReq(t, h, http.MethodPost, "/api/bookmarks/import/sunpanel", []map[string]any{
		{
			"title": "NAS",
			"items": []map[string]any{
				{"title": "Synology", "lanUrl": "http://192.168.1.88:5000", "url": "https://nas.test"},
			},
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("import sunpanel got %d: %s", rr.Code, rr.Body.String())
	}

	htmlBookmarks := `<DL><DT><A HREF="https://github.com">GitHub</A><DT><A HREF="http://192.168.1.5:8080">Local</A></DL>`
	rr = doJSONReq(t, h, http.MethodPost, "/api/p/orbit.bookmarks/import/browser", map[string]string{
		"html":       htmlBookmarks,
		"group_name": "浏览器书签导入",
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("import browser bookmarks got %d: %s", rr.Code, rr.Body.String())
	}

	// 6. Upload small file as LAN -> succeeds, oversized WAN -> 413
	uploadMultipart := func(payload []byte, filename, xff string) *httptest.ResponseRecorder {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		fw, _ := mw.CreateFormFile("file", filename)
		_, _ = fw.Write(payload)
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, "/api/files", &body)
		req.RemoteAddr = "192.168.1.50:12345"
		if xff != "" {
			req.Header.Set("X-Forwarded-For", xff)
		}
		req.Header.Set("Content-Type", mw.FormDataContentType())
		for _, c := range adminCookies {
			req.AddCookie(c)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	smallData := []byte("orbit-secret-file-contents")
	rr = uploadMultipart(smallData, "secret.txt", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("small upload got %d: %s", rr.Code, rr.Body.String())
	}
	var fileRes struct {
		File struct {
			ID int64 `json:"id"`
		} `json:"file"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &fileRes)

	bigData := bytes.Repeat([]byte("A"), 1536*1024)
	rr = uploadMultipart(bigData, "big.bin", "8.8.8.8")
	if rr.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 on oversized WAN upload, got %d", rr.Code)
	}

	// LAN upload with LANMaxMB=0 (unlimited) must succeed even above 2MB
	lanBigData := bytes.Repeat([]byte("B"), 3*1024*1024)
	rr = uploadMultipart(lanBigData, "lan-unlimited.bin", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("expected 201 on unlimited LAN upload, got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/files", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("list files got %d: %s", rr.Code, rr.Body.String())
	}
	var filesListRes struct {
		ZoneLimitMB    int64 `json:"zone_limit_mb"`
		ZoneLimitBytes int64 `json:"zone_limit_bytes"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &filesListRes)
	if filesListRes.ZoneLimitMB != 0 || filesListRes.ZoneLimitBytes != 0 {
		t.Fatalf("expected LAN zone_limit 0 (unlimited), got mb=%d bytes=%d", filesListRes.ZoneLimitMB, filesListRes.ZoneLimitBytes)
	}

	// 7. Burn-after-read share
	rr = doJSONReq(t, h, http.MethodPost, "/api/p/orbit.transfer/shares", map[string]any{
		"kind": "file", "target_id": fileRes.File.ID, "ttl_minutes": 30, "burn_after_read": true,
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("create share got %d: %s", rr.Code, rr.Body.String())
	}
	var shareRes struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &shareRes)

	rr = doJSONReq(t, h, http.MethodGet, "/api/public/share/"+shareRes.Code+"/download", nil, nil, "", "8.8.8.8")
	if rr.Code != http.StatusOK || !bytes.Equal(rr.Body.Bytes(), smallData) {
		t.Fatalf("first public download failed: %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/public/share/"+shareRes.Code+"/download", nil, nil, "", "8.8.8.8")
	if rr.Code != http.StatusNotFound {
		t.Fatalf("second download expected 404, got %d", rr.Code)
	}

	// 8. Public config whitelist
	rr = doJSONReq(t, h, http.MethodGet, "/api/public/config", nil, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("public config got %d", rr.Code)
	}
	var pubCfg map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &pubCfg)
	if _, leaked := pubCfg["bookmarks"]; leaked {
		t.Fatal("public config must not leak bookmarks")
	}

	// 9. Disable/Re-enable plugin runtime enforcement
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/orbit.monitor", map[string]any{
		"enabled": false,
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("disable monitor got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/system/metrics", nil, adminCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("disabled monitor compat route expected 403, got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/orbit.monitor/metrics", nil, adminCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("disabled monitor plugin route expected 403, got %d", rr.Code)
	}
	// Re-enable
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/orbit.monitor", map[string]any{
		"enabled": true,
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("re-enable monitor got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/orbit.monitor/metrics", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("re-enabled monitor expected 200, got %d", rr.Code)
	}

	// 10. Sub-account default isolation + selective share
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/users", map[string]any{
		"username": "child1", "password": "password123",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("create child1 got %d", rr.Code)
	}
	var childRes struct {
		User db.User `json:"user"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &childRes)

	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "child1", "password": "password123",
	}, nil, "", "")
	childCookies := rr.Result().Cookies()

	// Sub-account cannot disable plugins
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/orbit.monitor", map[string]any{"enabled": false}, childCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("non-admin toggling plugin expected 403, got %d", rr.Code)
	}
	// Sub-account denied monitor until shared
	rr = doJSONReq(t, h, http.MethodGet, "/api/system/metrics", nil, childCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("child metrics without share expected 403, got %d", rr.Code)
	}
	// Grant share scopes
	_ = doJSONReq(t, h, http.MethodPatch, "/api/auth/users/"+strconv.FormatInt(childRes.User.ID, 10)+"/shares", map[string]any{
		"share_scopes": db.ShareScopes{Bookmarks: true, Clips: true, Files: true, Monitor: true},
	}, adminCookies, "", "")
	rr = doJSONReq(t, h, http.MethodGet, "/api/system/metrics", nil, childCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("child metrics with share expected 200, got %d", rr.Code)
	}

	// 11. External light plugin install, KV isolation, declarative HTTP proxy, and uninstall
	mockUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Api-Key") != "supersecret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","torrents":3}`))
	}))
	defer mockUpstream.Close()

	extManifest := plugin.Manifest{
		ID:             "community.qbt",
		Name:           "qBittorrent 概览",
		Version:        "1.0.0",
		Description:    "外部轻量插件代理卡片",
		Icon:           "server",
		Tier:           "external",
		DefaultEnabled: true,
		Access: plugin.AccessSpec{
			MinRole:     "user",
			Guest:       plugin.GuestSpec{Mode: "hidden"},
			Permissions: []string{"kv", "http:proxy"},
		},
		Contributes: plugin.ContributesSpec{
			Widgets: []plugin.WidgetContrib{
				{ID: "main", Label: "qBt", MinW: 260, DefaultW: 360, Resizable: true, DefaultVisible: true},
			},
		},
		External: &plugin.ExternalSpec{
			Entry:      "widget.html",
			RenderMode: "iframe",
			ConfigFields: []plugin.ConfigField{
				{Key: "baseUrl", Label: "地址", Type: "url"},
				{Key: "apiKey", Label: "API 密钥", Type: "password", Secret: true},
			},
			HTTPProxy: map[string]plugin.ProxyRule{
				"stats": {
					Method:  "GET",
					URL:     "{{baseUrl}}/api/stats",
					Headers: map[string]string{"X-Api-Key": "{{apiKey}}"},
				},
			},
		},
	}

	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/external/install", map[string]any{
		"manifest": extManifest,
		"files": map[string]string{
			"widget.html": "<!doctype html><html><body>qBt Widget</body></html>",
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("install external plugin got %d: %s", rr.Code, rr.Body.String())
	}

	// Serve widget.html
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.qbt/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !bytes.Contains(rr.Body.Bytes(), []byte("qBt Widget")) {
		t.Fatalf("serve external asset failed: %d", rr.Code)
	}

	// Admin configures baseUrl & secret apiKey on plugin
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/community.qbt", map[string]any{
		"config": map[string]string{
			"baseUrl": mockUpstream.URL,
			"apiKey":  "supersecret",
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("config external plugin got %d: %s", rr.Code, rr.Body.String())
	}

	// Verify secret field is masked for non-admin user
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, childCookies, "", "")
	var childPlugins struct {
		Plugins []plugin.PluginStateRecord `json:"plugins"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &childPlugins)
	for _, pr := range childPlugins.Plugins {
		if pr.Manifest.ID == "community.qbt" {
			if _, leaked := pr.Config["apiKey"]; leaked {
				t.Fatal("secret config field apiKey leaked to non-admin")
			}
		}
	}

	// Declarative HTTP proxy injects credentials server-side
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.qbt/proxy/stats", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !bytes.Contains(rr.Body.Bytes(), []byte(`"torrents":3`)) {
		t.Fatalf("external proxy failed: %d %s", rr.Code, rr.Body.String())
	}

	// Plugin KV user isolation
	rr = doJSONReq(t, h, http.MethodPut, "/api/p/community.qbt/kv/note", map[string]any{
		"value": "admin-secret-note",
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("kv put failed: %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.qbt/kv/note", nil, childCookies, "", "")
	var kvGet struct {
		Found bool `json:"found"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &kvGet)
	if kvGet.Found {
		t.Fatal("child user must not see admin plugin_kv entry")
	}

	// Delete external plugin
	rr = doJSONReq(t, h, http.MethodDelete, "/api/plugins/external/community.qbt", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("delete external plugin got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.qbt/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusNotFound {
		t.Fatalf("deleted plugin asset expected 404, got %d", rr.Code)
	}
}

func TestStarterDataSunPanelBatchDeleteAndAvatar(t *testing.T) {
	_, h := newTestKernel(t, 10)

	// 1. Setup admin user and verify minimal starter data
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	rr = doJSONReq(t, h, http.MethodGet, "/api/bookmarks", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("list bookmarks got %d", rr.Code)
	}
	var initBM struct {
		Groups    []db.Group    `json:"groups"`
		Bookmarks []db.Bookmark `json:"bookmarks"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &initBM)
	if len(initBM.Groups) != 1 || len(initBM.Bookmarks) != 1 {
		t.Fatalf("expected minimal starter data (1 group, 1 bookmark), got %d groups and %d bookmarks", len(initBM.Groups), len(initBM.Bookmarks))
	}
	if initBM.Bookmarks[0].WANUrl == "" {
		t.Fatalf("expected starter bookmark to have a valid public URL, got %+v", initBM.Bookmarks[0])
	}

	// 2. Import exact Sun-Panel v1.8.1 JSON (17 children under icons[0].children)
	sunPanelV181 := `{"version":1,"appName":"Sun-Panel-Config","exportTime":"2026-11-25 02:56:43","appVersion":"1.8.1","md5":"419cfb4b040d1e463b24f138993c09d0","icons":[{"title":"服务列表","sort":0,"children":[{"icon":{"itemType":2,"src":"/uploads/2025/4/3/bec84bd0f92769117e3bf82192f0a26c.ico","text":"","backgroundColor":""},"sort":9999,"title":"CloudDrive2","url":"http://10.0.0.7:19798/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"http://10.0.0.7:8096/web/favicon.ico","text":"","backgroundColor":""},"sort":9999,"title":"Rain's Media","url":"http://10.0.0.7:8096/web/index.html#!/home","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/4/4/ecee57ca252a0603fcccddb3691040b8.png","text":"","backgroundColor":""},"sort":9999,"title":"ImmortalWrt - LuCI","url":"http://10.0.0.3/cgi-bin/luci/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"https://10.0.0.2:8006/pve2/images/logo-128.png","text":"","backgroundColor":""},"sort":9999,"title":"PVE","url":"https://10.0.0.2:8006/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/4/4/89c1c3e83e0cb12fe877914ec573aff6.svg","text":"","backgroundColor":""},"sort":9999,"title":"Rain's GitTea","url":"http://10.0.0.7:4000/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/4/4/92c66e8b8ef86e8f1c23b54c1bdc5abe.ico","text":"","backgroundColor":""},"sort":9999,"title":"Home Assistant","url":"http://10.0.0.155:8123","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/4/9/22da0ef7f30df40ea08caac362e481c5.ico","text":"","backgroundColor":""},"sort":9999,"title":"Misskey","url":"https://misskey.nekovo.dev/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/4/14/a1076e8b1086a8e6b70a91194f495af5.png","text":"","backgroundColor":""},"sort":9999,"title":"qBittorrent","url":"http://10.0.0.7:8085/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/4/14/b36897641597913ff03481789afe7a42.ico","text":"","backgroundColor":""},"sort":9999,"title":"PeerBanHelper","url":"http://10.0.0.7:9898/dashboard","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"https://cdn.wallpaperswide.com/templates/custom/ds/ds.1.png","text":"","backgroundColor":""},"sort":9999,"title":"小雅-Alist","url":"http://10.0.0.7:5678/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/5/1/72cb54530e8e7a48d25ff724a104679c.ico","text":"","backgroundColor":""},"sort":9999,"title":"MoviePilot","url":"http://10.0.0.7:3000/#/login","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/8/31/64821326ba020e6b7bfa54df6222c3f6.svg","text":"","backgroundColor":""},"sort":9999,"title":"青龙面板","url":"http://10.0.0.7:5700/","lanUrl":"","description":"","openMethod":2,"cardType":1,"backgroundColor":"#2a2a2a6b","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2025/9/30/f29666f96f3490d395fe1c68a6ac32da.ico","text":"","backgroundColor":""},"sort":9999,"title":"饥荒服务器控制面板","url":"http://dst.i-f.work/","lanUrl":"http://10.0.0.7:8082/#/login","description":"","openMethod":2,"cardType":1,"backgroundColor":"#2a2a2a6b","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2026/1/20/1bde9cefcd810627f70cab3ea558dcec.png","text":"","backgroundColor":""},"sort":9999,"title":"MusciTag","url":"http://10.0.0.7:8002/#/","lanUrl":"http://10.0.0.7:8002/#/","description":"","openMethod":2,"cardType":1,"backgroundColor":"#2a2a2a6b","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2026/3/24/aec3f50d7528fb1e669e5329f3197c5e.png","text":"","backgroundColor":""},"sort":9999,"title":"米家自动化极客版","url":"http://10.0.0.55/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2026/5/25/96282bd4a17f51cb084b8e26c675ac52.svg","text":"","backgroundColor":""},"sort":9999,"title":"AstrBot - 仪表盘","url":"http://10.0.0.11:6185/#/","lanUrl":"","description":"","openMethod":2,"cardType":0,"backgroundColor":"","expandParam":{}},{"icon":{"itemType":2,"src":"/uploads/2026/9/1/48701efd5ab1ce4f006de7173a05ea5f.ico","text":"","backgroundColor":""},"sort":9999,"title":"相册","url":"https://photo.i-f.work/auth/login","lanUrl":"http://10.0.0.7:2283","description":"","openMethod":2,"cardType":1,"backgroundColor":"#2a2a2a6b","expandParam":{}}],"cardStyle":{"style":0,"textColor":"#ffffff","textInfoHideDescription":false,"textIconHideTitle":false}}]}`
	req := httptest.NewRequest(http.MethodPost, "/api/bookmarks/import/sunpanel", bytes.NewBufferString(sunPanelV181))
	req.RemoteAddr = "192.168.1.50:12345"
	req.Header.Set("Content-Type", "application/json")
	for _, c := range adminCookies {
		req.AddCookie(c)
	}
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("import sunpanel v1.8.1 got %d: %s", rr.Code, rr.Body.String())
	}
	var importRes struct {
		Imported int `json:"imported"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &importRes)
	if importRes.Imported != 17 {
		t.Fatalf("expected 17 imported bookmarks, got %d", importRes.Imported)
	}

	rr = doJSONReq(t, h, http.MethodGet, "/api/bookmarks", nil, adminCookies, "", "")
	var afterImport struct {
		Groups    []db.Group    `json:"groups"`
		Bookmarks []db.Bookmark `json:"bookmarks"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &afterImport)
	var serviceGroupID int64
	for _, g := range afterImport.Groups {
		if g.Name == "服务列表" {
			serviceGroupID = g.ID
		}
	}
	if serviceGroupID == 0 {
		t.Fatalf("expected group 服务列表 to be created, got %+v", afterImport.Groups)
	}
	byTitle := map[string]db.Bookmark{}
	for _, b := range afterImport.Bookmarks {
		byTitle[b.Title] = b
	}
	if bm := byTitle["CloudDrive2"]; bm.GroupID != serviceGroupID || bm.LANUrl != "http://10.0.0.7:19798/" || bm.WANUrl != "" || bm.Icon != "globe" {
		t.Fatalf("unexpected CloudDrive2 bookmark: %+v", bm)
	}
	if bm := byTitle["Rain's Media"]; bm.Icon != "http://10.0.0.7:8096/web/favicon.ico" {
		t.Fatalf("expected external icon preserved for Rain's Media, got %+v", bm)
	}
	if bm := byTitle["Misskey"]; bm.WANUrl != "https://misskey.nekovo.dev/" || bm.LANUrl != "" {
		t.Fatalf("unexpected Misskey bookmark: %+v", bm)
	}
	if bm := byTitle["MusciTag"]; bm.LANUrl != "http://10.0.0.7:8002/#/" || bm.WANUrl != "" || bm.Color != "#6366f1" {
		t.Fatalf("unexpected MusciTag bookmark: %+v", bm)
	}
	if bm := byTitle["相册"]; bm.LANUrl != "http://10.0.0.7:2283" || bm.WANUrl != "https://photo.i-f.work/auth/login" {
		t.Fatalf("unexpected 相册 bookmark: %+v", bm)
	}

	// 3. Rename group, batch move, and batch delete
	rr = doJSONReq(t, h, http.MethodPut, "/api/groups/"+strconv.FormatInt(serviceGroupID, 10), map[string]string{
		"name": "内网服务",
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("rename group got %d: %s", rr.Code, rr.Body.String())
	}

	moveIDs := []int64{byTitle["CloudDrive2"].ID, byTitle["Misskey"].ID}
	rr = doJSONReq(t, h, http.MethodPost, "/api/bookmarks/batch-move", map[string]any{
		"ids":      moveIDs,
		"group_id": initBM.Groups[0].ID,
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("batch move got %d: %s", rr.Code, rr.Body.String())
	}

	deleteIDs := []int64{byTitle["CloudDrive2"].ID, byTitle["MusciTag"].ID, byTitle["相册"].ID}
	rr = doJSONReq(t, h, http.MethodPost, "/api/bookmarks/batch-delete", map[string]any{
		"ids": deleteIDs,
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("batch delete got %d: %s", rr.Code, rr.Body.String())
	}
	var batchDelRes struct {
		Deleted int64 `json:"deleted"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &batchDelRes)
	if batchDelRes.Deleted != 3 {
		t.Fatalf("expected 3 deleted bookmarks, got %d", batchDelRes.Deleted)
	}

	// 4. Avatar upload, serve, persist in auth/me, and reset
	pngHeader := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}
	var avBody bytes.Buffer
	mw := multipart.NewWriter(&avBody)
	fw, _ := mw.CreateFormFile("file", "avatar.png")
	_, _ = fw.Write(pngHeader)
	_ = mw.Close()

	avReq := httptest.NewRequest(http.MethodPost, "/api/auth/avatar", &avBody)
	avReq.RemoteAddr = "192.168.1.50:12345"
	avReq.Header.Set("Content-Type", mw.FormDataContentType())
	for _, c := range adminCookies {
		avReq.AddCookie(c)
	}
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, avReq)
	if rr.Code != http.StatusOK {
		t.Fatalf("upload avatar got %d: %s", rr.Code, rr.Body.String())
	}
	var avRes struct {
		Avatar string `json:"avatar"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &avRes)
	if avRes.Avatar == "" {
		t.Fatal("expected non-empty avatar url")
	}

	rr = doJSONReq(t, h, http.MethodGet, avRes.Avatar, nil, nil, "", "")
	if rr.Code != http.StatusOK || !bytes.Equal(rr.Body.Bytes(), pngHeader) {
		t.Fatalf("serve avatar failed: %d", rr.Code)
	}

	rr = doJSONReq(t, h, http.MethodGet, "/api/auth/me", nil, adminCookies, "", "")
	var meRes struct {
		User db.User `json:"user"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &meRes)
	if meRes.User.Avatar != avRes.Avatar {
		t.Fatalf("expected user avatar %q, got %q", avRes.Avatar, meRes.User.Avatar)
	}

	rr = doJSONReq(t, h, http.MethodDelete, "/api/auth/avatar", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("delete avatar got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, avRes.Avatar, nil, nil, "", "")
	if rr.Code != http.StatusNotFound {
		t.Fatalf("deleted avatar expected 404, got %d", rr.Code)
	}
}

func TestPluginProtocolTiersPolicyAndFileManager(t *testing.T) {
	_, h := newTestKernel(t, 10)

	// Setup admin + sub-account
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/users", map[string]any{
		"username": "member",
		"password": "password123",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("create member got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "member",
		"password": "password123",
	}, nil, "", "")
	memberCookies := rr.Result().Cookies()

	// 1. Verify 5 core builtin plugins (all installed by default, no built-in community plugins)
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("list plugins got %d", rr.Code)
	}
	var pRes struct {
		Plugins []plugin.PluginStateRecord `json:"plugins"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &pRes)
	coreCount := 0
	for _, rec := range pRes.Plugins {
		if !rec.Installed {
			t.Fatalf("expected plugin %s to be installed by default", rec.Manifest.ID)
		}
		if rec.Manifest.Tier != "core" {
			t.Fatalf("unexpected builtin plugin tier %q for %s", rec.Manifest.Tier, rec.Manifest.ID)
		}
		if rec.Manifest.Source != "official" {
			t.Fatalf("expected official source for %s, got %q", rec.Manifest.ID, rec.Manifest.Source)
		}
		coreCount++
	}
	if coreCount != 5 {
		t.Fatalf("expected 5 core plugins, got %d", coreCount)
	}

	// 1b. Core plugins cannot be uninstalled; external community plugins support visibility/style policy & uninstall
	rr = doJSONReq(t, h, http.MethodDelete, "/api/plugins/orbit.bookmarks", nil, adminCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when uninstalling core plugin, got %d: %s", rr.Code, rr.Body.String())
	}

	extZip, _ := makeTestPluginZip(t, "community.policy-demo", "Policy Demo", "1.0.0", "<!doctype html><body>policy</body>")
	var mpPolicy bytes.Buffer
	mwPolicy := multipart.NewWriter(&mpPolicy)
	fwPolicy, _ := mwPolicy.CreateFormFile("file", "policy-demo.zip")
	_, _ = fwPolicy.Write(extZip)
	_ = mwPolicy.Close()
	reqPolicyZip := httptest.NewRequest(http.MethodPost, "/api/plugins/external/install", &mpPolicy)
	reqPolicyZip.RemoteAddr = "192.168.1.50:12345"
	reqPolicyZip.Header.Set("Content-Type", mwPolicy.FormDataContentType())
	for _, c := range adminCookies {
		reqPolicyZip.AddCookie(c)
	}
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, reqPolicyZip)
	if rr.Code != http.StatusCreated {
		t.Fatalf("install community.policy-demo got %d: %s", rr.Code, rr.Body.String())
	}

	// 2. Visibility + Style overrides on community plugin
	managed := true
	cardless := true
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/community.policy-demo", map[string]any{
		"visibility": map[string]any{
			"minRole":   "admin",
			"guestMode": "hidden",
		},
		"style": map[string]any{
			"managed":  managed,
			"cardless": cardless,
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("patch plugin policy got %d: %s", rr.Code, rr.Body.String())
	}

	// Member should now be blocked from admin-only community plugin asset, admin still allowed
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.policy-demo/assets/widget.html", nil, memberCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for member on admin-only community plugin, got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.policy-demo/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin on admin-only community plugin, got %d: %s", rr.Code, rr.Body.String())
	}

	// Verify persisted overrides returned in listPlugins
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, adminCookies, "", "")
	_ = json.Unmarshal(rr.Body.Bytes(), &pRes)
	foundPolicy := false
	for _, rec := range pRes.Plugins {
		if rec.Manifest.ID == "community.policy-demo" {
			if rec.Visibility == nil || rec.Visibility.MinRole != "admin" {
				t.Fatalf("visibility override not persisted: %+v", rec.Visibility)
			}
			if rec.Style == nil || rec.Style.Cardless == nil || !*rec.Style.Cardless {
				t.Fatalf("style override not persisted: %+v", rec.Style)
			}
			foundPolicy = true
		}
	}
	if !foundPolicy {
		t.Fatal("community.policy-demo not found in plugin list")
	}

	// Uninstall community plugin cleanly
	rr = doJSONReq(t, h, http.MethodDelete, "/api/plugins/community.policy-demo", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 uninstalling community plugin, got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.policy-demo/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after uninstalling community plugin, got %d", rr.Code)
	}

	// 3. Staged file management: permanent upload, rename, inline preview, batch delete
	uploadFile := func(name string, content []byte, permanent bool, cookies []*http.Cookie) int64 {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		if permanent {
			_ = mw.WriteField("permanent", "1")
			_ = mw.WriteField("ttl_hours", "0")
		} else {
			_ = mw.WriteField("ttl_hours", "24")
		}
		fw, _ := mw.CreateFormFile("file", name)
		_, _ = fw.Write(content)
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, "/api/files", &body)
		req.RemoteAddr = "192.168.1.50:12345"
		req.Header.Set("Content-Type", mw.FormDataContentType())
		for _, c := range cookies {
			req.AddCookie(c)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("upload %s got %d: %s", name, rec.Code, rec.Body.String())
		}
		var out struct {
			File struct {
				ID        int64  `json:"id"`
				ExpiresAt string `json:"expires_at"`
			} `json:"file"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if permanent && !strings.HasPrefix(out.File.ExpiresAt, "9999-") {
			t.Fatalf("expected permanent expires_at 9999-..., got %q", out.File.ExpiresAt)
		}
		return out.File.ID
	}

	f1 := uploadFile("notes.txt", []byte("hello orbit"), true, adminCookies)
	f2 := uploadFile("temp.txt", []byte("temp"), false, adminCookies)

	// Rename + update TTL on f2
	rr = doJSONReq(t, h, http.MethodPatch, "/api/files/"+strconv.FormatInt(f2, 10), map[string]any{
		"orig_name": "renamed.txt",
		"permanent": true,
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("patch file got %d: %s", rr.Code, rr.Body.String())
	}

	// Inline preview header check
	rr = doJSONReq(t, h, http.MethodGet, "/api/files/"+strconv.FormatInt(f1, 10)+"/download?inline=1", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.HasPrefix(rr.Header().Get("Content-Disposition"), "inline;") {
		t.Fatalf("expected inline disposition, got code=%d header=%q", rr.Code, rr.Header().Get("Content-Disposition"))
	}

	// Batch delete both staged files
	rr = doJSONReq(t, h, http.MethodPost, "/api/files/batch-delete", map[string]any{
		"ids": []int64{f1, f2},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("batch delete files got %d: %s", rr.Code, rr.Body.String())
	}
	var delFilesRes struct {
		Deleted int `json:"deleted"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &delFilesRes)
	if delFilesRes.Deleted != 2 {
		t.Fatalf("expected 2 deleted files, got %d", delFilesRes.Deleted)
	}

	// 4. Unified asset manager: upload wallpaper + icon, list, ownership check, batch delete
	pngBytes := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}
	uploadMultipartPath := func(path, field, filename string, data []byte, cookies []*http.Cookie) string {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		fw, _ := mw.CreateFormFile(field, filename)
		_, _ = fw.Write(data)
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, path, &body)
		req.RemoteAddr = "192.168.1.50:12345"
		req.Header.Set("Content-Type", mw.FormDataContentType())
		for _, c := range cookies {
			req.AddCookie(c)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated && rec.Code != http.StatusOK {
			t.Fatalf("upload %s got %d: %s", path, rec.Code, rec.Body.String())
		}
		var out struct {
			URL string `json:"url"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.URL
	}

	wpURL := uploadMultipartPath("/api/wallpaper/upload", "file", "bg.png", pngBytes, adminCookies)
	iconURL := uploadMultipartPath("/api/icons/upload", "file", "app.png", pngBytes, adminCookies)
	wpName := filepath.Base(wpURL)
	iconName := filepath.Base(iconURL)

	rr = doJSONReq(t, h, http.MethodGet, "/api/assets?category=all", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("list assets got %d: %s", rr.Code, rr.Body.String())
	}
	var assetsRes struct {
		Assets []struct {
			Category string `json:"category"`
			Name     string `json:"name"`
			Owned    bool   `json:"owned"`
		} `json:"assets"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &assetsRes)
	if len(assetsRes.Assets) < 2 {
		t.Fatalf("expected >= 2 assets, got %+v", assetsRes.Assets)
	}

	// Member must not delete admin's wallpaper
	rr = doJSONReq(t, h, http.MethodDelete, "/api/assets/wallpapers/"+wpName, nil, memberCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("member deleting admin asset expected 403, got %d", rr.Code)
	}

	// Admin batch-deletes both assets
	rr = doJSONReq(t, h, http.MethodPost, "/api/assets/batch-delete", map[string]any{
		"items": []map[string]string{
			{"category": "wallpapers", "name": wpName},
			{"category": "icons", "name": iconName},
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("batch delete assets got %d: %s", rr.Code, rr.Body.String())
	}
	var delAssetsRes struct {
		Deleted int `json:"deleted"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &delAssetsRes)
	if delAssetsRes.Deleted != 2 {
		t.Fatalf("expected 2 deleted assets, got %d", delAssetsRes.Deleted)
	}
}

func TestTargetedWSNotifications(t *testing.T) {
	_, h := newTestKernel(t, 10)
	srv := httptest.NewServer(h)
	defer srv.Close()

	// Setup user
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "wsuser",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d", rr.Code)
	}
	cookies := rr.Result().Cookies()
	cookieHeader := http.Header{}
	for _, c := range cookies {
		cookieHeader.Add("Cookie", c.Name+"="+c.Value)
	}

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/ws?device="
	dialPeer := func(name string) (*websocket.Conn, string) {
		conn, _, err := websocket.DefaultDialer.Dial(wsURL+name, cookieHeader)
		if err != nil {
			t.Fatalf("dial %s: %v", name, err)
		}
		t.Cleanup(func() { _ = conn.Close() })
		_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
		_, data, err := conn.ReadMessage()
		if err != nil {
			t.Fatalf("read initial peers for %s: %v", name, err)
		}
		var env struct {
			Type    string `json:"type"`
			Payload struct {
				SelfPeerID string `json:"self_peer_id"`
			} `json:"payload"`
		}
		if err := json.Unmarshal(data, &env); err != nil || env.Type != "peers_updated" || env.Payload.SelfPeerID == "" {
			t.Fatalf("unexpected initial ws frame for %s: %s", name, string(data))
		}
		return conn, env.Payload.SelfPeerID
	}

	connA, peerA := dialPeer("DeviceA")
	connB, peerB := dialPeer("DeviceB")
	connC, peerC := dialPeer("DeviceC")

	readEventOfType := func(conn *websocket.Conn, wantType string, timeout time.Duration) (map[string]any, bool) {
		deadline := time.Now().Add(timeout)
		for time.Now().Before(deadline) {
			_ = conn.SetReadDeadline(deadline)
			_, data, err := conn.ReadMessage()
			if err != nil {
				return nil, false
			}
			var env struct {
				Type    string         `json:"type"`
				Payload map[string]any `json:"payload"`
			}
			if json.Unmarshal(data, &env) == nil && env.Type == wantType {
				return env.Payload, true
			}
		}
		return nil, false
	}

	// 1. PeerA sends clip specifically targeting PeerB
	bodyBytes, _ := json.Marshal(map[string]string{
		"content":        "only notify B",
		"target_peer_id": peerB,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/clips", bytes.NewReader(bodyBytes))
	req.RemoteAddr = "192.168.1.50:12345"
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Orbit-Peer-Id", peerA)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("targeted clip create got %d: %s", rec.Code, rec.Body.String())
	}

	// PeerB must receive notify=true
	evB, okB := readEventOfType(connB, "clip_updated", 2*time.Second)
	if !okB || evB["notify"] != true || evB["target_peer_id"] != peerB {
		t.Fatalf("expected PeerB notify=true, got ok=%v ev=%+v", okB, evB)
	}
	// PeerC must receive silent sync (notify=false)
	evC, okC := readEventOfType(connC, "clip_updated", 2*time.Second)
	if !okC || evC["notify"] != false {
		t.Fatalf("expected PeerC notify=false, got ok=%v ev=%+v", okC, evC)
	}
	// Sender PeerA must NOT receive a notification frame
	if evA, okA := readEventOfType(connA, "clip_updated", 250*time.Millisecond); okA {
		t.Fatalf("sender PeerA should not receive clip_updated frame, got %+v", evA)
	}

	// 2. PeerA uploads file specifically targeting PeerC
	var upBody bytes.Buffer
	mw := multipart.NewWriter(&upBody)
	_ = mw.WriteField("target_peer_id", peerC)
	fw, _ := mw.CreateFormFile("file", "for-c.txt")
	_, _ = fw.Write([]byte("target-c-only"))
	_ = mw.Close()
	upReq := httptest.NewRequest(http.MethodPost, "/api/files", &upBody)
	upReq.RemoteAddr = "192.168.1.50:12345"
	upReq.Header.Set("Content-Type", mw.FormDataContentType())
	upReq.Header.Set("X-Orbit-Peer-Id", peerA)
	for _, c := range cookies {
		upReq.AddCookie(c)
	}
	upRec := httptest.NewRecorder()
	h.ServeHTTP(upRec, upReq)
	if upRec.Code != http.StatusCreated {
		t.Fatalf("targeted file upload got %d: %s", upRec.Code, upRec.Body.String())
	}

	fEvC, fOkC := readEventOfType(connC, "files_updated", 2*time.Second)
	if !fOkC || fEvC["notify"] != true || fEvC["target_peer_id"] != peerC {
		t.Fatalf("expected PeerC file notify=true, got ok=%v ev=%+v", fOkC, fEvC)
	}
	fEvB, fOkB := readEventOfType(connB, "files_updated", 2*time.Second)
	if !fOkB || fEvB["notify"] != false {
		t.Fatalf("expected PeerB file notify=false, got ok=%v ev=%+v", fOkB, fEvB)
	}
	if fEvA, fOkA := readEventOfType(connA, "files_updated", 250*time.Millisecond); fOkA {
		t.Fatalf("sender PeerA should not receive files_updated frame, got %+v", fEvA)
	}
}

func TestBuiltinFontLocalCacheAndDefaultSearchEngine(t *testing.T) {
	k, h := newTestKernel(t, 10)

	// Setup admin user & set defaultEngineId in settings
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	cookies := rr.Result().Cookies()

	rr = doJSONReq(t, h, http.MethodPut, "/api/settings", map[string]any{
		"allowGuest":      true,
		"defaultEngineId": "bing",
		"activeEngineId":  "bing",
		"engines": []map[string]any{
			{"id": "google", "name": "Google", "key": "g", "url": "https://www.google.com/search?q={q}", "color": "#4285f4"},
			{"id": "bing", "name": "Bing", "key": "b", "url": "https://www.bing.com/search?q={q}", "color": "#00a4ef"},
			{"id": "local", "name": "站内", "key": "s", "url": "", "color": "#818cf8"},
		},
	}, cookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("put settings got %d: %s", rr.Code, rr.Body.String())
	}

	// Public config exposes defaultEngineId
	rr = doJSONReq(t, h, http.MethodGet, "/api/public/config", nil, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("public config got %d", rr.Code)
	}
	var pubCfg map[string]any
	if err := json.Unmarshal(rr.Body.Bytes(), &pubCfg); err != nil {
		t.Fatalf("unmarshal public config: %v", err)
	}
	if pubCfg["defaultEngineId"] != "bing" {
		t.Fatalf("expected public defaultEngineId=bing, got %v", pubCfg["defaultEngineId"])
	}

	// Built-in font local cache proxy: mock upstream with failover
	hits := 0
	badMirror := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "upstream down", http.StatusServiceUnavailable)
	}))
	defer badMirror.Close()

	goodMirror := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		switch r.URL.Path {
		case "/misans@5.0.0/lib/Normal/MiSans-Regular.min.css":
			w.Header().Set("Content-Type", "text/css")
			_, _ = w.Write([]byte(`@font-face{font-family:MiSans;src:url('MiSans-Regular.0.woff2') format('woff2');}`))
		case "/misans@5.0.0/lib/Normal/MiSans-Regular.0.woff2":
			w.Header().Set("Content-Type", "font/woff2")
			_, _ = w.Write([]byte("wOF2dummyfontbytes"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer goodMirror.Close()

	k.SetBuiltinFontMirrors([]string{badMirror.URL, goodMirror.URL})

	// Reject disallowed package or traversal or extension
	for _, badPath := range []string{
		"/api/fonts/builtin/evil-pkg@1.0.0/font.css",
		"/api/fonts/builtin/misans@5.0.0/%2e%2e/%2e%2e/secret.css",
		"/api/fonts/builtin/misans@5.0.0/lib/Normal/index.js",
	} {
		req := httptest.NewRequest(http.MethodGet, badPath, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("expected 404 for %s, got %d", badPath, rec.Code)
		}
	}
	reqDotDot := httptest.NewRequest(http.MethodGet, "/api/fonts/builtin/misans@5.0.0/../../secret.css", nil)
	recDotDot := httptest.NewRecorder()
	h.ServeHTTP(recDotDot, reqDotDot)
	if recDotDot.Code == http.StatusOK {
		t.Fatalf("expected non-200 for raw dotdot traversal, got %d", recDotDot.Code)
	}

	// First request fetches from failover mirror and caches on disk
	req1 := httptest.NewRequest(http.MethodGet, "/api/fonts/builtin/misans@5.0.0/lib/Normal/MiSans-Regular.min.css", nil)
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("builtin font css got %d: %s", rec1.Code, rec1.Body.String())
	}
	if !strings.Contains(rec1.Header().Get("Content-Type"), "text/css") {
		t.Fatalf("unexpected css content-type: %s", rec1.Header().Get("Content-Type"))
	}
	if !strings.Contains(rec1.Body.String(), "font-family:MiSans") {
		t.Fatalf("unexpected css body: %s", rec1.Body.String())
	}

	// Woff2 chunk also caches
	req2 := httptest.NewRequest(http.MethodGet, "/api/fonts/builtin/misans@5.0.0/lib/Normal/MiSans-Regular.0.woff2", nil)
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK || rec2.Header().Get("Content-Type") != "font/woff2" {
		t.Fatalf("builtin font woff2 got %d ct=%s", rec2.Code, rec2.Header().Get("Content-Type"))
	}
	if hits != 2 {
		t.Fatalf("expected 2 upstream hits, got %d", hits)
	}

	// Shut down upstream mirror: second request must still succeed purely from local disk cache
	goodMirror.Close()
	req3 := httptest.NewRequest(http.MethodGet, "/api/fonts/builtin/misans@5.0.0/lib/Normal/MiSans-Regular.min.css", nil)
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusOK || !strings.Contains(rec3.Body.String(), "font-family:MiSans") {
		t.Fatalf("expected local cached font css after upstream shutdown, got %d", rec3.Code)
	}

	// Official Plugin SDK endpoints
	sdkCSSReq := httptest.NewRequest(http.MethodGet, "/api/sdk/orbit-plugin.css", nil)
	sdkCSSRec := httptest.NewRecorder()
	h.ServeHTTP(sdkCSSRec, sdkCSSReq)
	if sdkCSSRec.Code != http.StatusOK || !strings.Contains(sdkCSSRec.Header().Get("Content-Type"), "text/css") || !strings.Contains(sdkCSSRec.Body.String(), ".orbit-motion-card") {
		t.Fatalf("unexpected plugin sdk css response: %d ct=%s", sdkCSSRec.Code, sdkCSSRec.Header().Get("Content-Type"))
	}

	sdkJSReq := httptest.NewRequest(http.MethodGet, "/api/sdk/orbit-plugin.js", nil)
	sdkJSRec := httptest.NewRecorder()
	h.ServeHTTP(sdkJSRec, sdkJSReq)
	if sdkJSRec.Code != http.StatusOK || !strings.Contains(sdkJSRec.Header().Get("Content-Type"), "application/javascript") || !strings.Contains(sdkJSRec.Body.String(), "OrbitPluginSDK") {
		t.Fatalf("unexpected plugin sdk js response: %d ct=%s", sdkJSRec.Code, sdkJSRec.Header().Get("Content-Type"))
	}
}

func TestCustomSiteBranding(t *testing.T) {
	_, h := newTestKernel(t, 10)

	// Setup admin
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	// Save custom site name & logo, with allowGuest=false to confirm branding still reaches login screen
	rr = doJSONReq(t, h, http.MethodPut, "/api/settings", map[string]any{
		"settings": map[string]any{
			"allowGuest": false,
			"siteConfig": map[string]any{
				"name":         "我的星际导航",
				"logo":         "/api/icons/custom/u1_brand.svg",
				"showInTopBar": true,
			},
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("put settings got %d: %s", rr.Code, rr.Body.String())
	}

	// Verify /api/auth/status exposes site_config for unauthenticated visitors
	rr = doJSONReq(t, h, http.MethodGet, "/api/auth/status", nil, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("auth status got %d", rr.Code)
	}
	var stRes struct {
		SiteConfig struct {
			Name         string `json:"name"`
			Logo         string `json:"logo"`
			ShowInTopBar bool   `json:"showInTopBar"`
		} `json:"site_config"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &stRes)
	if stRes.SiteConfig.Name != "我的星际导航" || stRes.SiteConfig.Logo != "/api/icons/custom/u1_brand.svg" || !stRes.SiteConfig.ShowInTopBar {
		t.Fatalf("unexpected auth status site_config: %+v", stRes.SiteConfig)
	}

	// Verify /api/public/config exposes siteConfig even when allowGuest=false
	rr = doJSONReq(t, h, http.MethodGet, "/api/public/config", nil, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("public config got %d", rr.Code)
	}
	var pubRes struct {
		AllowGuest bool `json:"allowGuest"`
		SiteConfig struct {
			Name string `json:"name"`
			Logo string `json:"logo"`
		} `json:"siteConfig"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &pubRes)
	if pubRes.AllowGuest || pubRes.SiteConfig.Name != "我的星际导航" || pubRes.SiteConfig.Logo != "/api/icons/custom/u1_brand.svg" {
		t.Fatalf("unexpected public config branding: %+v", pubRes)
	}

	// Verify GET / injects title, SVG favicon & apple-touch-icon into index.html
	reqHTML := httptest.NewRequest(http.MethodGet, "/", nil)
	recHTML := httptest.NewRecorder()
	h.ServeHTTP(recHTML, reqHTML)
	body := recHTML.Body.String()
	if recHTML.Code != http.StatusOK {
		t.Fatalf("GET / got %d", recHTML.Code)
	}
	if !strings.Contains(body, "<title>我的星际导航</title>") {
		t.Fatalf("expected custom title in index.html, got: %s", body[:min(400, len(body))])
	}
	if !strings.Contains(body, `type="image/svg+xml" href="/api/icons/custom/u1_brand.svg"`) {
		t.Fatalf("expected custom svg favicon in index.html")
	}

	// Verify unsafe javascript: logo URL is stripped
	rr = doJSONReq(t, h, http.MethodPut, "/api/settings", map[string]any{
		"settings": map[string]any{
			"siteConfig": map[string]any{
				"name": "SafeSite",
				"logo": "javascript:alert(1)",
			},
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("put unsafe logo got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/auth/status", nil, nil, "", "")
	_ = json.Unmarshal(rr.Body.Bytes(), &stRes)
	if stRes.SiteConfig.Logo != "" || stRes.SiteConfig.Name != "SafeSite" {
		t.Fatalf("expected unsafe logo stripped, got %+v", stRes.SiteConfig)
	}
}

func TestExternalProxyBodyTransformsAndZhihuifangdongZip(t *testing.T) {
	_, h := newTestKernel(t, 10)

	// Setup admin + child user
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/users", map[string]any{
		"username": "tenant",
		"password": "password123",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("create user got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "tenant",
		"password": "password123",
	}, nil, "", "")
	userCookies := rr.Result().Cookies()

	// 1. Mock upstream verifying form body with url+trim+md5 (including password ending in '/') and Bearer fallback chain
	rawPass := "SecretPass/2026/"
	wantMD5Bytes := md5.Sum([]byte(rawPass))
	wantMD5 := hex.EncodeToString(wantMD5Bytes[:])
	var lastAuth string
	upstreamCalls := 0

	mockUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalls++
		switch r.URL.Path {
		case "/login":
			if r.Method != http.MethodPost {
				http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
				return
			}
			if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/x-www-form-urlencoded") {
				http.Error(w, "bad content-type: "+r.Header.Get("Content-Type"), http.StatusBadRequest)
				return
			}
			b, _ := io.ReadAll(r.Body)
			wantBody := "username=13800138000&password=" + wantMD5 + "&edition=1"
			if string(b) != wantBody {
				http.Error(w, "unexpected body: "+string(b), http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"data":{"token":"jwt-from-login"}}`))
		case "/house":
			lastAuth = r.Header.Get("Authorization")
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"data":{"records":[{"meterAddForms":[{"meterId":"m1","residualElectricity":88.5}]}]}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockUpstream.Close()

	testManifest := plugin.Manifest{
		ID:             "community.proxy-test",
		Name:           "Proxy Transform Test",
		Version:        "1.0.0",
		Tier:           "community",
		Source:         "external",
		DefaultEnabled: true,
		Access: plugin.AccessSpec{
			MinRole:     "user",
			Guest:       plugin.GuestSpec{Mode: "hidden"},
			Permissions: []string{"kv", "http:proxy"},
		},
		External: &plugin.ExternalSpec{
			Entry:      "widget.html",
			RenderMode: "iframe",
			ConfigFields: []plugin.ConfigField{
				{Key: "phone", Label: "Phone", Type: "text"},
				{Key: "password", Label: "Password", Type: "password", Secret: true},
				{Key: "manual_token", Label: "Manual Token", Type: "password", Secret: true},
			},
			HTTPProxy: map[string]plugin.ProxyRule{
				"login": {
					Method: "POST",
					URL:    mockUpstream.URL + "/login",
					Headers: map[string]string{
						"Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
					},
					Body: "username={{url:trim:phone}}&password={{md5:password}}&edition=1",
				},
				"house": {
					Method: "GET",
					URL:    mockUpstream.URL + "/house",
					Headers: map[string]string{
						"Authorization": "Bearer {{trim:auth_token|manual_token}}",
					},
				},
			},
		},
	}

	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/external/install", map[string]any{
		"manifest": testManifest,
		"files":    map[string]string{"widget.html": "<!doctype html><html><body>ok</body></html>"},
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("install proxy-test got %d: %s", rr.Code, rr.Body.String())
	}

	// Missing credentials must fail with 400 BEFORE touching upstream
	rr = doJSONReq(t, h, http.MethodPost, "/api/p/community.proxy-test/proxy/login", nil, adminCookies, "", "")
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing body params, got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.proxy-test/proxy/house", nil, adminCookies, "", "")
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing header token, got %d: %s", rr.Code, rr.Body.String())
	}
	if upstreamCalls != 0 {
		t.Fatalf("expected 0 upstream calls when params missing, got %d", upstreamCalls)
	}

	// Configure phone (with spaces), password (ending with '/'), and manual_token fallback
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/community.proxy-test", map[string]any{
		"config": map[string]string{
			"phone":        " 13800138000 ",
			"password":     rawPass,
			"manual_token": "manual-jwt-001",
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("patch config got %d: %s", rr.Code, rr.Body.String())
	}

	// Login route computes MD5(rawPass) server-side with trailing '/' preserved
	rr = doJSONReq(t, h, http.MethodPost, "/api/p/community.proxy-test/proxy/login", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "jwt-from-login") {
		t.Fatalf("login proxy failed: %d %s", rr.Code, rr.Body.String())
	}

	// House route falls back to manual_token before KV auth_token is stored
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.proxy-test/proxy/house", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || lastAuth != "Bearer manual-jwt-001" {
		t.Fatalf("manual_token fallback failed: code=%d auth=%q body=%s", rr.Code, lastAuth, rr.Body.String())
	}

	// Once KV auth_token is set, {{trim:auth_token|manual_token}} prefers auth_token
	rr = doJSONReq(t, h, http.MethodPut, "/api/p/community.proxy-test/kv/auth_token", map[string]any{
		"value": "  jwt-from-login  ",
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("kv put auth_token got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.proxy-test/proxy/house", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || lastAuth != "Bearer jwt-from-login" {
		t.Fatalf("kv auth_token priority failed: code=%d auth=%q", rr.Code, lastAuth)
	}

	// 2. Verify installing a secret-bearing external plugin zip masks secret fields for non-admin users
	var zipBuf bytes.Buffer
	zw := zip.NewWriter(&zipBuf)
	zhfdManifestBytes, _ := json.Marshal(plugin.Manifest{
		ID:             "community.zhihuifangdong",
		Name:           "施王智慧房东",
		Version:        "1.0.0",
		Tier:           "community",
		Source:         "external",
		DefaultEnabled: true,
		Access: plugin.AccessSpec{
			MinRole:     "user",
			Guest:       plugin.GuestSpec{Mode: "hidden"},
			Permissions: []string{"kv", "http:proxy"},
		},
		External: &plugin.ExternalSpec{
			Entry:      "widget.html",
			RenderMode: "iframe",
			ConfigFields: []plugin.ConfigField{
				{Key: "phone", Label: "手机号", Type: "text"},
				{Key: "password", Label: "密码", Type: "password", Secret: true},
				{Key: "manual_token", Label: "Token", Type: "password", Secret: true},
			},
		},
	})
	zf1, _ := zw.Create("manifest.json")
	_, _ = zf1.Write(zhfdManifestBytes)
	zf2, _ := zw.Create("widget.html")
	_, _ = zf2.Write([]byte("<!doctype html><html><script src='/api/sdk/orbit-plugin.js'></script><body>OrbitPluginSDK</body></html>"))
	_ = zw.Close()
	zipBytes := zipBuf.Bytes()

	var mpBody bytes.Buffer
	mw := multipart.NewWriter(&mpBody)
	fw, _ := mw.CreateFormFile("file", "community.zhihuifangdong-1.0.0.zip")
	_, _ = fw.Write(zipBytes)
	_ = mw.Close()

	reqZip := httptest.NewRequest(http.MethodPost, "/api/plugins/external/install", &mpBody)
	reqZip.RemoteAddr = "192.168.1.50:12345"
	reqZip.Header.Set("Content-Type", mw.FormDataContentType())
	for _, c := range adminCookies {
		reqZip.AddCookie(c)
	}
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, reqZip)
	if rr.Code != http.StatusCreated {
		t.Fatalf("install zhihuifangdong zip got %d: %s", rr.Code, rr.Body.String())
	}

	// Verify asset serves and secret fields stay masked for non-admin users
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.zhihuifangdong/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "OrbitPluginSDK") {
		t.Fatalf("serve zhihuifangdong widget.html failed: %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/community.zhihuifangdong", map[string]any{
		"config": map[string]string{
			"phone":        "13800138000",
			"password":     "top-secret-pass",
			"manual_token": "top-secret-token",
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("save zhihuifangdong config got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, userCookies, "", "")
	var listRes struct {
		Plugins []plugin.PluginStateRecord `json:"plugins"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &listRes)
	foundZhfd := false
	for _, p := range listRes.Plugins {
		if p.Manifest.ID == "community.zhihuifangdong" {
			foundZhfd = true
			if _, leaked := p.Config["password"]; leaked {
				t.Fatal("zhihuifangdong password leaked to non-admin")
			}
			if _, leaked := p.Config["manual_token"]; leaked {
				t.Fatal("zhihuifangdong manual_token leaked to non-admin")
			}
			if p.Config["phone"] != "13800138000" {
				t.Fatalf("expected non-secret phone visible, got %v", p.Config["phone"])
			}
		}
	}
	if !foundZhfd {
		t.Fatal("community.zhihuifangdong not found in plugins list")
	}
}

func makeTestPluginZip(t *testing.T, id, name, version, html string) ([]byte, string) {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	manifestBytes, _ := json.Marshal(plugin.Manifest{
		ID:             id,
		Name:           name,
		Version:        version,
		Description:    "Marketplace test plugin",
		Icon:           "zap",
		Tier:           "community",
		Source:         "external",
		DefaultEnabled: true,
		Access: plugin.AccessSpec{
			MinRole:     "user",
			Guest:       plugin.GuestSpec{Mode: "hidden"},
			Permissions: []string{"kv"},
		},
		External: &plugin.ExternalSpec{
			Entry:      "widget.html",
			RenderMode: "iframe",
			ConfigFields: []plugin.ConfigField{
				{Key: "note", Label: "Note", Type: "text"},
			},
		},
	})
	fw1, _ := zw.Create("manifest.json")
	_, _ = fw1.Write(manifestBytes)
	fw2, _ := zw.Create("widget.html")
	_, _ = fw2.Write([]byte(html))
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	b := buf.Bytes()
	sum := sha256.Sum256(b)
	return b, hex.EncodeToString(sum[:])
}

func TestPluginMarketplaceSourcesCatalogAndSHA256Install(t *testing.T) {
	_, h := newTestKernel(t, 10)

	// Setup admin & normal user
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/users", map[string]any{
		"username": "member",
		"password": "password123",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("create user got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "member",
		"password": "password123",
	}, nil, "", "")
	userCookies := rr.Result().Cookies()

	// 1. Default sources includes MIKU-N/Orbit-Plugins
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins/market/sources", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "MIKU-N/Orbit-Plugins") {
		t.Fatalf("default market sources failed: %d %s", rr.Code, rr.Body.String())
	}

	// Non-admin cannot modify sources or install from market
	rr = doJSONReq(t, h, http.MethodPut, "/api/plugins/market/sources", map[string]any{"sources": []any{}}, userCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin saving sources, got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
		"sourceId": "official-community",
		"pluginId": "community.demo",
	}, userCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin installing from market, got %d", rr.Code)
	}

	// 2. Mock marketplace HTTP server with v1.0.0, v1.1.0, bad-hash, and mismatched-id entries
	zipV1, hashV1 := makeTestPluginZip(t, "community.demo", "Demo Plugin", "1.0.0", "<!doctype html><body>v1.0.0</body>")
	zipV2, hashV2 := makeTestPluginZip(t, "community.demo", "Demo Plugin", "1.1.0", "<!doctype html><body>v1.1.0</body>")
	zipWrongID, hashWrongID := makeTestPluginZip(t, "community.impostor", "Impostor", "1.0.0", "<!doctype html><body>evil</body>")

	currentVer := "1.0.0"
	currentZip := zipV1
	currentHash := hashV1

	mockMarket := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/registry.json":
			reg := kernel.MarketRegistry{
				SchemaVersion: 1,
				Name:          "Mock Market",
				Repo:          "mock/market",
				UpdatedAt:     "2026-12-02T00:00:00Z",
				Plugins: []kernel.MarketPluginEntry{
					{
						ID:              "community.demo",
						Name:            "Demo Plugin",
						Version:         currentVer,
						MinOrbitVersion: "0.2.0",
						DownloadPath:    "dist/demo.zip",
						SHA256:          currentHash,
						SizeBytes:       int64(len(currentZip)),
					},
					{
						ID:           "community.tampered",
						Name:         "Tampered Plugin",
						Version:      "1.0.0",
						DownloadPath: "dist/demo.zip",
						SHA256:       strings.Repeat("0", 64),
					},
					{
						ID:           "community.claimed",
						Name:         "Mismatched ID",
						Version:      "1.0.0",
						DownloadPath: "dist/wrongid.zip",
						SHA256:       hashWrongID,
					},
				},
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(reg)
		case "/dist/demo.zip":
			w.Header().Set("Content-Type", "application/zip")
			_, _ = w.Write(currentZip)
		case "/dist/wrongid.zip":
			w.Header().Set("Content-Type", "application/zip")
			_, _ = w.Write(zipWrongID)
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockMarket.Close()

	// Save mock source (disabling builtin so test stays 100% offline)
	rr = doJSONReq(t, h, http.MethodPut, "/api/plugins/market/sources", map[string]any{
		"sources": []kernel.MarketSource{
			{
				ID:      "mock-local",
				Name:    "Local Mock Market",
				Repo:    mockMarket.URL + "/registry.json",
				Mirror:  "direct",
				Enabled: true,
			},
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("save mock market source got %d: %s", rr.Code, rr.Body.String())
	}

	// 3. Catalog reports uninstalled v1.0.0 compatible plugin
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins/market/catalog", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("get catalog got %d: %s", rr.Code, rr.Body.String())
	}
	var catRes struct {
		FetchedAt   string                     `json:"fetchedAt"`
		UpdateCount int                        `json:"updateCount"`
		Plugins     []kernel.MarketCatalogItem `json:"plugins"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &catRes)
	if len(catRes.Plugins) != 3 {
		t.Fatalf("expected 3 catalog items, got %d", len(catRes.Plugins))
	}
	if catRes.UpdateCount != 0 {
		t.Fatalf("expected initial updateCount=0, got %d", catRes.UpdateCount)
	}
	if catRes.FetchedAt == "" {
		t.Fatal("expected non-empty fetchedAt in catalog response")
	}

	// 4. Tampered SHA-256 must be rejected
	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
		"sourceId": "mock-local",
		"pluginId": "community.tampered",
	}, adminCookies, "", "")
	if rr.Code != http.StatusBadGateway || !strings.Contains(rr.Body.String(), "SHA-256") {
		t.Fatalf("expected SHA-256 rejection, got %d: %s", rr.Code, rr.Body.String())
	}

	// 5. Mismatched manifest.id must be rejected
	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
		"sourceId": "mock-local",
		"pluginId": "community.claimed",
	}, adminCookies, "", "")
	if rr.Code != http.StatusBadRequest || !strings.Contains(rr.Body.String(), "manifest.id") {
		t.Fatalf("expected manifest.id mismatch rejection, got %d: %s", rr.Code, rr.Body.String())
	}

	// 6. Install valid v1.0.0, configure it, and store KV
	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
		"sourceId": "mock-local",
		"pluginId": "community.demo",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("market install v1.0.0 got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.demo/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "v1.0.0") {
		t.Fatalf("expected v1.0.0 widget.html, got %d %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodPatch, "/api/plugins/community.demo", map[string]any{
		"config": map[string]string{"note": "keep-me-across-upgrade"},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("save config got %d", rr.Code)
	}
	rr = doJSONReq(t, h, http.MethodPut, "/api/p/community.demo/kv/saved", map[string]any{
		"value": "kv-persisted",
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("save kv got %d", rr.Code)
	}

	// 7. Bump upstream to v1.1.0, refresh catalog -> hasUpdate=true -> upgrade preserves config & KV
	currentVer = "1.1.0"
	currentZip = zipV2
	currentHash = hashV2

	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins/market/catalog?refresh=1", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("refresh catalog got %d: %s", rr.Code, rr.Body.String())
	}
	catRes = struct {
		FetchedAt   string                     `json:"fetchedAt"`
		UpdateCount int                        `json:"updateCount"`
		Plugins     []kernel.MarketCatalogItem `json:"plugins"`
	}{}
	_ = json.Unmarshal(rr.Body.Bytes(), &catRes)
	if catRes.UpdateCount != 1 {
		t.Fatalf("expected updateCount=1 after upstream bump, got %d", catRes.UpdateCount)
	}
	foundUpdate := false
	for _, it := range catRes.Plugins {
		if it.ID == "community.demo" {
			if !it.Installed || it.InstalledVersion != "1.0.0" || !it.HasUpdate || !it.Compatible {
				t.Fatalf("unexpected upgrade catalog state: %+v", it)
			}
			foundUpdate = true
		}
	}
	if !foundUpdate {
		t.Fatal("community.demo not found in refreshed catalog")
	}

	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
		"sourceId": "mock-local",
		"pluginId": "community.demo",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("market upgrade v1.1.0 got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.demo/assets/widget.html", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "v1.1.0") {
		t.Fatalf("expected upgraded v1.1.0 widget.html, got %d %s", rr.Code, rr.Body.String())
	}

	// Catalog updateCount returns to 0 after upgrade
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins/market/catalog", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("post-upgrade catalog got %d: %s", rr.Code, rr.Body.String())
	}
	catRes = struct {
		FetchedAt   string                     `json:"fetchedAt"`
		UpdateCount int                        `json:"updateCount"`
		Plugins     []kernel.MarketCatalogItem `json:"plugins"`
	}{}
	_ = json.Unmarshal(rr.Body.Bytes(), &catRes)
	if catRes.UpdateCount != 0 {
		t.Fatalf("expected updateCount=0 after upgrade, got %d", catRes.UpdateCount)
	}

	// Verify config & KV preserved after upgrade
	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, adminCookies, "", "")
	var pList struct {
		Plugins []plugin.PluginStateRecord `json:"plugins"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &pList)
	for _, p := range pList.Plugins {
		if p.Manifest.ID == "community.demo" && p.Config["note"] != "keep-me-across-upgrade" {
			t.Fatalf("expected config preserved across upgrade, got %+v", p.Config)
		}
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/p/community.demo/kv/saved", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "kv-persisted") {
		t.Fatalf("expected KV preserved across upgrade, got %d %s", rr.Code, rr.Body.String())
	}
}

func TestPluginMarketplaceUpdateCountAndChangelog(t *testing.T) {
	_, h := newTestKernel(t, 10)

	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	zipZhfd100, hashZhfd100 := makeTestPluginZip(t, "community.zhfd", "智慧房东", "1.0.0", "<!doctype html><body>1.0.0</body>")
	zipZhfd103, hashZhfd103 := makeTestPluginZip(t, "community.zhfd", "智慧房东", "1.0.3", "<!doctype html><body>1.0.3</body>")
	zipLegacy100, hashLegacy100 := makeTestPluginZip(t, "community.legacy", "旧版插件", "1.0.0", "<!doctype html><body>legacy</body>")

	zhfdVer := "1.0.0"
	zhfdZip := zipZhfd100
	zhfdHash := hashZhfd100
	zhfdNotes := "首发上线"
	zhfdLog := []map[string]any{
		{
			"version": "1.0.0",
			"date":    "2026-12-01",
			"changes": []string{"初始版本发布"},
		},
	}

	mockMarket := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/registry.json":
			// Use raw map payload to verify exact wire JSON compatibility (including legacy entries without changelog/releaseNotes)
			payload := map[string]any{
				"schemaVersion": 1,
				"name":          "Changelog Test Market",
				"repo":          "mock/changelog-market",
				"updatedAt":     "2026-12-03T00:00:00Z",
				"plugins": []map[string]any{
					{
						"id":              "community.zhfd",
						"name":            "智慧房东",
						"version":         zhfdVer,
						"minOrbitVersion": "0.2.0",
						"downloadPath":    "dist/zhfd.zip",
						"sha256":          zhfdHash,
						"sizeBytes":       len(zhfdZip),
						"releaseNotes":    zhfdNotes,
						"changelog":       zhfdLog,
					},
					{
						"id":              "community.fallback",
						"name":            "Fallback Notes",
						"version":         "1.2.0",
						"minOrbitVersion": "0.2.0",
						"downloadPath":    "dist/legacy.zip",
						"sha256":          hashLegacy100,
						"changelog": []map[string]any{
							{
								"version": "1.2.0",
								"date":    "2026-12-03",
								"changes": []string{"  支持深色模式与自动刷新  ", "  "},
							},
						},
					},
					{
						"id":           "community.legacy",
						"name":         "旧版插件",
						"version":      "1.0.0",
						"downloadPath": "dist/legacy.zip",
						"sha256":       hashLegacy100,
						"sizeBytes":    len(zipLegacy100),
					},
				},
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(payload)
		case "/dist/zhfd.zip":
			w.Header().Set("Content-Type", "application/zip")
			_, _ = w.Write(zhfdZip)
		case "/dist/legacy.zip":
			w.Header().Set("Content-Type", "application/zip")
			_, _ = w.Write(zipLegacy100)
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockMarket.Close()

	rr = doJSONReq(t, h, http.MethodPut, "/api/plugins/market/sources", map[string]any{
		"sources": []kernel.MarketSource{
			{
				ID:      "mock-changelog",
				Name:    "Changelog Mock Market",
				Repo:    mockMarket.URL + "/registry.json",
				Mirror:  "direct",
				Enabled: true,
			},
		},
	}, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("save sources got %d: %s", rr.Code, rr.Body.String())
	}

	type catalogResp struct {
		OrbitVersion string                      `json:"orbitVersion"`
		FetchedAt    string                      `json:"fetchedAt"`
		UpdateCount  int                         `json:"updateCount"`
		Sources      []kernel.MarketSourceStatus `json:"sources"`
		Plugins      []kernel.MarketCatalogItem  `json:"plugins"`
	}

	fetchCatalog := func(refresh bool) (catalogResp, []byte) {
		t.Helper()
		path := "/api/plugins/market/catalog"
		if refresh {
			path += "?refresh=1"
		}
		rec := doJSONReq(t, h, http.MethodGet, path, nil, adminCookies, "", "")
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s got %d: %s", path, rec.Code, rec.Body.String())
		}
		var out catalogResp
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode catalog: %v", err)
		}
		return out, rec.Body.Bytes()
	}

	// 1. Before install: updateCount=0, changelog/releaseNotes parsed, fallback derived, legacy omitted
	cat, rawBody := fetchCatalog(false)
	if cat.OrbitVersion == "" || cat.FetchedAt == "" {
		t.Fatalf("expected orbitVersion and fetchedAt set, got %+v", cat)
	}
	if cat.UpdateCount != 0 {
		t.Fatalf("expected updateCount=0 before installs, got %d", cat.UpdateCount)
	}
	byID := make(map[string]kernel.MarketCatalogItem, len(cat.Plugins))
	for _, it := range cat.Plugins {
		byID[it.ID] = it
	}
	if zh := byID["community.zhfd"]; zh.ReleaseNotes != "首发上线" || len(zh.Changelog) != 1 || zh.Changelog[0].Version != "1.0.0" || zh.Changelog[0].Date != "2026-12-01" || len(zh.Changelog[0].Changes) != 1 || zh.Changelog[0].Changes[0] != "初始版本发布" {
		t.Fatalf("unexpected zhfd changelog/releaseNotes: %+v", zh)
	}
	if fb := byID["community.fallback"]; fb.ReleaseNotes != "支持深色模式与自动刷新" || len(fb.Changelog) != 1 || len(fb.Changelog[0].Changes) != 1 {
		t.Fatalf("expected fallback releaseNotes derived and whitespace trimmed, got %+v", fb)
	}
	if lg := byID["community.legacy"]; lg.ReleaseNotes != "" || len(lg.Changelog) != 0 {
		t.Fatalf("expected legacy entry without changelog/releaseNotes, got %+v", lg)
	}
	// Verify omitempty on legacy entry in raw JSON
	var rawDecoded struct {
		Plugins []map[string]any `json:"plugins"`
	}
	if err := json.Unmarshal(rawBody, &rawDecoded); err != nil {
		t.Fatalf("decode raw catalog: %v", err)
	}
	for _, p := range rawDecoded.Plugins {
		if p["id"] == "community.legacy" {
			if _, ok := p["releaseNotes"]; ok {
				t.Fatalf("expected legacy releaseNotes omitted, got %+v", p)
			}
			if _, ok := p["changelog"]; ok {
				t.Fatalf("expected legacy changelog omitted, got %+v", p)
			}
		}
	}

	// 2. Install community.zhfd v1.0.0 and community.legacy v1.0.0 -> still up to date (updateCount=0)
	for _, pid := range []string{"community.zhfd", "community.legacy"} {
		rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
			"sourceId": "mock-changelog",
			"pluginId": pid,
		}, adminCookies, "", "")
		if rr.Code != http.StatusCreated {
			t.Fatalf("install %s got %d: %s", pid, rr.Code, rr.Body.String())
		}
	}
	cat, _ = fetchCatalog(false)
	if cat.UpdateCount != 0 {
		t.Fatalf("expected updateCount=0 when installed versions match catalog, got %d", cat.UpdateCount)
	}

	// 3. Bump community.zhfd from 1.0.0 -> 1.0.3 with multi-version changelog -> updateCount=1 and sorted first
	zhfdVer = "1.0.3"
	zhfdZip = zipZhfd103
	zhfdHash = hashZhfd103
	zhfdNotes = "修复电量刷新与登录状态同步"
	zhfdLog = []map[string]any{
		{
			"version": "1.0.3",
			"date":    "2026-12-03",
			"changes": []string{"修复电量自动刷新偶发失效", "优化卡片明暗主题对比度"},
		},
		{
			"version": "1.0.2",
			"date":    "2026-12-02",
			"changes": []string{"支持自定义刷新间隔"},
		},
		{
			"version": "1.0.0",
			"date":    "2026-12-01",
			"changes": []string{"初始版本发布"},
		},
	}

	cat, _ = fetchCatalog(true)
	if cat.UpdateCount != 1 {
		t.Fatalf("expected updateCount=1 for 1.0.0 -> 1.0.3 upgrade, got %d", cat.UpdateCount)
	}
	if len(cat.Plugins) == 0 || cat.Plugins[0].ID != "community.zhfd" {
		t.Fatalf("expected updatable plugin community.zhfd sorted first, got %+v", cat.Plugins)
	}
	top := cat.Plugins[0]
	if !top.Installed || top.InstalledVersion != "1.0.0" || top.Version != "1.0.3" || !top.HasUpdate || !top.Compatible {
		t.Fatalf("unexpected updatable plugin metadata: %+v", top)
	}
	if top.ReleaseNotes != "修复电量刷新与登录状态同步" || len(top.Changelog) != 3 {
		t.Fatalf("unexpected updated releaseNotes/changelog: %+v", top)
	}
	if top.Changelog[0].Version != "1.0.3" || len(top.Changelog[0].Changes) != 2 {
		t.Fatalf("unexpected latest changelog entry: %+v", top.Changelog[0])
	}

	// 4. Upgrade community.zhfd to 1.0.3 -> updateCount returns to 0 even from cached catalog
	rr = doJSONReq(t, h, http.MethodPost, "/api/plugins/market/install", map[string]string{
		"sourceId": "mock-changelog",
		"pluginId": "community.zhfd",
	}, adminCookies, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("upgrade community.zhfd to 1.0.3 got %d: %s", rr.Code, rr.Body.String())
	}
	cat, _ = fetchCatalog(false)
	if cat.UpdateCount != 0 {
		t.Fatalf("expected updateCount=0 after upgrading to 1.0.3, got %d", cat.UpdateCount)
	}
	for _, it := range cat.Plugins {
		if it.ID == "community.zhfd" {
			if it.HasUpdate || it.InstalledVersion != "1.0.3" {
				t.Fatalf("expected community.zhfd up to date at 1.0.3, got %+v", it)
			}
		}
	}
}

func TestManifestDetailAndSettingsSubMenuValidation(t *testing.T) {
	// 1. Valid widget detail normalization & settings children deduplication
	m := plugin.Manifest{
		ID:   "community.rich-card",
		Name: "Rich Card",
		Contributes: plugin.ContributesSpec{
			Widgets: []plugin.WidgetContrib{
				{
					ID:             "main",
					Label:          "Rich",
					MinW:           260,
					DefaultW:       360,
					Resizable:      true,
					DefaultVisible: true,
					Detail: &plugin.WidgetDetailSpec{
						Enabled: true,
						Title:   "  Expanded Detail  ",
						Entry:   "detail.mjs",
						Size:    "INVALID",
						Trigger: "UNKNOWN",
					},
				},
			},
			Settings: &plugin.SettingsContrib{
				TabID: "  rich-settings ",
				Label: "  Rich Settings ",
				Icon:  "sparkles",
				Group: " workspace ",
				Children: []plugin.SettingsSubItem{
					{ID: "general", Label: "常规"},
					{ID: "general", Label: "重复项应忽略"},
					{ID: "", Label: "无ID应忽略"},
					{ID: "advanced", Label: "高级", SectionID: "sec-adv"},
				},
			},
		},
		External: &plugin.ExternalSpec{
			Entry:         "widget.html",
			SettingsEntry: "settings.html",
		},
	}
	if err := plugin.ValidateManifest(&m); err != nil {
		t.Fatalf("unexpected validation error: %v", err)
	}
	d := m.Contributes.Widgets[0].Detail
	if d.Size != "lg" || d.Trigger != "both" || d.RenderMode != "esm" || d.Title != "Expanded Detail" {
		t.Fatalf("unexpected normalized detail spec: %+v", d)
	}
	s := m.Contributes.Settings
	if s.TabID != "rich-settings" || s.Group != "workspace" || len(s.Children) != 2 || s.Children[1].ID != "advanced" {
		t.Fatalf("unexpected normalized settings spec: %+v", s)
	}

	// 2. Reject path traversal in detail.entry
	badDetail := plugin.Manifest{
		ID:   "community.bad-detail",
		Name: "Bad Detail",
		Contributes: plugin.ContributesSpec{
			Widgets: []plugin.WidgetContrib{
				{
					ID:     "main",
					Label:  "Bad",
					Detail: &plugin.WidgetDetailSpec{Enabled: true, Entry: "../secret.html"},
				},
			},
		},
	}
	if err := plugin.ValidateManifest(&badDetail); err == nil {
		t.Fatalf("expected error for path traversal in detail.entry")
	}

	// 3. Reject path traversal in external.settingsEntry
	badSettingsEntry := plugin.Manifest{
		ID:     "community.bad-settings",
		Name:   "Bad Settings",
		Source: "external",
		External: &plugin.ExternalSpec{
			Entry:         "widget.html",
			SettingsEntry: "../../etc/passwd",
		},
	}
	if err := plugin.ValidateManifest(&badSettingsEntry); err == nil {
		t.Fatalf("expected error for path traversal in external.settingsEntry")
	}
}

func TestPluginSDKDetailAndBuiltinManifests(t *testing.T) {
	_, h := newTestKernel(t, 100)
	rrSetup := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rrSetup.Code != http.StatusCreated {
		t.Fatalf("setup got %d: %s", rrSetup.Code, rrSetup.Body.String())
	}
	adminCookies := rrSetup.Result().Cookies()

	// 1. Check SDK CSS & JS expose detail big-card helpers and bridge methods
	rrCSS := doJSONReq(t, h, http.MethodGet, "/api/sdk/orbit-plugin.css", nil, nil, "", "")
	if rrCSS.Code != http.StatusOK {
		t.Fatalf("sdk css got %d", rrCSS.Code)
	}
	cssBody := rrCSS.Body.String()
	for _, needle := range []string{".orbit-detail-only", ".orbit-card-only", `data-detail-click="true"`} {
		if !strings.Contains(cssBody, needle) {
			t.Fatalf("sdk css missing %q", needle)
		}
	}

	rrJS := doJSONReq(t, h, http.MethodGet, "/api/sdk/orbit-plugin.js", nil, nil, "", "")
	if rrJS.Code != http.StatusOK {
		t.Fatalf("sdk js got %d", rrJS.Code)
	}
	jsBody := rrJS.Body.String()
	for _, needle := range []string{"openDetail", "closeDetail", "configureDetail", "onKvChange", "orbit:detail:open", "orbit:detail:close"} {
		if !strings.Contains(jsBody, needle) {
			t.Fatalf("sdk js missing %q", needle)
		}
	}

	// 2. Install external plugin declaring detail & 2-level settings children, verify /api/plugins returns them intact
	installBody := map[string]any{
		"manifest": map[string]any{
			"id":             "community.detail-demo",
			"name":           "详情演示",
			"version":        "1.0.0",
			"description":    "支持大卡片与二级设置菜单",
			"icon":           "sparkles",
			"tier":           "community",
			"defaultEnabled": true,
			"access": map[string]any{
				"minRole":     "user",
				"allowPublic": false,
				"guest":       map[string]any{"mode": "hidden"},
				"permissions": []string{"kv"},
			},
			"contributes": map[string]any{
				"widgets": []map[string]any{
					{
						"id":             "main",
						"label":          "演示",
						"minW":           260,
						"defaultW":       360,
						"resizable":      true,
						"defaultVisible": true,
						"detail": map[string]any{
							"enabled":  true,
							"title":    "演示大卡片",
							"subtitle": "更多详细信息",
							"entry":    "detail.html",
							"size":     "xl",
							"trigger":  "both",
						},
					},
				},
				"settings": map[string]any{
					"tabId": "detail-demo",
					"label": "演示扩展",
					"icon":  "sparkles",
					"children": []map[string]any{
						{"id": "basic", "label": "基础设置"},
						{"id": "rules", "label": "规则管理"},
					},
				},
			},
			"external": map[string]any{
				"entry":         "widget.html",
				"renderMode":    "iframe",
				"settingsEntry": "settings.html",
			},
		},
		"files": map[string]string{
			"widget.html":   "<!doctype html><body>card</body>",
			"detail.html":   "<!doctype html><body>detail</body>",
			"settings.html": "<!doctype html><body>settings</body>",
		},
	}
	rrInst := doJSONReq(t, h, http.MethodPost, "/api/plugins/external/install", installBody, adminCookies, "", "")
	if rrInst.Code != http.StatusCreated {
		t.Fatalf("install detail-demo got %d: %s", rrInst.Code, rrInst.Body.String())
	}

	rrList := doJSONReq(t, h, http.MethodGet, "/api/plugins", nil, adminCookies, "", "")
	if rrList.Code != http.StatusOK {
		t.Fatalf("list plugins got %d", rrList.Code)
	}
	var listResp struct {
		Plugins []plugin.PluginStateRecord `json:"plugins"`
	}
	if err := json.Unmarshal(rrList.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("decode plugins: %v", err)
	}

	foundMonitor := false
	foundSearch := false
	foundDemo := false
	for _, rec := range listResp.Plugins {
		switch rec.Manifest.ID {
		case "orbit.monitor":
			foundMonitor = true
			if len(rec.Manifest.Contributes.Widgets) == 0 || rec.Manifest.Contributes.Widgets[0].Detail == nil || !rec.Manifest.Contributes.Widgets[0].Detail.Enabled {
				t.Fatalf("expected orbit.monitor widget detail enabled, got %+v", rec.Manifest.Contributes.Widgets)
			}
			if rec.Manifest.Contributes.Settings == nil || rec.Manifest.Contributes.Settings.Group != "system" {
				t.Fatalf("expected orbit.monitor settings group=system, got %+v", rec.Manifest.Contributes.Settings)
			}
		case "orbit.search":
			foundSearch = true
			if rec.Manifest.Contributes.Settings == nil || rec.Manifest.Contributes.Settings.Group != "workspace" {
				t.Fatalf("expected orbit.search settings group=workspace, got %+v", rec.Manifest.Contributes.Settings)
			}
		case "community.detail-demo":
			foundDemo = true
			d := rec.Manifest.Contributes.Widgets[0].Detail
			if d == nil || !d.Enabled || d.Entry != "detail.html" || d.Size != "xl" {
				t.Fatalf("unexpected detail-demo detail spec: %+v", d)
			}
			st := rec.Manifest.Contributes.Settings
			if st == nil || len(st.Children) != 2 || st.Children[0].ID != "basic" {
				t.Fatalf("unexpected detail-demo settings children: %+v", st)
			}
		}
	}
	if !foundMonitor || !foundSearch || !foundDemo {
		t.Fatalf("missing expected plugins: monitor=%v search=%v demo=%v", foundMonitor, foundSearch, foundDemo)
	}

	// 3. Verify default settings use Bing daily wallpaper
	var defaultSettings map[string]any
	if err := json.Unmarshal([]byte(db.DefaultSettingsJSON), &defaultSettings); err != nil {
		t.Fatalf("unmarshal DefaultSettingsJSON: %v", err)
	}
	if defaultSettings["wallpaperMode"] != "bing" || defaultSettings["bingAuto"] != true {
		t.Fatalf("expected default wallpaperMode=bing & bingAuto=true, got mode=%v auto=%v", defaultSettings["wallpaperMode"], defaultSettings["bingAuto"])
	}
}
