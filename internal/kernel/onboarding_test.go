package kernel_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"orbit/internal/config"
	"orbit/internal/db"
	"orbit/internal/kernel"
)

type authStatusResp struct {
	Initialized       bool `json:"initialized"`
	Authenticated     bool `json:"authenticated"`
	OnboardingPending bool `json:"onboarding_pending"`
}

func TestOnboardingWizardAndRecommendedCatalog(t *testing.T) {
	_, h := newTestKernel(t, 10)

	readStatus := func(cookies []*http.Cookie) authStatusResp {
		t.Helper()
		rr := doJSONReq(t, h, http.MethodGet, "/api/auth/status", nil, cookies, "", "")
		if rr.Code != http.StatusOK {
			t.Fatalf("GET /api/auth/status got %d: %s", rr.Code, rr.Body.String())
		}
		var st authStatusResp
		if err := json.Unmarshal(rr.Body.Bytes(), &st); err != nil {
			t.Fatalf("decode auth status: %v", err)
		}
		return st
	}

	// a. Fresh kernel: initialized=false, onboarding_pending=false
	st := readStatus(nil)
	if st.Initialized || st.Authenticated || st.OnboardingPending {
		t.Fatalf("fresh kernel expected initialized=false authenticated=false onboarding_pending=false, got %+v", st)
	}

	// b. Setup first admin -> initialized=true, authenticated=true, onboarding_pending=true
	rr := doJSONReq(t, h, http.MethodPost, "/api/auth/setup", map[string]string{
		"username": "admin",
		"password": "password123",
	}, nil, "", "")
	if rr.Code != http.StatusCreated {
		t.Fatalf("POST /api/auth/setup got %d: %s", rr.Code, rr.Body.String())
	}
	adminCookies := rr.Result().Cookies()

	st = readStatus(adminCookies)
	if !st.Initialized || !st.Authenticated || !st.OnboardingPending {
		t.Fatalf("after setup expected initialized=true authenticated=true onboarding_pending=true, got %+v", st)
	}

	// Create a non-admin sub-account and sign in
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
	if rr.Code != http.StatusOK {
		t.Fatalf("login member got %d: %s", rr.Code, rr.Body.String())
	}
	memberCookies := rr.Result().Cookies()

	// Unauthenticated request to complete onboarding gets 401
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/onboarding/complete", nil, nil, "", "")
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated onboarding complete expected 401, got %d", rr.Code)
	}

	// c. Non-admin calling POST /api/auth/onboarding/complete gets 403 and keeps pending=true
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/onboarding/complete", nil, memberCookies, "", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("non-admin onboarding complete expected 403, got %d: %s", rr.Code, rr.Body.String())
	}
	if st = readStatus(adminCookies); !st.OnboardingPending {
		t.Fatalf("onboarding_pending should remain true after non-admin 403, got %+v", st)
	}

	// e. GET /api/plugins/market/catalog includes recommendedIds (using offline mock source)
	mockMarket := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reg := kernel.MarketRegistry{
			SchemaVersion: 1,
			Name:          "Mock Community Market",
			Repo:          "mock/market",
			UpdatedAt:     "2026-12-02T00:00:00Z",
			Plugins: []kernel.MarketPluginEntry{
				{ID: "community.clock", Name: "数字时钟", Version: "1.0.0", DownloadPath: "dist/clock.zip"},
				{ID: "community.hitokoto", Name: "每日一言", Version: "1.0.0", DownloadPath: "dist/hitokoto.zip"},
				{ID: "community.weather", Name: "实时天气", Version: "1.0.0", DownloadPath: "dist/weather.zip"},
				{ID: "community.zhihuifangdong", Name: "施王智慧房东", Version: "1.0.0", DownloadPath: "dist/zhfd.zip"},
			},
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(reg)
	}))
	defer mockMarket.Close()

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

	rr = doJSONReq(t, h, http.MethodGet, "/api/plugins/market/catalog", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("GET /api/plugins/market/catalog got %d: %s", rr.Code, rr.Body.String())
	}
	var catRes struct {
		RecommendedIDs []string                   `json:"recommendedIds"`
		Plugins        []kernel.MarketCatalogItem `json:"plugins"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &catRes); err != nil {
		t.Fatalf("decode catalog response: %v", err)
	}
	wantRecommended := map[string]bool{
		"community.clock":    false,
		"community.hitokoto": false,
		"community.weather":  false,
	}
	for _, id := range catRes.RecommendedIDs {
		if _, ok := wantRecommended[id]; ok {
			wantRecommended[id] = true
		}
	}
	for id, found := range wantRecommended {
		if !found {
			t.Fatalf("expected recommendedIds to contain %q, got %v", id, catRes.RecommendedIDs)
		}
	}

	// d. Admin calls POST /api/auth/onboarding/complete -> 200 {"ok":true}, subsequent status has onboarding_pending=false
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/onboarding/complete", nil, adminCookies, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("admin onboarding complete expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	var completeRes struct {
		OK bool `json:"ok"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &completeRes); err != nil || !completeRes.OK {
		t.Fatalf("expected {\"ok\":true}, got %s", rr.Body.String())
	}

	st = readStatus(adminCookies)
	if !st.Initialized || !st.Authenticated || st.OnboardingPending {
		t.Fatalf("after completing onboarding expected initialized=true authenticated=true onboarding_pending=false, got %+v", st)
	}
}

func TestOnboardingEnsureEnvAdmin(t *testing.T) {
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
		WANMaxMB:     10,
		MaxStorageMB: 500,
		TrustProxy:   true,
		WANHosts:     map[string]struct{}{},
		JWTSecret:    []byte("test-secret-0123456789abcdef0123456789"),
		AdminUser:    "envadmin",
		AdminPass:    "envpass123",
	}
	k := kernel.New(conn, cfg)
	if err := k.EnsureEnvAdmin(); err != nil {
		t.Fatalf("EnsureEnvAdmin failed: %v", err)
	}
	h := k.Routes()

	// f. Headless env-var admin initialization must keep onboarding_pending=false
	rr := doJSONReq(t, h, http.MethodGet, "/api/auth/status", nil, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/status got %d: %s", rr.Code, rr.Body.String())
	}
	var st authStatusResp
	if err := json.Unmarshal(rr.Body.Bytes(), &st); err != nil {
		t.Fatalf("decode auth status: %v", err)
	}
	if !st.Initialized || st.OnboardingPending {
		t.Fatalf("EnsureEnvAdmin expected initialized=true onboarding_pending=false, got %+v", st)
	}

	// Sign in as envadmin and confirm onboarding_pending remains false
	rr = doJSONReq(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "envadmin",
		"password": "envpass123",
	}, nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("login envadmin got %d: %s", rr.Code, rr.Body.String())
	}
	rr = doJSONReq(t, h, http.MethodGet, "/api/auth/status", nil, rr.Result().Cookies(), "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("GET /api/auth/status (authed) got %d: %s", rr.Code, rr.Body.String())
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &st); err != nil {
		t.Fatalf("decode auth status: %v", err)
	}
	if !st.Initialized || !st.Authenticated || st.OnboardingPending {
		t.Fatalf("EnsureEnvAdmin (authed) expected initialized=true authenticated=true onboarding_pending=false, got %+v", st)
	}
}
